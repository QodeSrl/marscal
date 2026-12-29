import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleCalendarClient, MicrosoftCalendarClient } from "./calendars/oauth-clients.js";
import type { CalendarEvent } from "./calendars/types.js";
import { client, createHarness, databaseAvailable, upcomingMonday } from "./test/harness.js";

const app = { clientId: "test", clientSecret: "test", tenant: "common" };
const creds = { accessToken: "test", refreshToken: "refresh", expiresAt: Date.now() + 3600000 };
const day = upcomingMonday();
const at = (hour: number) => `${day}T${hour}:00:00.000Z`;

afterEach(() => vi.unstubAllGlobals());

describe.skipIf(!(await databaseAvailable()))("calendar updates through the outbox", () => {
  it.each([
    ["google", "video"],
    ["google", "google_meet"],
    ["microsoft", "video"],
    ["microsoft", "microsoft_teams"],
  ] as const)("moves one %s event for %s and sends one updated invite", async (provider, kind) => {
    const h = await createHarness({ config: { google: app, microsoft: app } });
    try {
      const host = client(h, await h.login({ subject: "host", email: "host@example.com" }));
      const guest = client(h);
      const writes: { method: string; path: string; body: Record<string, unknown> }[] = [];
      const link =
        provider === "google"
          ? "https://meet.google.com/abc-defg-hij"
          : "https://teams.microsoft.com/l/meetup-join/test";
      vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
        const path = new URL(url).pathname;
        if (path.endsWith("/calendarList"))
          return Response.json({ items: [{ id: "work", summary: "Work", accessRole: "owner" }] });
        if (path.endsWith("/calendars"))
          return Response.json({ value: [{ id: "work", name: "Work", canEdit: true }] });
        if (path.endsWith("/freeBusy")) return Response.json({ calendars: { work: { busy: [] } } });
        if (path.endsWith("/calendarView")) return Response.json({ value: [] });
        writes.push({
          method: init.method ?? "GET",
          path,
          body: JSON.parse(String(init.body ?? "{}")),
        });
        if (init.method === "DELETE") return new Response(null, { status: 204 });
        const room =
          kind === "google_meet"
            ? { hangoutLink: link }
            : kind === "microsoft_teams"
              ? { onlineMeeting: { joinUrl: link } }
              : {};
        return Response.json({ id: "original", ...room });
      });
      const user = (await host("GET", "/api/me")).body;
      await h.app.marscal.calendars.addConnection(user.id, provider, "work", creds);
      const type = await host("POST", "/api/event-types", {
        slug: "demo",
        title: "Demo",
        minimumNoticeMinutes: 0,
        durationMinutes: 30,
        location: { kind },
      });
      expect(type.status, JSON.stringify(type.body)).toBe(201);
      const first = await guest("POST", "/api/public/bookings", {
        eventTypeId: type.body.id,
        start: at(10),
        attendee: { name: "Guest", email: "guest@example.com", timezone: "UTC" },
      });
      expect(first.status).toBe(201);
      await h.drain();
      const reference = async () =>
        (await h.db.query("SELECT id, external_id FROM booking_references")).rows;
      const before = await reference();
      expect(before).toHaveLength(1);
      const originalLink = (await host("GET", `/api/bookings/${first.body.uid}`)).body.location
        .value;
      expect(originalLink).toBeTruthy();
      h.mailer.sent.length = 0;
      const moved = await guest("POST", "/api/public/bookings", {
        eventTypeId: type.body.id,
        start: at(11),
        rescheduleUid: first.body.uid,
        manageToken: first.body.manageToken,
      });
      expect(moved.status).toBe(201);
      expect(writes.map((w) => w.method)).toEqual(["POST"]);
      await h.drain();
      expect(await reference()).toEqual(before);
      expect(writes.map((w) => w.method)).toEqual(["POST", "PATCH"]);
      expect(writes[1]?.path).toMatch(/\/events\/original$/);
      expect(writes[1]?.body.start).toEqual(
        provider === "google"
          ? { dateTime: at(11) }
          : { dateTime: at(11).replace("Z", ""), timeZone: "UTC" },
      );
      expect(writes[1]?.body).not.toHaveProperty("attendees");
      const invites = h.mailer.sent.filter((m) => m.ics);
      expect(invites).toHaveLength(1);
      expect(invites[0]?.to).toBe("guest@example.com");
      const invite = invites[0]?.ics?.content.replace(/\r\n /g, "");
      expect(invite).toContain(`UID:${first.body.uid}@marscal`);
      expect(invite).toContain(`DTSTART:${day.replaceAll("-", "")}T110000Z`);
      expect(invite).toContain(originalLink);
      if (kind !== "video") expect(originalLink).toBe(link);
      await guest("POST", `/api/public/bookings/${moved.body.uid}/cancel`, {
        token: moved.body.manageToken,
      });
      await h.drain();
      expect(writes.map((w) => w.method)).toEqual(["POST", "PATCH", "DELETE"]);
      expect(writes[2]?.path).toMatch(/\/events\/original$/);
      expect(await reference()).toEqual([]);
    } finally {
      await h.close();
    }
  });
});

it.each(["google", "microsoft"])(
  "only replaces a missing %s event, also on retry",
  async (provider) => {
    const c =
      provider === "google"
        ? new GoogleCalendarClient(app, creds, async () => {})
        : new MicrosoftCalendarClient(app, creds, async () => {});
    const event: CalendarEvent = {
      icalUid: "test@marscal",
      ics: "",
      title: "Demo",
      description: "Updated",
      location: "Office",
      start: new Date(at(10)),
      end: new Date(at(11)),
    };
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new Error("lost response"))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        provider === "google"
          ? new Response(null, { status: 409 })
          : Response.json({ id: "replacement" }),
      )
      .mockResolvedValueOnce(Response.json({ id: "replacement" }));
    vi.stubGlobal("fetch", send);
    const update = () => c.upsertEvent("work", event, "same-job", "old");
    await expect(update()).rejects.toThrow("503");
    expect(send).toHaveBeenCalledTimes(1);
    await expect(update()).rejects.toThrow("lost response");
    expect(await update()).toBe("replacement");
    const posts = send.mock.calls
      .filter(([, init]) => init.method === "POST")
      .map(([, init]) => JSON.parse(init.body));
    expect(posts).toHaveLength(2);
    expect(posts[0]).toEqual(posts[1]);
    expect(provider === "google" ? posts[0].id : posts[0].transactionId).toBeTruthy();
  },
);
