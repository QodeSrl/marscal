import { type Booking, MAX_PROPOSED_TIMES } from "@marscal/contracts";
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
  byDate,
  canPropose,
  MAX_TIMES,
  monthOf,
  monthRange,
  moveMonth,
  stillOpen,
  toggleTime,
} from "./proposal";

const rome = { timezone: "Europe/Rome" };
const now = Date.parse("2027-01-01T09:00:00Z");
const booking = (over: Partial<Booking> = {}) =>
  ({
    status: "accepted",
    startAt: "2027-01-04T09:00:00Z",
    eventTypeId: "e",
    seatsTotal: null,
    recurrenceId: null,
    attendees: [{ name: "Gail", cancelled: false, addedBy: null }],
    ...over,
  }) as Booking;

describe("new times", () => {
  it("are for a single meeting with one guest that has not started", () => {
    expect(canPropose(booking(), now)).toBe(true);
    expect(canPropose(booking({ status: "pending" }), now)).toBe(true);
    const never: Partial<Booking>[] = [
      { status: "cancelled" },
      { startAt: "2027-01-01T08:59:00Z" },
      { eventTypeId: null },
      { seatsTotal: 5 },
      { recurrenceId: "r" },
      { attendees: [{ cancelled: false, addedBy: "host" }] as never },
    ];
    for (const over of never)
      expect(canPropose(booking(over), now), JSON.stringify(over)).toBe(false);
  });

  it("are read by month where the host lives, from now on", () => {
    // Rome is an hour ahead, so its January starts in December elsewhere.
    expect(monthOf("2026-12-31T23:30:00Z", rome)).toBe("2027-01");
    expect([moveMonth("2027-01", -1), moveMonth("2027-12", 1)]).toEqual(["2026-12", "2028-01"]);
    const late = DateTime.fromISO("2027-01-10T08:00:00Z");
    expect(monthRange("2027-01", rome, late)).toEqual({
      start: "2027-01-10T08:00:00Z",
      end: "2027-01-31T23:00:00Z",
    });
    expect(monthRange("2027-03", rome, late)).toEqual({
      start: "2027-02-28T23:00:00Z",
      end: "2027-03-31T22:00:00Z",
    });
    const days = byDate(
      ["2027-01-04T22:30:00Z", "2027-01-04T23:30:00Z"].map((start) => ({ start })),
      rome,
    );
    expect([...days.keys()]).toEqual(["2027-01-04", "2027-01-05"]);
  });

  it("are at most three, in order, and only while they are open", () => {
    expect(MAX_TIMES).toBe(MAX_PROPOSED_TIMES);
    const [a, b, c, d] = ["04T10", "05T10", "06T10", "07T10"].map(
      (t) => `2027-01-${t}:00:00.000Z`,
    ) as [string, string, string, string];
    expect(toggleTime([b], a)).toEqual([a, b]);
    expect(toggleTime([a, b], a)).toEqual([b]);
    expect(toggleTime([a, b, c], d)).toEqual([a, b, c]);
    const february = "2027-02-01T10:00:00.000Z";
    expect(stillOpen([a, b, february], "2027-01", [{ start: b }], rome)).toEqual([b, february]);
  });
});
