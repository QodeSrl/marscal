/** Notifications on the phones of hosts, sent straight to Apple and Google. */
import { createSign, sign } from "node:crypto";
import { connect } from "node:http2";
import { APP_ID, type PushService } from "@marscal/contracts";
import { DateTime } from "luxon";
import type { Config } from "../config.js";
import type { Queryable } from "../db/pool.js";
import { enqueue } from "../jobs/queue.js";
import type { BookingEvent } from "../modules/bookings/notifier.js";
import type { BookingDetails, HostDetails } from "./booking-details.js";

export interface PushMessage {
  title: string;
  body: string;
  bookingUid: string;
}

export interface PushTarget {
  service: PushService;
  token: string;
}

export interface PushSender {
  /** `gone`: the app is no longer on that phone. Throws when a later try can work. */
  send(target: PushTarget, message: PushMessage): Promise<"sent" | "gone">;
}

/** Bookings change: a phone that was off for a day does not need yesterday's news. */
const LIFETIME_SECONDS = 86_400;
const TIMEOUT_MS = 10_000;
/** Apple wants a token between 20 and 60 minutes old, Google's last an hour. */
const TOKEN_MS = 45 * 60_000;

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const seconds = () => Math.floor(Date.now() / 1000);

/** Remembers a value until it is too old, so each notification does not sign in again. */
function cached(load: () => string | Promise<string>) {
  let value: Promise<string> | undefined;
  let until = 0;
  return () => {
    if (!value || Date.now() > until) {
      until = Date.now() + TOKEN_MS;
      value = Promise.resolve(load());
      value.catch(() => {
        value = undefined;
      });
    }
    return value;
  };
}

type Answer = { status: number; body: string };
export type AppleRequest = (
  origin: string,
  headers: Record<string, string>,
  body: string,
) => Promise<Answer>;

/** Apple accepts HTTP/2 only, which `fetch` does not speak. */
const appleRequest: AppleRequest = (origin, headers, body) =>
  new Promise((resolve, reject) => {
    const session = connect(origin);
    const fail = (err: Error) => {
      session.destroy();
      reject(err);
    };
    session.setTimeout(TIMEOUT_MS, () => fail(new Error("Apple did not answer in time")));
    session.on("error", fail);
    const stream = session.request({ ":method": "POST", ...headers });
    let status = 0;
    let answer = "";
    stream.setEncoding("utf8");
    stream.on("response", (h) => {
      status = Number(h[":status"]);
    });
    stream.on("data", (chunk: string) => {
      answer += chunk;
    });
    stream.on("error", fail);
    stream.on("end", () => {
      session.close();
      resolve({ status, body: answer });
    });
    stream.end(body);
  });

export class StorePushSender implements PushSender {
  private readonly appleToken;
  private readonly googleToken;

  constructor(
    private readonly keys: NonNullable<Config["push"]>,
    private readonly apple: AppleRequest = appleRequest,
    private readonly google: typeof fetch = fetch,
  ) {
    this.appleToken = cached(() => {
      const { key, keyId, teamId } = this.apnsKeys();
      const text = `${base64url({ alg: "ES256", kid: keyId })}.${base64url({ iss: teamId, iat: seconds() })}`;
      const signature = sign("sha256", Buffer.from(text), { key, dsaEncoding: "ieee-p1363" });
      return `${text}.${signature.toString("base64url")}`;
    });
    this.googleToken = cached(async () => {
      const { clientEmail, privateKey } = this.fcmKeys();
      const claims = {
        iss: clientEmail,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: seconds(),
        exp: seconds() + 3600,
      };
      const text = `${base64url({ alg: "RS256", typ: "JWT" })}.${base64url(claims)}`;
      const signature = createSign("RSA-SHA256").update(text).sign(privateKey, "base64url");
      const res = await this.google(claims.aud, {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: `${text}.${signature}`,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Google refused the service account: HTTP ${res.status}`);
      return ((await res.json()) as { access_token: string }).access_token;
    });
  }

  private apnsKeys() {
    if (!this.keys.apns) throw new Error("No keys for Apple notifications");
    return this.keys.apns;
  }

  private fcmKeys() {
    if (!this.keys.fcm) throw new Error("No keys for Google notifications");
    return this.keys.fcm;
  }

  send(target: PushTarget, message: PushMessage) {
    return target.service === "fcm"
      ? this.sendGoogle(target.token, message)
      : this.sendApple(target, message);
  }

  private async sendApple({ service, token }: PushTarget, m: PushMessage) {
    // The token becomes part of a path.
    if (!/^[0-9a-f]{1,400}$/i.test(token)) return "gone";
    const host = service === "apns_sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    const { status, body } = await this.apple(
      `https://${host}`,
      {
        ":path": `/3/device/${token}`,
        authorization: `bearer ${await this.appleToken()}`,
        "apns-topic": APP_ID,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": String(seconds() + LIFETIME_SECONDS),
      },
      JSON.stringify({
        aps: { alert: { title: m.title, body: m.body }, sound: "default" },
        // Where the app's notification library looks for data.
        body: { bookingUid: m.bookingUid },
      }),
    );
    if (status === 200) return "sent" as const;
    if (status === 410 || /BadDeviceToken|DeviceTokenNotForTopic/.test(body)) return "gone";
    throw new Error(`Apple refused a notification: HTTP ${status} ${body.slice(0, 200)}`);
  }

  private async sendGoogle(token: string, m: PushMessage) {
    const res = await this.google(
      `https://fcm.googleapis.com/v1/projects/${this.fcmKeys().projectId}/messages:send`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${await this.googleToken()}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: m.title, body: m.body },
            data: { bookingUid: m.bookingUid },
            android: {
              priority: "HIGH",
              ttl: `${LIFETIME_SECONDS}s`,
              notification: { channel_id: "bookings" },
            },
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    if (res.ok) return "sent" as const;
    const body = await res.text();
    if (res.status === 404 && body.includes("UNREGISTERED")) return "gone";
    throw new Error(`Google refused a notification: HTTP ${res.status} ${body.slice(0, 200)}`);
  }
}

/** What a host wants to know at once. Their own changes are not news to them. */
function headline(event: BookingEvent, b: BookingDetails): string | undefined {
  switch (event.type) {
    case "created":
      return b.status === "pending" ? "New request to approve" : "New booking";
    case "rescheduled":
      if (event.offerFor) return "New time accepted";
      return b.status === "pending" ? "New time to approve" : "Booking moved";
    case "proposal_declined":
      return "New time declined";
    case "proposal_expired":
      return "No answer about the new time";
    case "seat_added":
      return "New guest";
    case "seat_cancelled":
      return "A guest cancelled";
    case "cancelled":
      return event.by === "host" ? undefined : "Booking cancelled";
    default:
      return undefined;
  }
}

/** The event and its time only: names and notes of guests do not pass through Apple or Google. */
export function pushMessage(
  event: BookingEvent,
  b: BookingDetails,
  host: Pick<HostDetails, "timezone" | "timeFormat">,
): PushMessage | undefined {
  const title = headline(event, b);
  if (!title) return undefined;
  const start = DateTime.fromJSDate(b.startAt, { zone: host.timezone }).setLocale("en");
  const time = start.toFormat(host.timeFormat === 12 ? "ccc d LLL, h:mm a" : "ccc d LLL, HH:mm");
  return { title, body: `${b.eventType?.title ?? "Meeting"} · ${time}`, bookingUid: b.uid };
}

export interface PushJob {
  deviceId: string;
  message: PushMessage;
}

/** One job for each phone, so that a retry never rings another one twice. */
export async function enqueuePush(tx: Queryable, event: BookingEvent, b: BookingDetails) {
  for (const host of b.hosts) {
    const message = pushMessage(event, b, host);
    if (!message) continue;
    const { rows } = await tx.query<{ device_id: string }>(
      "SELECT device_id FROM sessions WHERE user_id = $1 AND push_token IS NOT NULL AND expires_at > now()",
      [host.id],
    );
    for (const { device_id: deviceId } of rows)
      await enqueue(tx, "push.send", { deviceId, message } satisfies PushJob, { maxAttempts: 4 });
  }
}

export async function deliverPush(db: Queryable, sender: PushSender, job: PushJob): Promise<void> {
  // Read now: the person may have signed out since.
  const { rows } = await db.query<{ service: PushService; token: string }>(
    `SELECT s.push_service AS service, s.push_token AS token
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.device_id = $1 AND s.push_token IS NOT NULL AND s.expires_at > now()
        AND u.disabled_at IS NULL`,
    [job.deviceId],
  );
  const target = rows[0];
  if (!target || (await sender.send(target, job.message)) === "sent") return;
  await db.query(
    "UPDATE sessions SET push_service = NULL, push_token = NULL WHERE device_id = $1 AND push_token = $2",
    [job.deviceId, target.token],
  );
}
