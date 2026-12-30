import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deviceMayUse } from "./auth/devices.js";
import type { PushMessage, PushTarget } from "./notifications/push.js";
import { connectPhone, phoneToken } from "./test/device.js";
import {
  client,
  createHarness,
  databaseAvailable,
  type Harness,
  upcomingMonday,
} from "./test/harness.js";

describe.skipIf(!(await databaseAvailable()))("the app on a phone", () => {
  let h: Harness;
  let session: string;
  let host: ReturnType<typeof client>;
  let admin: ReturnType<typeof client>;
  let hostId: string;
  const sent: (PushTarget & PushMessage)[] = [];
  let answer: () => "sent" | "gone" = () => "sent";
  const monday = upcomingMonday();

  beforeAll(async () => {
    h = await createHarness({
      config: { push: { apns: { key: "test", keyId: "K", teamId: "T" } } },
      pushSender: {
        send: async (target, message) => {
          sent.push({ ...target, ...message });
          return answer();
        },
      },
    });
    admin = client(
      h,
      await h.login({ subject: "1", email: "root@example.com", groups: ["marscal-admins"] }),
    );
    session = await h.login({ subject: "2", email: "hana@example.com", name: "Hana" });
    host = client(h, session);
    hostId = (await host("GET", "/api/me")).body.id;
  });
  beforeEach(() => {
    sent.length = 0;
    answer = () => "sent";
  });
  afterAll(() => h?.close());

  it("signs in with a code that only the app can use, and only once", async () => {
    const { started, url, state, code, exchange } = await connectPhone(h.app, session);
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    expect(`${url?.protocol}//${url?.host}`).toBe("io.marscal.app://signed-in");
    expect(url?.searchParams.get("state")).toBe(state);
    // Not a session yet, neither as a cookie nor as a token.
    for (const secret of [code, `mdev_${code}`])
      expect((await client(h, secret)("GET", "/api/me")).status).toBe(401);
    expect((await host("GET", "/api/me/devices")).body).toEqual([]);

    const done = await exchange();
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.headers["cache-control"]).toBe("no-store");
    expect((await client(h, done.body.token)("GET", "/api/me")).body.email).toBe(
      "hana@example.com",
    );
    expect((await exchange()).body.error).toBe("invalid_code");
    // The token is for the header: as a browser cookie it opens nothing.
    const cookie = await h.app.inject({
      url: "/api/me",
      cookies: { marscal_session: done.body.token },
    });
    expect(cookie.statusCode).toBe(401);
  });

  it("ends a code that somebody else tries, and one that is too old", async () => {
    const stolen = await connectPhone(h.app, session);
    expect((await stolen.exchange({ verifier: "x".repeat(43) })).status).toBe(400);
    expect((await stolen.exchange()).status).toBe(400);
    const late = await connectPhone(h.app, session);
    await h.db.query(
      "UPDATE sessions SET expires_at = now() - interval '1 second' WHERE app_challenge IS NOT NULL",
    );
    expect((await late.exchange()).status).toBe(400);
  });

  it("needs a signed-in browser to add a phone", async () => {
    const token = await phoneToken(h.app, session);
    const key = (await host("POST", "/api/api-keys", { name: "k" })).body.key;
    expect((await connectPhone(h.app, "nobody")).started.status).toBe(401);
    for (const secret of [token, key])
      expect((await connectPhone(h.app, secret)).started.status).toBe(403);
  });

  it("gives a phone what the app needs and nothing more", async () => {
    const phone = client(h, await phoneToken(h.app, session));
    for (const path of [
      "me",
      "event-types",
      "schedules",
      "out-of-office",
      "bookings?scope=upcoming",
    ])
      expect((await phone("GET", `/api/${path}`)).status, path).toBe(200);
    for (const [method, path] of [
      ["PATCH", "me"],
      ["GET", "me/devices"],
      ["GET", "api-keys"],
      ["POST", "api-keys"],
      ["POST", "me/passkeys/options"],
      ["GET", "calendars"],
      ["GET", "admin/users"],
      ["GET", "%61dmin/users"],
    ] as const)
      expect((await phone(method, `/api/${path}`, method === "GET" ? undefined : {})).status).toBe(
        403,
      );
    expect(deviceMayUse("GET", undefined)).toBe(false);
  });

  it("lists phones, signs them out and keeps one in use signed in", async () => {
    const token = await phoneToken(h.app, session, "Pixel\u202e\n11");
    const devices = (await host("GET", "/api/me/devices")).body;
    expect(devices[0]).toMatchObject({ name: "Pixel  11", notifications: false });

    await h.db.query(
      "UPDATE sessions SET last_used_at = now() - interval '2 days', expires_at = now() + interval '1 day' WHERE device_id = $1",
      [devices[0].id],
    );
    await client(h, token)("GET", "/api/me");
    const { rows } = await h.db.query(
      "SELECT expires_at > now() + interval '29 days' AS renewed FROM sessions WHERE device_id = $1",
      [devices[0].id],
    );
    expect(rows[0].renewed).toBe(true);

    // Nobody else can remove it, not even an administrator by its number.
    expect((await admin("DELETE", `/api/me/devices/${devices[0].id}`)).status).toBe(404);
    expect((await host("DELETE", `/api/me/devices/${devices[0].id}`)).status).toBe(204);
    expect((await client(h, token)("GET", "/api/me")).status).toBe(401);

    const other = client(h, await phoneToken(h.app, session));
    expect((await other("POST", "/api/auth/logout")).body).toEqual({ redirectUrl: null });
    expect((await other("GET", "/api/me")).status).toBe(401);
    // The browser stays signed in.
    expect((await host("GET", "/api/me")).status).toBe(200);
  });

  it("tells the phones of a host about bookings, without the guest's data", async () => {
    await h.db.query("DELETE FROM sessions WHERE device_id IS NOT NULL");
    await host("PATCH", "/api/me", { timezone: "Europe/Rome", timeFormat: 24 });
    const phone = client(h, await phoneToken(h.app, session));
    const push = (token: string, service = "apns") =>
      phone("PUT", "/api/me/device/push", { push: { service, token } });
    expect((await push("abc", "fcm")).body).toEqual({ available: false });
    expect((await push("abc")).body).toEqual({ available: true });
    expect((await host("GET", "/api/me/devices")).body[0].notifications).toBe(true);
    // A second phone without notifications stays silent.
    await phoneToken(h.app, session);

    const event = await host("POST", "/api/event-types", {
      location: { kind: "video" },
      slug: "intro",
      title: "Intro call",
      durationMinutes: 30,
      minimumNoticeMinutes: 0,
    });
    const book = async (time: string) => {
      const res = await client(h)("POST", "/api/public/bookings", {
        eventTypeId: event.body.id,
        start: `${monday}T${time}:00.000Z`,
        attendee: { name: "Gail Guest", email: "gail@example.com", timezone: "Europe/Rome" },
        notes: "Private note",
      });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      await h.drain();
      return res.body as { uid: string; manageToken: string };
    };
    const first = await book("10:00");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      service: "apns",
      token: "abc",
      title: "New booking",
      bookingUid: first.uid,
    });
    expect(sent[0]?.body).toMatch(/^Intro call · Mon \d+ \w{3}, 1[12]:00$/);
    expect(JSON.stringify(sent)).not.toMatch(/Gail|gail|Private/);

    // The host's own change is not news. The guest's is.
    expect((await phone("POST", `/api/bookings/${first.uid}/cancel`, {})).status).toBeLessThan(300);
    await h.drain();
    expect(sent).toHaveLength(1);
    const second = await book("12:00");
    await client(h)("POST", `/api/public/bookings/${second.uid}/cancel`, {
      token: second.manageToken,
    });
    await h.drain();
    expect(sent.map((m) => m.title)).toEqual(["New booking", "New booking", "Booking cancelled"]);

    // The app was removed from the phone: no more tries.
    answer = () => "gone";
    await book("14:00");
    expect(sent).toHaveLength(4);
    await book("16:00");
    expect(sent).toHaveLength(4);
    expect((await push("def")).body).toEqual({ available: true });
    expect((await phone("PUT", "/api/me/device/push", { push: null })).body).toEqual({
      available: false,
    });
    await book("15:00");
    expect(sent).toHaveLength(4);
  });

  it("tells the app that phones can sign in", async () => {
    expect((await client(h)("GET", "/api/auth/config")).body.phoneSignIn).toBe(true);
  });

  it("offers new times from a phone and tells it the answer", async () => {
    await h.db.query("DELETE FROM sessions WHERE device_id IS NOT NULL");
    const phone = client(h, await phoneToken(h.app, session));
    await phone("PUT", "/api/me/device/push", { push: { service: "apns", token: "abc" } });
    const event = await host("POST", "/api/event-types", {
      location: { kind: "video" },
      slug: "review",
      title: "Review",
      durationMinutes: 30,
      minimumNoticeMinutes: 0,
    });
    const tuesday = new Date(Date.parse(monday) + 86_400_000).toISOString().slice(0, 10);
    const at = (time: string) => `${tuesday}T${time}:00.000Z`;
    const booked = await client(h)("POST", "/api/public/bookings", {
      eventTypeId: event.body.id,
      start: at("10:00"),
      attendee: { name: "Gail Guest", email: "gail@example.com", timezone: "Europe/Rome" },
    });
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    await h.drain();
    sent.length = 0;

    const { uid, manageToken: token } = booked.body;
    const offer = `/api/bookings/${uid}/proposal`;
    const range = new URLSearchParams({ start: at("08:00"), end: at("15:00") });
    const { slots } = (await phone("GET", `${offer}/slots?${range}`)).body;
    expect(slots).toContainEqual({ start: at("12:00") });
    const propose = () => phone("POST", offer, { starts: [at("12:00")] });
    const reply = (what: string, body: object) =>
      client(h)("POST", `/api/public/bookings/${uid}/proposal/${what}`, { token, ...body });

    expect((await propose()).status).toBe(204);
    expect((await phone("DELETE", offer)).status).toBe(204);
    await propose();
    await reply("decline", { message: "Private note" });
    await h.drain();
    // Their own offer is not news to them, and neither is taking it back.
    expect(sent.map((m) => m.title)).toEqual(["New time declined"]);
    await propose();
    expect((await reply("accept", { start: at("12:00") })).status).toBeLessThan(300);
    await h.drain();
    expect(sent.map((m) => m.title)).toEqual(["New time declined", "New time accepted"]);
    expect(sent[1]?.body).toMatch(/^Review · Tue \d+ \w{3}, 1[34]:00$/);
    expect(JSON.stringify(sent)).not.toMatch(/Gail|gail|Private/);
  });

  it("signs a phone out with its person", async () => {
    const phone = client(h, await phoneToken(h.app, session));
    expect((await phone("GET", "/api/me")).status).toBe(200);
    expect((await admin("PATCH", `/api/admin/users/${hostId}`, { disabled: true })).status).toBe(
      200,
    );
    expect((await phone("GET", "/api/me")).status).toBe(401);
    const { rowCount } = await h.db.query("SELECT 1 FROM sessions WHERE user_id = $1", [hostId]);
    expect(rowCount).toBe(0);
  });
});
