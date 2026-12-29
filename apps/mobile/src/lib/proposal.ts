import type { Booking, Me, SlotsResponse } from "@marscal/contracts";
import { DateTime } from "luxon";

/** The same as MAX_PROPOSED_TIMES in packages/contracts/src/bookings.ts. */
export const MAX_TIMES = 3;

type Zone = Pick<Me, "timezone">;
type Slot = SlotsResponse["slots"][number];
const at = (iso: string, me: Zone) => DateTime.fromISO(iso, { zone: me.timezone });
const utc = (d: DateTime) => d.toUTC().toISO({ suppressMilliseconds: true }) ?? "";

/** The guest who booked, among those still coming. */
export const booker = (b: Booking) => b.attendees.find((a) => !a.cancelled && !a.addedBy);

/** New times can be offered for a single meeting with one guest, not for groups or series. */
export function canPropose(b: Booking, now = Date.now()): boolean {
  return (
    (b.status === "pending" || b.status === "accepted") &&
    Date.parse(b.startAt) > now &&
    !!b.eventTypeId &&
    b.seatsTotal === null &&
    !b.recurrenceId &&
    !!booker(b)
  );
}

/** A month as "2027-01", which also sorts. */
export const monthOf = (iso: string, me: Zone) => at(iso, me).toFormat("yyyy-MM");

export const moveMonth = (month: string, by: number) =>
  DateTime.fromISO(month, { zone: "utc" }).plus({ months: by }).toFormat("yyyy-MM");

/** From now or the first moment of the month to its last, where the person lives. */
export function monthRange(month: string, me: Zone, now: DateTime = DateTime.now()) {
  const first = DateTime.fromISO(month, { zone: me.timezone });
  return { start: utc(DateTime.max(first, now)), end: utc(first.plus({ months: 1 })) };
}

/** Open times under the day on which they start: "2027-01-04". */
export function byDate(slots: Slot[], me: Zone): Map<string, string[]> {
  const days = new Map<string, string[]>();
  for (const { start } of slots) {
    const date = at(start, me).toISODate() ?? "";
    days.set(date, [...(days.get(date) ?? []), start]);
  }
  return days;
}

/** Adds a time or takes it back. A time too many changes nothing. */
export function toggleTime(chosen: string[], start: string): string[] {
  if (chosen.includes(start)) return chosen.filter((s) => s !== start);
  if (chosen.length >= MAX_TIMES) return chosen;
  return [...chosen, start].sort((a, b) => Date.parse(a) - Date.parse(b));
}

/** Without the times of this month that somebody booked meanwhile. */
export function stillOpen(chosen: string[], month: string, slots: Slot[], me: Zone): string[] {
  const open = new Set(slots.map((s) => s.start));
  return chosen.filter((s) => monthOf(s, me) !== month || open.has(s));
}
