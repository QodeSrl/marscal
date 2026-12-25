import type { Booking } from "@marscal/contracts";
import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import {
  awayDays,
  awayPeriod,
  byDay,
  clock,
  day,
  duration,
  guests,
  hoursProblem,
  joinLink,
  timeRange,
  webLink,
  weeklyHours,
} from "./format";
import { serverAddress } from "./server";
import { signInAnswer } from "./sign-in-answer";

const rome = { timezone: "Europe/Rome", timeFormat: 24 } as const;
const newYork = { timezone: "America/New_York", timeFormat: 12 } as const;
const now = DateTime.fromISO("2026-12-25T22:30:00Z");
const booking = (over: Partial<Booking> = {}) =>
  ({
    uid: "u",
    status: "accepted",
    startAt: "2026-12-25T23:30:00Z",
    endAt: "2026-12-26T00:00:00Z",
    location: { kind: "video", value: "https://meet.example/x" },
    attendees: [{ name: "Ada", cancelled: false }],
    ...over,
  }) as Booking;

describe("times", () => {
  it("follow the time zone and clock of the person", () => {
    expect(timeRange(booking(), rome)).toBe("00:30 to 01:00");
    expect(timeRange(booking(), newYork)).toBe("6:30 PM to 7:00 PM");
    expect(day("2026-12-25T23:30:00Z", rome, now)).toBe("Tomorrow");
    expect(day("2026-12-25T23:30:00Z", newYork, now)).toBe("Today");
    expect(day("2027-01-04T09:00:00Z", rome, now)).toBe("Monday 4 January 2027");
    expect([clock(0, 24), clock(1440, 24), clock(810, 12)]).toEqual(["00:00", "00:00", "1:30 PM"]);
    expect([duration(30), duration(60), duration(90)]).toEqual(["30 min", "1 h", "1 h 30 min"]);
  });

  it("group bookings by day", () => {
    const later = booking({ uid: "v", startAt: "2026-12-27T09:00:00Z" });
    const sections = byDay([booking(), booking({ uid: "w" }), later], rome, now);
    expect(sections.map((s) => [s.title, s.data.length])).toEqual([
      ["Tomorrow", 2],
      ["Sunday 27 December", 1],
    ]);
  });

  it("count whole days away where the person lives, also when the clocks change", () => {
    const period = awayPeriod(new Date(2026, 2, 28), new Date(2026, 2, 29), "Europe/Rome");
    expect(period).toEqual({ start: "2026-03-27T23:00:00.000Z", end: "2026-03-29T22:00:00.000Z" });
    expect(awayDays(period, rome)).toBe("Sat 28 Mar to Sun 29 Mar 2026");
    const one = awayPeriod(new Date(2026, 11, 31), new Date(2026, 11, 31), "Europe/Rome");
    expect(awayDays(one, rome)).toBe("Thu 31 Dec 2026");
  });
});

describe("bookings", () => {
  it("offer to join only a confirmed meeting with a web address", () => {
    const at = now.toMillis();
    expect(joinLink(booking(), at)).toBe("https://meet.example/x");
    expect(joinLink(booking({ status: "pending" }), at)).toBeNull();
    expect(joinLink(booking({ endAt: "2026-12-25T22:00:00Z" }), at)).toBeNull();
    expect(
      joinLink(booking({ location: { kind: "in_person", value: "https://x.test" } }), at),
    ).toBeNull();
    for (const bad of ["javascript:alert(1)", "tel:1", "https://a b", ""])
      expect(webLink(bad)).toBeNull();
  });

  it("name one or two guests and count the others", () => {
    const people = (...names: string[]) =>
      booking({ attendees: names.map((name) => ({ name, cancelled: name === "Gone" })) as never });
    expect(guests(people("Ada", "Ben", "Gone"))).toBe("Ada and Ben");
    expect(guests(people("Ada", "Ben", "Cleo"))).toBe("Ada and 2 others");
    expect(guests(people("Gone"))).toBe("No guests");
  });
});

describe("weekly hours", () => {
  it("read as one line for each run of equal days", () => {
    const day = (weekday: number, startMinute = 540, endMinute = 1020) => ({
      weekday,
      startMinute,
      endMinute,
    });
    expect(
      weeklyHours(
        [1, 2, 3, 4, 5].map((d) => day(d)),
        24,
      ),
    ).toBe("Mon to Fri, 09:00 to 17:00");
    expect(weeklyHours([day(3), day(1, 840, 1080), day(1, 540, 720), day(5)], 24)).toBe(
      "Mon, 09:00 to 12:00 and 14:00 to 18:00\nWed, 09:00 to 17:00\nFri, 09:00 to 17:00",
    );
    expect(weeklyHours([], 12)).toBe("No hours");
  });

  it("cannot end before they start or overlap", () => {
    const rule = (weekday: number, startMinute: number, endMinute: number) => ({
      weekday,
      startMinute,
      endMinute,
    });
    expect(hoursProblem([rule(1, 540, 720), rule(1, 720, 1440), rule(2, 540, 720)])).toBeNull();
    expect(hoursProblem([rule(1, 540, 540)])).toMatch("after its start");
    expect(hoursProblem([rule(1, 540, 720), rule(1, 700, 800)])).toMatch("overlap");
  });
});

describe("the address of a server", () => {
  it("is an HTTPS origin, whatever else somebody pastes", () => {
    expect(serverAddress(" cal.Example.org ")).toBe("https://cal.example.org");
    expect(serverAddress("https://cal.example.org/app/bookings?x=1")).toBe(
      "https://cal.example.org",
    );
    expect(serverAddress("cal.example.org:8443")).toBe("https://cal.example.org:8443");
    expect(serverAddress("http://localhost:3000")).toBe("http://localhost:3000");
    for (const bad of [
      "",
      "marscal",
      "http://cal.example.org",
      "https://user@evil.test",
      "https://cal.example.org@evil.test",
      "ftp://cal.example.org",
      "http://localhost.evil.test",
    ])
      expect(serverAddress(bad), bad).toBeNull();
  });
});

describe("the answer of a sign in", () => {
  const code = "c".repeat(43);
  it("counts only for the sign in that this phone started", () => {
    const url = `io.marscal.app://signed-in?code=${code}&state=mine`;
    expect(signInAnswer(url, "mine")).toBe(code);
    expect(signInAnswer(url, "other")).toBeNull();
    expect(signInAnswer("io.marscal.app://signed-in?state=mine", "mine")).toBeNull();
    expect(signInAnswer(`https://evil.test/?code=${code}&state=mine`, "mine")).toBeNull();
    expect(signInAnswer(`io.marscal.app://other?code=${code}&state=mine`, "mine")).toBeNull();
  });
});
