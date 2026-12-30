import type {
  AuthConfig,
  Booking,
  BookingScope,
  EventType,
  Me,
  OutOfOffice,
  OutOfOfficeInput,
  ProposeTimes,
  PushAddress,
  PushStatus,
  Schedule,
  ScheduleInput,
  SlotsResponse,
} from "@marscal/contracts";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;

export async function request<T>(
  server: string,
  method: string,
  path: string,
  options: { token?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(server + path, {
      method,
      headers,
      credentials: "omit",
      signal: abort.signal,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "offline", "Marscal cannot be reached. Check your connection.");
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => undefined);
  if (!res.ok)
    throw new ApiError(res.status, data?.error ?? "error", data?.message ?? `HTTP ${res.status}`);
  if (data === undefined) throw new ApiError(res.status, "not_marscal", "Unexpected answer");
  return data as T;
}

export type HostAction = "confirm" | "reject" | "cancel" | "request-reschedule";

/** The part of the API that a phone may use; see `apps/api/src/auth/devices.ts`. */
export function createApi(server: string, token: string, onSignedOut: () => void) {
  const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    try {
      return await request<T>(server, method, path, { token, body });
    } catch (err) {
      // Signed out in the browser, disabled, or not used for a month.
      if (err instanceof ApiError && err.status === 401) onSignedOut();
      throw err;
    }
  };
  const enc = encodeURIComponent;
  return {
    me: () => call<Me>("GET", "/api/me"),
    bookings: (scope: BookingScope) =>
      call<Booking[]>("GET", `/api/bookings?scope=${scope}&limit=100`),
    booking: (uid: string) => call<Booking>("GET", `/api/bookings/${enc(uid)}`),
    bookingAction: (uid: string, action: HostAction, reason?: string) =>
      call<void>("POST", `/api/bookings/${enc(uid)}/${action}`, reason ? { reason } : {}),
    proposalSlots: (uid: string, range: { start: string; end: string }) =>
      call<SlotsResponse>(
        "GET",
        `/api/bookings/${enc(uid)}/proposal/slots?start=${enc(range.start)}&end=${enc(range.end)}`,
      ),
    proposeTimes: (uid: string, b: ProposeTimes) =>
      call<void>("POST", `/api/bookings/${enc(uid)}/proposal`, b),
    withdrawTimes: (uid: string) => call<void>("DELETE", `/api/bookings/${enc(uid)}/proposal`),
    eventTypes: () => call<EventType[]>("GET", "/api/event-types"),
    schedules: () => call<Schedule[]>("GET", "/api/schedules"),
    updateSchedule: (id: string, b: ScheduleInput) =>
      call<Schedule>("PUT", `/api/schedules/${enc(id)}`, b),
    timeAway: () => call<OutOfOffice[]>("GET", "/api/out-of-office"),
    addTimeAway: (b: OutOfOfficeInput) => call<OutOfOffice>("POST", "/api/out-of-office", b),
    deleteTimeAway: (id: string) => call<void>("DELETE", `/api/out-of-office/${enc(id)}`),
    setPush: (push: PushAddress["push"]) =>
      call<PushStatus>("PUT", "/api/me/device/push", { push } satisfies PushAddress),
    config: () => call<AuthConfig>("GET", "/api/auth/config"),
    requestDeletion: () => call<void>("POST", "/api/me/deletion", {}),
    withdrawDeletion: () => call<void>("DELETE", "/api/me/deletion"),
    logout: () => call<unknown>("POST", "/api/auth/logout", {}),
  };
}
export type Api = ReturnType<typeof createApi>;
