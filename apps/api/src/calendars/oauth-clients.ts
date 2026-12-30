import { createHash } from "node:crypto";
import type { Interval } from "@marscal/core";
import { DateTime } from "luxon";
import type { OAuthApp } from "../config.js";
import {
  CalendarAuthError,
  type CalendarClient,
  type CalendarEvent,
  CalendarProviderError,
  type OAuthCredentials,
  type RemoteCalendar,
  type RemoteEvent,
} from "./types.js";

type Persist = (creds: OAuthCredentials) => Promise<void>;

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
}

async function postForm(url: string, params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as TokenResponse & {
    error?: string;
    error_description?: string;
  };
  if (!res.ok) {
    const msg = body.error_description ?? body.error ?? `HTTP ${res.status}`;
    throw body.error === "invalid_grant" ? new CalendarAuthError(msg) : new Error(msg);
  }
  return body;
}

const gone = () => new CalendarProviderError(404, "The calendar no longer exists");

function credsFrom(t: TokenResponse, previousRefresh?: string): OAuthCredentials {
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token ?? previousRefresh ?? "",
    expiresAt: Date.now() + (t.expires_in - 60) * 1000,
  };
}

/** Shared token handling: refreshes shortly before expiry and persists new tokens. */
abstract class OAuthCalendarClient implements CalendarClient {
  constructor(
    protected creds: OAuthCredentials,
    private readonly persist: Persist,
  ) {}

  protected abstract refresh(refreshToken: string): Promise<TokenResponse>;
  abstract listCalendars(): Promise<RemoteCalendar[]>;
  abstract busy(calendarIds: string[], range: Interval, zone: string): Promise<Interval[]>;
  abstract events(calendarId: string, range: Interval, zone: string): Promise<RemoteEvent[]>;
  abstract upsertEvent(
    calendarId: string,
    event: CalendarEvent,
    key: string,
    externalId?: string,
  ): Promise<string>;
  abstract deleteEvent(calendarId: string, externalId: string): Promise<void>;

  private renewal: Promise<string> | undefined;

  /** Calls made at the same time share one renewal. */
  protected async token(): Promise<string> {
    if (Date.now() < this.creds.expiresAt) return this.creds.accessToken;
    this.renewal ??= this.renew().finally(() => {
      this.renewal = undefined;
    });
    return this.renewal;
  }

  private async renew(): Promise<string> {
    if (!this.creds.refreshToken)
      throw new CalendarAuthError("Connection expired; reconnect the calendar");
    this.creds = credsFrom(await this.refresh(this.creds.refreshToken), this.creds.refreshToken);
    await this.persist(this.creds);
    return this.creds.accessToken;
  }

  protected async api<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${await this.token()}`,
        "content-type": "application/json",
        ...init.headers,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401) throw new CalendarAuthError("The provider rejected the access token");
    // Both providers return the event on PATCH. A missing response does not prove it is gone.
    if (res.status === 204 && init.method === "PATCH")
      throw new CalendarProviderError(204, "The provider did not return the updated event");
    if (res.status === 204 || res.status === 404 || res.status === 410) return undefined as T;
    if (!res.ok)
      throw new CalendarProviderError(
        res.status,
        `${init.method ?? "GET"} ${new URL(url).pathname} failed with ${res.status}: ${(await res.text()).slice(0, 300)}`,
      );
    return (await res.json()) as T;
  }
}

// ── Google Calendar ─────────────────────────────────────────────────────────

const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
];
const GCAL = "https://www.googleapis.com/calendar/v3";
/** Google refuses a free/busy question about more calendars. */
const FREE_BUSY_CALENDARS = 50;

export const google = {
  /** `account` signs in to a known account again, without the choice. */
  authorizeUrl(app: OAuthApp, redirectUri: string, state: string, account?: string): string {
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.search = new URLSearchParams({
      client_id: app.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: GOOGLE_SCOPES.join(" "),
      access_type: "offline",
      // Consent returns a refresh token. The choice lets people add a second account.
      ...(account
        ? { prompt: "consent", login_hint: account }
        : { prompt: "consent select_account" }),
      state,
    }).toString();
    return u.href;
  },
  async exchange(
    app: OAuthApp,
    redirectUri: string,
    code: string,
  ): Promise<{ creds: OAuthCredentials; account: string }> {
    const t = await postForm("https://oauth2.googleapis.com/token", {
      code,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    });
    const payload = t.id_token
      ? JSON.parse(Buffer.from(t.id_token.split(".")[1] ?? "", "base64url").toString())
      : {};
    return { creds: credsFrom(t), account: payload.email ?? "Google account" };
  },
};

export class GoogleCalendarClient extends OAuthCalendarClient {
  constructor(
    private readonly app: OAuthApp,
    creds: OAuthCredentials,
    persist: Persist,
  ) {
    super(creds, persist);
  }

  protected refresh(refreshToken: string) {
    return postForm("https://oauth2.googleapis.com/token", {
      client_id: this.app.clientId,
      client_secret: this.app.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
  }

  /** Every page of a list, or undefined when what it belongs to is gone. */
  private async pages<T>(path: string, params: Record<string, string>): Promise<T[] | undefined> {
    const out: T[] = [];
    for (let pageToken = ""; ; ) {
      const query = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) });
      const r = await this.api<{ items?: T[]; nextPageToken?: string } | undefined>(
        `${GCAL}${path}?${query}`,
      );
      if (!r) return undefined;
      for (const item of r.items ?? []) out.push(item);
      if (!r.nextPageToken) return out;
      pageToken = r.nextPageToken;
    }
  }

  async listCalendars(): Promise<RemoteCalendar[]> {
    const items = await this.pages<{
      id: string;
      summary: string;
      summaryOverride?: string;
      backgroundColor?: string;
      accessRole: string;
      hidden?: boolean;
      conferenceProperties?: { allowedConferenceSolutionTypes?: string[] };
    }>("/users/me/calendarList", {
      minAccessRole: "reader",
      showHidden: "true",
      maxResults: "250",
    });
    return (items ?? []).map((c) => ({
      externalId: c.id,
      name: c.summaryOverride ?? c.summary,
      color: c.backgroundColor ?? null,
      readOnly: c.accessRole !== "owner" && c.accessRole !== "writer",
      kind: c.id.endsWith("@import.calendar.google.com")
        ? "subscribed"
        : c.id.endsWith("@group.v.calendar.google.com")
          ? "reference"
          : c.accessRole === "owner"
            ? "own"
            : "shared",
      hidden: c.hidden === true,
      meetings: c.conferenceProperties?.allowedConferenceSolutionTypes?.includes("hangoutsMeet"),
    }));
  }

  async busy(calendarIds: string[], range: Interval): Promise<Interval[]> {
    const groups: string[][] = [];
    for (let i = 0; i < calendarIds.length; i += FREE_BUSY_CALENDARS)
      groups.push(calendarIds.slice(i, i + FREE_BUSY_CALENDARS));
    const answers = await Promise.all(
      groups.map((ids) =>
        this.api<{ calendars: Record<string, { busy: { start: string; end: string }[] }> }>(
          `${GCAL}/freeBusy`,
          {
            method: "POST",
            body: JSON.stringify({
              timeMin: new Date(range.start).toISOString(),
              timeMax: new Date(range.end).toISOString(),
              items: ids.map((id) => ({ id })),
            }),
          },
        ),
      ),
    );
    return answers
      .flatMap((r) => Object.values(r?.calendars ?? {}))
      .flatMap((c) =>
        (c.busy ?? []).map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })),
      );
  }

  async events(calendarId: string, range: Interval, zone: string): Promise<RemoteEvent[]> {
    type Moment = { date?: string; dateTime?: string };
    const items = await this.pages<{
      iCalUID: string;
      summary?: string;
      start: Moment;
      end: Moment;
      transparency?: string;
      attendees?: { self?: boolean; responseStatus?: string }[];
    }>(`/calendars/${encodeURIComponent(calendarId)}/events`, {
      singleEvents: "true",
      timeMin: new Date(range.start).toISOString(),
      timeMax: new Date(range.end).toISOString(),
      maxResults: "2500",
      // Only the person's own answer comes back, not the guests.
      maxAttendees: "1",
      fields:
        "nextPageToken,items(iCalUID,summary,start,end,transparency,attendees(self,responseStatus))",
    });
    if (!items) throw gone();
    const at = (m: Moment) =>
      m.dateTime ? Date.parse(m.dateTime) : DateTime.fromISO(m.date ?? "", { zone }).toMillis();
    return items.map((e) => ({
      uid: e.iCalUID,
      title: e.summary ?? "",
      start: at(e.start),
      end: at(e.end),
      allDay: !e.start.dateTime,
      busy:
        e.transparency !== "transparent" &&
        !e.attendees?.some((a) => a.self && a.responseStatus === "declined"),
    }));
  }

  async upsertEvent(calendarId: string, e: CalendarEvent, key: string, externalId?: string) {
    const base = `${GCAL}/calendars/${encodeURIComponent(calendarId)}/events`;
    const fields = {
      summary: e.title,
      description: e.description,
      location: e.location,
      start: { dateTime: e.start.toISOString() },
      end: { dateTime: e.end.toISOString() },
    };
    type Event = { id: string; status?: string };
    const patch = (id: string) =>
      this.api<Event | undefined>(`${base}/${encodeURIComponent(id)}?sendUpdates=none`, {
        method: "PATCH",
        body: JSON.stringify(fields),
      });
    if (externalId) {
      const current = await patch(externalId);
      if (current && current.status !== "cancelled") return current.id;
    }
    // If the first POST succeeded but its response was lost, retry the same ID.
    const id = createHash("sha256").update(key).digest("hex");
    let result: Event | undefined;
    try {
      result = await this.api<Event>(`${base}?sendUpdates=none`, {
        method: "POST",
        body: JSON.stringify({ id, ...fields }),
      });
    } catch (err) {
      if (!(err instanceof CalendarProviderError) || err.status !== 409) throw err;
      result = await patch(id);
    }
    if (!result?.id || result.status === "cancelled")
      throw new Error("Google Calendar did not return the event");
    return result.id;
  }

  async deleteEvent(calendarId: string, externalId: string): Promise<void> {
    await this.api(
      `${GCAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(externalId)}?sendUpdates=none`,
      {
        method: "DELETE",
      },
    );
  }

  async createConference(
    calendarId: string,
    e: CalendarEvent,
    key: string,
    externalId?: string,
    reschedule = false,
  ) {
    const id = createHash("sha256").update(key).digest("hex");
    const base = `${GCAL}/calendars/${encodeURIComponent(calendarId)}/events`;
    type Conference = {
      id: string;
      status?: string;
      hangoutLink?: string;
      conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] };
    };
    let result: Conference | undefined;
    const url = `${base}?sendUpdates=none&conferenceDataVersion=1`;
    const times = {
      start: { dateTime: e.start.toISOString() },
      end: { dateTime: e.end.toISOString() },
    };
    if (externalId) {
      const current = `${base}/${encodeURIComponent(externalId)}`;
      // A replacement created after a missing event only needs polling on retry.
      if (reschedule && externalId !== id) {
        result = await this.api<Conference | undefined>(
          `${current}?sendUpdates=none&conferenceDataVersion=1`,
          { method: "PATCH", body: JSON.stringify({ summary: e.title, ...times }) },
        );
        if (result?.status === "cancelled") result = undefined;
      } else {
        result = await this.api<Conference>(current);
        if (!result) throw new Error("Google Calendar did not return the conference event");
      }
    }
    if (!result) {
      try {
        result = await this.api<Conference>(url, {
          method: "POST",
          body: JSON.stringify({
            id,
            summary: e.title,
            description: e.description,
            ...times,
            conferenceData: {
              createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } },
            },
          }),
        });
      } catch (err) {
        if (!(err instanceof CalendarProviderError) || err.status !== 409) throw err;
        result = await this.api<Conference>(`${base}/${id}`);
      }
    }
    if (!result?.id) throw new Error("Google Calendar did not return the conference event");
    return {
      externalId: result.id,
      joinUrl:
        result.hangoutLink ??
        result.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ??
        null,
    };
  }
}

// ── Microsoft 365 / Outlook ─────────────────────────────────────────────────

const MS_SCOPES = ["offline_access", "openid", "email", "User.Read", "Calendars.ReadWrite"];
const GRAPH = "https://graph.microsoft.com/v1.0";

export const microsoft = {
  /** `account` signs in to a known account again, without the choice. */
  authorizeUrl(
    app: OAuthApp & { tenant: string },
    redirectUri: string,
    state: string,
    account?: string,
  ): string {
    const u = new URL(`https://login.microsoftonline.com/${app.tenant}/oauth2/v2.0/authorize`);
    u.search = new URLSearchParams({
      client_id: app.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: MS_SCOPES.join(" "),
      // Without it a person with one open session could never add a second account.
      ...(account ? { login_hint: account } : { prompt: "select_account" }),
      state,
    }).toString();
    return u.href;
  },
  async exchange(
    app: OAuthApp & { tenant: string },
    redirectUri: string,
    code: string,
  ): Promise<{ creds: OAuthCredentials; account: string }> {
    const t = await postForm(`https://login.microsoftonline.com/${app.tenant}/oauth2/v2.0/token`, {
      code,
      client_id: app.clientId,
      client_secret: app.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      scope: MS_SCOPES.join(" "),
    });
    const me = (await (
      await fetch(`${GRAPH}/me`, {
        headers: { authorization: `Bearer ${t.access_token}` },
        signal: AbortSignal.timeout(10_000),
      })
    ).json()) as {
      mail?: string;
      userPrincipalName?: string;
    };
    return { creds: credsFrom(t), account: me.mail ?? me.userPrincipalName ?? "Microsoft account" };
  },
};

export class MicrosoftCalendarClient extends OAuthCalendarClient {
  constructor(
    private readonly app: OAuthApp & { tenant: string },
    creds: OAuthCredentials,
    persist: Persist,
  ) {
    super(creds, persist);
  }

  protected refresh(refreshToken: string) {
    return postForm(`https://login.microsoftonline.com/${this.app.tenant}/oauth2/v2.0/token`, {
      client_id: this.app.clientId,
      client_secret: this.app.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
      scope: MS_SCOPES.join(" "),
    });
  }

  /** Every page of a list, or undefined when what it belongs to is gone. */
  private async pages<T>(first: string, init?: RequestInit): Promise<T[] | undefined> {
    const out: T[] = [];
    for (let url: string | undefined = first; url; ) {
      const r: { value?: T[]; "@odata.nextLink"?: string } | undefined = await this.api(url, init);
      if (!r) return undefined;
      for (const item of r.value ?? []) out.push(item);
      url = r["@odata.nextLink"];
    }
    return out;
  }

  async listCalendars(): Promise<RemoteCalendar[]> {
    const items =
      (await this.pages<{
        id: string;
        name: string;
        hexColor?: string;
        canEdit: boolean;
        isDefaultCalendar?: boolean;
        owner?: { address?: string };
        allowedOnlineMeetingProviders?: string[];
      }>(`${GRAPH}/me/calendars`)) ?? [];
    const me = items.find((c) => c.isDefaultCalendar)?.owner?.address?.toLowerCase();
    return items.map((c) => {
      const owner = c.owner?.address?.toLowerCase();
      return {
        externalId: c.id,
        name: c.name,
        color: c.hexColor || null,
        readOnly: !c.canEdit,
        kind: me && owner && owner !== me ? "shared" : "own",
        // Personal accounts have other providers here: they cannot create Teams meetings.
        meetings: c.allowedOnlineMeetingProviders?.includes("teamsForBusiness"),
      };
    });
  }

  async busy(calendarIds: string[], range: Interval): Promise<Interval[]> {
    const start = new Date(range.start).toISOString();
    const end = new Date(range.end).toISOString();
    const lists = await Promise.all(
      calendarIds.map((id) =>
        this.pages<{
          start: { dateTime: string };
          end: { dateTime: string };
          showAs: string;
          isCancelled: boolean;
        }>(
          `${GRAPH}/me/calendars/${encodeURIComponent(id)}/calendarView?startDateTime=${start}&endDateTime=${end}&$select=start,end,showAs,isCancelled&$top=500`,
          { headers: { Prefer: 'outlook.timezone="UTC"' } },
        ),
      ),
    );
    return lists
      .flatMap((events) => events ?? [])
      .filter((e) => !e.isCancelled && e.showAs !== "free")
      .map((e) => ({
        start: Date.parse(`${e.start.dateTime}Z`),
        end: Date.parse(`${e.end.dateTime}Z`),
      }));
  }

  async events(calendarId: string, range: Interval, zone: string): Promise<RemoteEvent[]> {
    const query = new URLSearchParams({
      startDateTime: new Date(range.start).toISOString(),
      endDateTime: new Date(range.end).toISOString(),
      $select: "iCalUId,subject,start,end,isAllDay,showAs,isCancelled,responseStatus",
      $top: "1000",
    });
    const items = await this.pages<{
      iCalUId: string;
      subject?: string;
      start: { dateTime: string };
      end: { dateTime: string };
      isAllDay: boolean;
      showAs: string;
      isCancelled: boolean;
      responseStatus?: { response?: string };
    }>(`${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/calendarView?${query}`, {
      headers: { Prefer: 'outlook.timezone="UTC"' },
    });
    if (!items) throw gone();
    return items
      .filter((e) => !e.isCancelled)
      .map((e) => {
        // A whole day is a date, not a moment: it starts at midnight where the person is.
        const at = (m: { dateTime: string }) =>
          DateTime.fromISO(m.dateTime, { zone: e.isAllDay ? zone : "utc" }).toMillis();
        return {
          uid: e.iCalUId,
          title: e.subject ?? "",
          start: at(e.start),
          end: at(e.end),
          allDay: e.isAllDay,
          busy: e.showAs !== "free" && e.responseStatus?.response !== "declined",
        };
      });
  }

  private schedule(e: CalendarEvent) {
    return {
      subject: e.title,
      start: { dateTime: e.start.toISOString().replace("Z", ""), timeZone: "UTC" },
      end: { dateTime: e.end.toISOString().replace("Z", ""), timeZone: "UTC" },
    };
  }

  async upsertEvent(calendarId: string, e: CalendarEvent, key: string, externalId?: string) {
    const fields = {
      ...this.schedule(e),
      body: { contentType: "text", content: e.description },
      location: { displayName: e.location },
    };
    if (externalId) {
      const current = await this.api<{ id: string; isCancelled?: boolean } | undefined>(
        `${GRAPH}/me/events/${encodeURIComponent(externalId)}`,
        { method: "PATCH", body: JSON.stringify(fields) },
      );
      if (current && !current.isCancelled) return current.id;
    }
    const result = await this.api<{ id: string }>(
      `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events`,
      { method: "POST", body: JSON.stringify({ ...fields, transactionId: key }) },
    );
    if (!result?.id) throw new Error("Microsoft Calendar did not return the event");
    return result.id;
  }

  async deleteEvent(_calendarId: string, externalId: string): Promise<void> {
    await this.api(`${GRAPH}/me/events/${encodeURIComponent(externalId)}`, { method: "DELETE" });
  }

  async createConference(
    calendarId: string,
    e: CalendarEvent,
    key: string,
    externalId?: string,
    reschedule = false,
  ) {
    type Conference = { id: string; isCancelled?: boolean; onlineMeeting?: { joinUrl?: string } };
    let result: Conference | undefined;
    if (externalId) {
      // Editing the body would remove the Teams join information.
      result = await this.api<Conference | undefined>(
        `${GRAPH}/me/events/${encodeURIComponent(externalId)}`,
        reschedule ? { method: "PATCH", body: JSON.stringify(this.schedule(e)) } : {},
      );
      if (result?.isCancelled) result = undefined;
      if (!result && !reschedule)
        throw new Error("Microsoft Calendar did not return the conference event");
    }
    if (!result) {
      result = await this.api<Conference>(
        `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events`,
        {
          method: "POST",
          body: JSON.stringify({
            ...this.schedule(e),
            body: { contentType: "text", content: e.description },
            transactionId: key,
            isOnlineMeeting: true,
            onlineMeetingProvider: "teamsForBusiness",
          }),
        },
      );
    }
    if (!result?.id) throw new Error("Microsoft Calendar did not return the conference event");
    return { externalId: result.id, joinUrl: result.onlineMeeting?.joinUrl ?? null };
  }
}
