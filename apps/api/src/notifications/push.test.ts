import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import { type AppleRequest, StorePushSender } from "./push.js";

const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = (key: typeof ec.privateKey) => key.export({ type: "pkcs8", format: "pem" }).toString();
const keys = {
  apns: { key: pem(ec.privateKey), keyId: "KEY1234567", teamId: "TEAM123456" },
  fcm: { projectId: "marscal-app", clientEmail: "push@x.test", privateKey: pem(rsa.privateKey) },
};
const message = { title: "New booking", body: "Intro call · Mon 4 Jan, 10:00", bookingUid: "u1" };
const part = (jwt: string, n: number) =>
  JSON.parse(Buffer.from(jwt.split(".")[n] ?? "", "base64url").toString());

describe("notifications to Apple", () => {
  const sender = (answer: { status: number; body: string }) => {
    const calls: Parameters<AppleRequest>[] = [];
    const push = new StorePushSender(keys, async (...call) => {
      calls.push(call);
      return answer;
    });
    return { calls, push };
  };

  it("signs in with the key of the app and names the booking", async () => {
    const { calls, push } = sender({ status: 200, body: "" });
    expect(await push.send({ service: "apns", token: "ab12" }, message)).toBe("sent");
    await push.send({ service: "apns_sandbox", token: "cd34" }, message);
    expect(calls.map(([origin, h]) => origin + h[":path"])).toEqual([
      "https://api.push.apple.com/3/device/ab12",
      "https://api.sandbox.push.apple.com/3/device/cd34",
    ]);
    const headers = calls[0]?.[1] ?? {};
    expect(headers["apns-topic"]).toBe("io.marscal.app");
    const jwt = headers.authorization?.replace("bearer ", "") ?? "";
    expect(part(jwt, 0)).toEqual({ alg: "ES256", kid: "KEY1234567" });
    expect(part(jwt, 1).iss).toBe("TEAM123456");
    const [head, claims, signature = ""] = jwt.split(".");
    const key = { key: ec.publicKey, dsaEncoding: "ieee-p1363" as const };
    expect(
      verify("sha256", Buffer.from(`${head}.${claims}`), key, Buffer.from(signature, "base64url")),
    ).toBe(true);
    // Apple refuses senders that make a new token for every notification.
    expect(calls[1]?.[1].authorization).toBe(headers.authorization);
    expect(JSON.parse(calls[0]?.[2] ?? "")).toEqual({
      aps: { alert: { title: message.title, body: message.body }, sound: "default" },
      body: { bookingUid: "u1" },
    });
  });

  it("tells a phone without the app from a problem that can pass", async () => {
    const to = { service: "apns", token: "ab12" } as const;
    const gone = { status: 410, body: '{"reason":"Unregistered"}' };
    expect(await sender(gone).push.send(to, message)).toBe("gone");
    const bad = { status: 400, body: '{"reason":"BadDeviceToken"}' };
    expect(await sender(bad).push.send(to, message)).toBe("gone");
    const busy = sender({ status: 503, body: "" }).push;
    await expect(busy.send(to, message)).rejects.toThrow("503");
    const path = sender({ status: 200, body: "" });
    expect(await path.push.send({ service: "apns", token: "../x" }, message)).toBe("gone");
    expect(path.calls).toEqual([]);
  });
});

describe("notifications to Google", () => {
  const sender = (status: number, body: object) => {
    const calls: { url: string; init: RequestInit }[] = [];
    const push = new StorePushSender(keys, undefined, async (url, init = {}) => {
      calls.push({ url: String(url), init });
      return String(url).includes("oauth2")
        ? Response.json({ access_token: "ya29" })
        : Response.json(body, { status });
    });
    return { calls, push };
  };

  it("signs in with the service account once and sends to the phone", async () => {
    const { calls, push } = sender(200, {});
    const to = { service: "fcm", token: "t:1" } as const;
    expect(await push.send(to, message)).toBe("sent");
    await push.send(to, message);
    expect(calls.map((c) => c.url)).toEqual([
      "https://oauth2.googleapis.com/token",
      "https://fcm.googleapis.com/v1/projects/marscal-app/messages:send",
      "https://fcm.googleapis.com/v1/projects/marscal-app/messages:send",
    ]);
    const jwt = new URLSearchParams(String(calls[0]?.init.body)).get("assertion") ?? "";
    expect(part(jwt, 1)).toMatchObject({ iss: "push@x.test" });
    const [head, claims, signature = ""] = jwt.split(".");
    expect(
      verify(
        "RSA-SHA256",
        Buffer.from(`${head}.${claims}`),
        rsa.publicKey,
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    expect(JSON.parse(String(calls[1]?.init.body)).message).toMatchObject({
      token: "t:1",
      notification: { title: message.title, body: message.body },
      data: { bookingUid: "u1" },
    });
  });

  it("forgets a phone without the app and tries again after other answers", async () => {
    const to = { service: "fcm", token: "t:1" } as const;
    const gone = { error: { details: [{ errorCode: "UNREGISTERED" }] } };
    expect(await sender(404, gone).push.send(to, message)).toBe("gone");
    await expect(sender(500, {}).push.send(to, message)).rejects.toThrow("500");
  });
});

describe("notification keys", () => {
  const env = {
    DATABASE_URL: "postgres://localhost/marscal",
    MARSCAL_PUBLIC_URL: "https://cal.example.com",
    MARSCAL_COOKIE_SECRET: "x".repeat(32),
    MARSCAL_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
    OIDC_ISSUER: "https://idp.example.com",
    OIDC_CLIENT_ID: "marscal",
    OIDC_CLIENT_SECRET: "secret",
  };
  const base64 = (text: string) => Buffer.from(text).toString("base64");

  it("reads the files of Apple and Google, and says which one is wrong", () => {
    expect(loadConfig(env).push).toBeUndefined();
    const account = {
      project_id: "marscal-app",
      client_email: "push@x.test",
      private_key: keys.fcm.privateKey,
    };
    expect(
      loadConfig({
        ...env,
        MARSCAL_APNS_KEY: base64(keys.apns.key),
        MARSCAL_APNS_KEY_ID: keys.apns.keyId,
        MARSCAL_APNS_TEAM_ID: keys.apns.teamId,
        MARSCAL_FCM_SERVICE_ACCOUNT: base64(JSON.stringify(account)),
      }).push,
    ).toEqual(keys);
    expect(() => loadConfig({ ...env, MARSCAL_APNS_KEY: "nonsense" })).toThrow("MARSCAL_APNS_KEY");
    expect(() => loadConfig({ ...env, MARSCAL_FCM_SERVICE_ACCOUNT: base64("{}") })).toThrow(
      "MARSCAL_FCM_SERVICE_ACCOUNT",
    );
  });
});
