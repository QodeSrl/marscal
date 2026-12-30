import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePublicPath } from "@marscal/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  client,
  createHarness,
  databaseAvailable,
  type Harness,
  upcomingMonday,
} from "./test/harness.js";

describe("canonical public addresses", () => {
  it("distinguishes personal event pages and company profiles without aliases", () => {
    expect(parsePublicPath("/acme/ada", "")).toMatchObject({
      kind: "user",
      slug: "acme",
      event: "ada",
    });
    expect(parsePublicPath("/acme/ada", "acme")).toMatchObject({
      kind: "user",
      slug: "ada",
      event: undefined,
    });
    expect(parsePublicPath("/acme/ada/intro", "acme")).toMatchObject({
      kind: "user",
      slug: "ada",
      event: "intro",
    });
    expect(parsePublicPath("/acme/team/sales/demo", "acme")).toMatchObject({
      kind: "team",
      slug: "sales",
      event: "demo",
    });
    expect(parsePublicPath("/embed/acme/forms/contact", "acme")).toMatchObject({
      kind: "form",
      slug: "contact",
      embedded: true,
    });
    expect(parsePublicPath("/acme/booking/abc_123", "acme")).toMatchObject({
      kind: "booking",
      uid: "abc_123",
    });
    for (const path of [
      "/ada/intro",
      "/old/ada/intro",
      "/acme/ada/intro/extra",
      "/acme/api",
      "/acme/%2Fada",
      "/acme/%FF",
      "/acme//ada",
    ])
      expect(parsePublicPath(path, "acme"), path).toBeNull();
  });
});

const dbUp = await databaseAvailable();
describe.skipIf(!dbUp)("organisation profile and booking URL lifecycle", () => {
  let h: Harness;
  let admin: ReturnType<typeof client>;
  let member: ReturnType<typeof client>;
  let publicClient: ReturnType<typeof client>;
  let directory: string;
  let eventId: string;
  let revision = 0;
  let uid: string;
  let token: string;
  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "marscal-public-paths-"));
    await writeFile(join(directory, "index.html"), "<!doctype html><title>Marscal fixture</title>");
    h = await createHarness({
      config: {
        webDist: directory,
        cloud: { allowedDomains: ["example.com"], allowedEmails: [], hostLimit: 10 },
      },
    });
    admin = client(
      h,
      await h.login({ subject: "owner", email: "owner@example.com", groups: ["marscal-admins"] }),
    );
    member = client(h, await h.login({ subject: "member", email: "member@example.com" }));
    publicClient = client(h);
    eventId = (
      await admin("POST", "/api/event-types", {
        location: { kind: "video" },
        slug: "intro",
        title: "Intro",
        durationMinutes: 30,
        minimumNoticeMinutes: 0,
      })
    ).body.id;
    // The first administrator to sign in is the retained Personal host.
    const ownerId = (await admin("GET", "/api/me")).body.id;
    expect(
      (await h.db.query("SELECT personal_host_id FROM cloud_settings")).rows[0].personal_host_id,
    ).toBe(ownerId);
  });
  afterAll(async () => {
    await h?.close();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("keeps company setup optional during an existing trial and displays the active SSO provider", async () => {
    expect((await publicClient("GET", "/api/organisation")).status).toBe(401);
    expect((await member("GET", "/api/organisation")).status).toBe(403);
    expect((await admin("GET", "/api/organisation")).body).toEqual({
      name: "",
      slug: "",
      logo: null,
      revision: 0,
    });
    await h.db.query(
      `UPDATE cloud_settings SET trial_started_at = now(), trial_ends_at = now() + interval '14 days'
       WHERE id AND trial_started_at IS NULL`,
    );
    expect((await admin("GET", "/api/organisation")).body.slug).toBe("");
    expect((await admin("GET", "/api/admin/authentication")).body.active.providerName).toBe("Test");
    expect((await publicClient("GET", "/owner/intro")).status).toBe(200);
  });

  it("checks permissions, reserved addresses and stale revisions without modifying billing", async () => {
    const profile = { name: "Example", slug: "acme", revision };
    expect((await member("PUT", "/api/organisation", profile)).status).toBe(403);
    const key = (await admin("POST", "/api/api-keys", { name: "organisation-test" })).body.key;
    expect((await client(h, key)("PUT", "/api/organisation", profile)).status).toBe(403);
    for (const slug of [
      "app",
      "api",
      "team",
      "forms",
      "brand",
      "embed",
      "a/b",
      "../admin",
      "UPPER",
      "a-",
    ])
      expect((await admin("PUT", "/api/organisation", { ...profile, slug })).status, slug).toBe(
        400,
      );
    expect((await admin("PUT", "/api/organisation", { ...profile, name: " " })).status).toBe(400);
    expect((await admin("PUT", "/api/organisation", { ...profile, unknown: true })).status).toBe(
      400,
    );
    const before = (await admin("GET", "/api/cloud")).body;
    const settings = (await admin("GET", "/api/admin/settings")).body;
    const results = await Promise.all([
      admin("PUT", "/api/organisation", profile),
      admin("PUT", "/api/organisation", profile),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    revision++;
    expect((await admin("GET", "/api/cloud")).body).toEqual(before);
    expect((await admin("GET", "/api/admin/settings")).body).toEqual({
      ...settings,
      organizationName: "Example",
    });
    expect((await admin("GET", "/api/me")).body.organisationSlug).toBe("acme");
    const config = (await publicClient("GET", "/api/auth/config")).body;
    expect(config.organisationSlug).toBe("acme");
    expect(config).not.toHaveProperty("vatId");
  });

  it("uses the canonical namespace everywhere and removes old pages without redirects", async () => {
    expect((await admin("GET", "/api/event-types")).body[0].bookingPath).toBe("/acme/owner/intro");
    expect(
      (await publicClient("GET", "/api/public/users/owner")).body.eventTypes[0].bookingPath,
    ).toBe("/acme/owner/intro");
    const team = (await admin("POST", "/api/teams", { name: "Sales", slug: "sales" })).body;
    const ownerId = (await admin("GET", "/api/me")).body.id;
    const teamEvent = await admin("POST", "/api/event-types", {
      location: { kind: "video" },
      title: "Demo",
      slug: "demo",
      durationMinutes: 30,
      teamId: team.id,
      schedulingType: "collective",
      hosts: [{ userId: ownerId, role: "fixed" }],
    });
    expect(teamEvent.status).toBe(201);
    expect(teamEvent.body.bookingPath).toBe("/acme/team/sales/demo");
    const form = await admin("POST", "/api/routing-forms", {
      slug: "contact",
      name: "Contact",
      fields: [],
      routes: [],
      fallback: { type: "event_type", eventTypeId: eventId },
    });
    expect(form.status).toBe(201);
    expect(
      (await publicClient("POST", "/api/public/forms/contact", { responses: {} })).body.url,
    ).toBe("/acme/owner/intro");
    for (const path of [
      "/acme/owner",
      "/acme/owner/intro",
      "/acme/team/sales/demo",
      "/embed/acme/owner/intro",
      "/acme/forms/contact",
    ])
      expect((await publicClient("GET", path)).status, path).toBe(200);
    for (const path of [
      "/owner/intro",
      "/team/sales/demo",
      "/old/owner/intro",
      "/embed/owner/intro",
    ])
      expect((await publicClient("GET", path)).status, path).toBe(404);
    for (const [path, status] of [
      ["/login", 200],
      ["/app/bookings", 200],
      ["/acme/owner/intro", 200],
      ["/owner/intro", 404],
    ] as const) {
      const head = await h.app.inject({ method: "HEAD", url: path });
      expect(head.statusCode, path).toBe(status);
      expect(head.body).toBe("");
    }
  });

  it("updates guest manage, reschedule and outbox links while preserving bookings", async () => {
    const booked = await publicClient("POST", "/api/public/bookings", {
      eventTypeId: eventId,
      start: `${upcomingMonday()}T11:00:00.000Z`,
      attendee: { name: "Guest", email: "guest@outside.test", timezone: "UTC" },
    });
    expect(booked.status).toBe(201);
    uid = booked.body.uid;
    token = booked.body.manageToken;
    const changed = await admin("PUT", "/api/organisation", {
      name: "Example",
      slug: "example",
      revision,
    });
    expect(changed.status).toBe(200);
    revision++;
    await h.drain();
    const mail = h.mailer.sent.map((m) => m.html + m.text).join("\n");
    expect(mail).toContain(`/example/booking/${uid}?token=`);
    expect(mail).not.toContain(`/acme/booking/${uid}`);
    const manage = await publicClient("GET", `/api/public/bookings/${uid}?token=${token}`);
    expect(manage.body).toMatchObject({
      ownerPath: "/example/owner",
      bookingPath: "/example/owner/intro",
    });
    expect((await publicClient("GET", `/example/booking/${uid}?token=${token}`)).status).toBe(200);
    expect((await publicClient("GET", "/acme/owner/intro")).status).toBe(404);
    expect((await h.db.query("SELECT count(*)::int AS n FROM bookings")).rows[0]?.n).toBe(1);
    await h.db.query("UPDATE cloud_settings SET trial_ends_at = now() - interval '1 second'");
    expect((await publicClient("GET", "/api/auth/config")).body.organisationSlug).toBe("example");
    expect((await admin("GET", "/api/admin/authentication")).body.active.providerName).toBe("Test");
  });

  it("can return to personal addresses without an alias or automatic subscription change", async () => {
    expect(
      (await admin("PUT", "/api/organisation", { name: "Example", slug: "", revision })).status,
    ).toBe(200);
    expect((await publicClient("GET", "/owner/intro")).status).toBe(200);
    expect((await publicClient("GET", "/example/owner/intro")).status).toBe(404);
    expect((await admin("GET", "/api/cloud")).body.status).toBe("expired");
  });
});
