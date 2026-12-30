import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GoogleCalendarClient, MicrosoftCalendarClient } from "./calendars/oauth-clients.js";
import type { CalendarClient } from "./calendars/types.js";
import { client, createHarness, databaseAvailable, type Harness } from "./test/harness.js";

const app = { clientId: "test", clientSecret: "secret" };
const credentials = () => ({
  accessToken: "test",
  refreshToken: "refresh",
  expiresAt: Date.now() + 3600000,
});

describe("meeting services that a calendar allows", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads Google Meet from the calendar list", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        items: [
          {
            id: "a",
            summary: "Work",
            accessRole: "owner",
            conferenceProperties: { allowedConferenceSolutionTypes: ["hangoutsMeet"] },
          },
          {
            id: "b",
            summary: "No Meet",
            accessRole: "owner",
            conferenceProperties: { allowedConferenceSolutionTypes: [] },
          },
          { id: "c", summary: "Not said", accessRole: "owner" },
        ],
      }),
    );
    const list = await new GoogleCalendarClient(app, credentials(), async () => {}).listCalendars();
    expect(list.map((c) => c.meetings)).toEqual([true, false, undefined]);
  });

  it("tells work accounts with Teams from personal Microsoft accounts", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({
        value: [
          {
            id: "a",
            name: "Work",
            canEdit: true,
            allowedOnlineMeetingProviders: ["teamsForBusiness"],
          },
          {
            id: "b",
            name: "Personal",
            canEdit: true,
            allowedOnlineMeetingProviders: ["skypeForConsumer"],
          },
        ],
      }),
    );
    const list = await new MicrosoftCalendarClient(
      { ...app, tenant: "common" },
      credentials(),
      async () => {},
    ).listCalendars();
    expect(list.map((c) => c.meetings)).toEqual([true, false]);
  });
});

const dbUp = await databaseAvailable();
describe.skipIf(!dbUp)("default location of a new event type", () => {
  let h: Harness;
  let ada: ReturnType<typeof client>;
  let adaId: string;
  let bobId: string;
  let teamId: string;
  let meetings: boolean | undefined;
  let count = 0;
  const provider: CalendarClient = {
    listCalendars: async () => [
      { externalId: "primary", name: "Work", color: null, readOnly: false, meetings },
    ],
    busy: async () => [],
    events: async () => [],
    upsertEvent: async () => "event",
    deleteEvent: async () => {},
  };
  /** Connects the account; its first calendar becomes the destination. */
  const connect = (userId: string, kind: "google" | "microsoft", allowed?: boolean) => {
    meetings = allowed;
    return h.app.marscal.calendars.addConnection(userId, kind, "account", credentials());
  };
  const create = (more: object = {}) =>
    ada("POST", "/api/event-types", {
      slug: `event-${++count}`,
      title: "Event",
      durationMinutes: 30,
      ...more,
    });
  const suggested = async (query = "") =>
    (await ada("GET", `/api/event-types/location-defaults${query}`)).body.suggested;

  beforeAll(async () => {
    h = await createHarness({
      config: { google: app, microsoft: { ...app, tenant: "common" } },
      calendarClientFactory: () => provider,
    });
    ada = client(
      h,
      await h.login({ subject: "a", email: "ada@example.com", groups: ["marscal-admins"] }),
    );
    const bob = client(h, await h.login({ subject: "b", email: "bob@example.com" }));
    adaId = (await ada("GET", "/api/me")).body.id;
    bobId = (await bob("GET", "/api/me")).body.id;
    teamId = (await ada("POST", "/api/teams", { slug: "sales", name: "Sales" })).body.id;
    for (const id of [adaId, bobId])
      await ada("PUT", `/api/teams/${teamId}/members/${id}`, { role: "member" });
  });
  beforeEach(async () => {
    await h.db.query("UPDATE users SET destination_calendar_id = NULL");
    await h.db.query("DELETE FROM calendar_connections");
  });
  afterAll(() => h?.close());

  it.each([
    ["google", "google_meet"],
    ["microsoft", "microsoft_teams"],
  ] as const)("is the meeting service of a %s calendar", async (kind, location) => {
    await connect(adaId, kind, true);
    expect(await suggested()).toBe(location);
    const made = await create();
    expect(made.status).toBe(201);
    expect(made.body.location).toEqual({ kind: location });
  });

  it.each([
    ["there is no calendar", null],
    ["the account cannot create meetings", false],
    ["the provider does not say", undefined],
  ] as const)("has to be chosen when %s", async (_when, allowed) => {
    if (allowed !== null) await connect(adaId, "microsoft", allowed);
    expect((await ada("GET", "/api/event-types/location-defaults")).body).toEqual({
      suggested: null,
      generatedHost: "kmeet.example",
    });
    const refused = await create();
    expect(refused.status).toBe(400);
    expect(refused.body.error).toBe("location_required");
    expect((await create({ location: { kind: "video" } })).body.location).toEqual({
      kind: "video",
    });
  });

  it("has to be chosen when the account stopped working", async () => {
    await connect(adaId, "google", true);
    await h.db.query("UPDATE calendar_connections SET status = 'error'");
    expect(await suggested()).toBeNull();
    expect((await create()).body.error).toBe("location_required");
  });

  it("works for a team only when all its hosts have the same service", async () => {
    const team = {
      teamId,
      schedulingType: "collective",
      hosts: [adaId, bobId].map((userId) => ({ userId, role: "fixed" })),
    };
    await connect(adaId, "microsoft", true);
    expect(await suggested(`?teamId=${teamId}`)).toBeNull();
    expect((await create(team)).body.error).toBe("location_required");

    const other = await connect(bobId, "google", true);
    expect(await suggested(`?teamId=${teamId}`)).toBeNull();
    expect((await create(team)).body.error).toBe("location_required");

    await h.app.marscal.calendars.removeConnection(bobId, other);
    await connect(bobId, "microsoft", true);
    expect(await suggested(`?teamId=${teamId}`)).toBe("microsoft_teams");
    expect((await create(team)).body.location).toEqual({ kind: "microsoft_teams" });
  });

  it("stays as it is when an update does not name it", async () => {
    const made = (await create({ location: { kind: "phone" } })).body;
    const saved = await ada("PUT", `/api/event-types/${made.id}`, {
      slug: made.slug,
      title: "Renamed",
      durationMinutes: 30,
    });
    expect(saved.body).toMatchObject({ title: "Renamed", location: { kind: "phone" } });
  });
});
