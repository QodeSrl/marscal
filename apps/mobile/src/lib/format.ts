import type { Booking, Me, OutOfOffice, Schedule } from "@marscal/contracts";
import { DateTime } from "luxon";

type Clock = Pick<Me, "timezone" | "timeFormat">;
const CLOCK = { 12: "h:mm a", 24: "HH:mm" } as const;

const at = (iso: string, zone: string) => DateTime.fromISO(iso, { zone }).setLocale("en");

export const time = (iso: string, me: Clock) => at(iso, me.timezone).toFormat(CLOCK[me.timeFormat]);

export const timeRange = (b: Pick<Booking, "startAt" | "endAt">, me: Clock) =>
  `${time(b.startAt, me)} to ${time(b.endAt, me)}`;

/** Minutes after midnight as a clock; 1440 is the midnight that ends the day. */
export function clock(minute: number, format: Me["timeFormat"]): string {
  const hour = Math.floor(minute / 60) % 24;
  return DateTime.fromObject({ hour, minute: minute % 60 }, { zone: "utc", locale: "en" }).toFormat(
    CLOCK[format],
  );
}

export function day(iso: string, me: Clock, now: DateTime = DateTime.now()): string {
  const date = at(iso, me.timezone);
  const days = date.startOf("day").diff(now.setZone(me.timezone).startOf("day"), "days").days;
  if (Math.round(days) === 0) return "Today";
  if (Math.round(days) === 1) return "Tomorrow";
  const sameYear = date.year === now.setZone(me.timezone).year;
  return date.toFormat(sameYear ? "cccc d LLLL" : "cccc d LLLL yyyy");
}

/** Bookings under the day on which they start, in the order they came. */
export function byDay(bookings: Booking[], me: Clock, now: DateTime = DateTime.now()) {
  const sections: { title: string; data: Booking[] }[] = [];
  for (const booking of bookings) {
    const title = day(booking.startAt, me, now);
    const last = sections.at(-1);
    if (last?.title === title) last.data.push(booking);
    else sections.push({ title, data: [booking] });
  }
  return sections;
}

/** "4 January 2027". */
export const date = (iso: string, me: Clock) => at(iso, me.timezone).toFormat("d LLLL yyyy");

/** "Mon 4 Jan, 11:00", for a list of times on different days. */
export const moment = (iso: string, me: Clock) =>
  at(iso, me.timezone).toFormat(`ccc d LLL, ${CLOCK[me.timeFormat]}`);

/** The same moment for a guest who lives elsewhere, or null. */
export const theirTime = (iso: string, guest: { name: string; timezone: string }, me: Clock) =>
  guest.timezone === me.timezone
    ? null
    : `${at(iso, guest.timezone).toFormat(`ccc ${CLOCK[me.timeFormat]}`)} for ${guest.name}`;

export function duration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : "", rest || !hours ? `${rest} min` : ""].filter(Boolean).join(" ");
}

export function guests(b: Booking): string {
  const names = b.attendees.filter((a) => !a.cancelled).map((a) => a.name);
  if (names.length > 2) return `${names[0]} and ${names.length - 1} others`;
  return names.join(" and ") || "No guests";
}

/** The API marks the old half of a move by the guest with this reason. */
const RESCHEDULED = "Rescheduled";
export const isRescheduled = (b: Booking) =>
  b.status === "cancelled" && b.cancellationReason === RESCHEDULED;

/** The words of the web app, with who closed the booking. */
export function status(b: Booking): [label: string, tone: "warning" | "success" | "muted"] {
  if (isRescheduled(b)) return ["Rescheduled", "muted"];
  switch (b.status) {
    case "pending":
      return ["Needs confirmation", "warning"];
    case "accepted":
      return ["Confirmed", "success"];
    case "rejected":
      return ["Rejected", "muted"];
    case "cancelled":
      if (b.cancelledBy === "host") return ["Cancelled by host", "muted"];
      if (b.cancelledBy === "attendee") return ["Cancelled by guest", "muted"];
      return ["Cancelled", "muted"];
  }
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0]?.toUpperCase())
    .join("");

export const TINTS = ["azure", "magenta", "cyan", "steel"] as const;
/** The same colour as on the web, where `avatarTint` picks it. */
export function tint(name: string): (typeof TINTS)[number] {
  let hash = 0;
  for (const ch of name.trim().toLowerCase()) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return TINTS[hash % TINTS.length] ?? "steel";
}

const LOCATIONS: Record<string, string> = {
  google_meet: "Google Meet",
  microsoft_teams: "Microsoft Teams",
  video: "Video call",
  link: "Online",
  in_person: "In person",
  phone: "Phone call",
};
export const place = (b: Booking) => LOCATIONS[b.location.kind] ?? "Meeting";

export const joinLabel = (b: Booking) =>
  b.location.kind === "google_meet" || b.location.kind === "microsoft_teams"
    ? `Join ${place(b)}`
    : "Join the meeting";

/** Never another scheme: a guest can write part of a booking. */
export const webLink = (value: string) => (/^https?:\/\/\S+$/i.test(value) ? value : null);

export function joinLink(b: Booking, now = Date.now()): string | null {
  if (b.status !== "accepted" || Date.parse(b.endAt) < now) return null;
  return ["google_meet", "microsoft_teams", "video", "link"].includes(b.location.kind)
    ? webLink(b.location.value)
    : null;
}

export function answer(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value ?? "");
}

/** Whole days away: the last one is the day before an end at midnight. */
export function awayDays(entry: Pick<OutOfOffice, "start" | "end">, me: Clock): string {
  const start = at(entry.start, me.timezone);
  const end = at(entry.end, me.timezone).minus({ milliseconds: 1 });
  if (start.hasSame(end, "day")) return start.toFormat("ccc d LLL yyyy");
  return `${start.toFormat(start.year === end.year ? "ccc d LLL" : "ccc d LLL yyyy")} to ${end.toFormat("ccc d LLL yyyy")}`;
}

/** From the first moment of one day to the last of another, where the person lives. */
export function awayPeriod(first: Date, last: Date, zone: string) {
  const midnight = (d: Date) =>
    DateTime.fromObject(
      { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() },
      { zone },
    );
  const iso = (d: DateTime) => d.toUTC().toISO() ?? "";
  return { start: iso(midnight(first)), end: iso(midnight(last).plus({ days: 1 })) };
}

export type Rule = Schedule["rules"][number];

/** Why these hours cannot be saved, or null. */
export function hoursProblem(rules: Rule[]): string | null {
  for (const rule of rules)
    if (rule.endMinute <= rule.startMinute) return "Each end must be after its start.";
  for (const a of rules)
    for (const b of rules)
      if (
        a !== b &&
        a.weekday === b.weekday &&
        a.startMinute < b.endMinute &&
        b.startMinute < a.endMinute
      )
        return "Hours on the same day cannot overlap.";
  return null;
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** One line for each run of days with the same hours: "Mon to Fri, 09:00 to 17:00". */
export function weeklyHours(rules: Rule[], format: Me["timeFormat"]): string {
  const runs: { first: number; last: number; hours: string }[] = [];
  DAYS.forEach((_, i) => {
    const hours = rules
      .filter((r) => r.weekday === i + 1)
      .sort((a, b) => a.startMinute - b.startMinute)
      .map((r) => `${clock(r.startMinute, format)} to ${clock(r.endMinute, format)}`)
      .join(" and ");
    const run = runs.at(-1);
    if (!hours) return;
    if (run?.hours === hours && run.last === i - 1) run.last = i;
    else runs.push({ first: i, last: i, hours });
  });
  return (
    runs
      .map(({ first, last, hours }) => {
        const days = first === last ? DAYS[first] : `${DAYS[first]} to ${DAYS[last]}`;
        return `${days}, ${hours}`;
      })
      .join("\n") || "No hours"
  );
}
