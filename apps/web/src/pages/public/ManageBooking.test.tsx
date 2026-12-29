import type { PublicBooking } from "@marscal/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";

let booking: PublicBooking;
vi.mock("../../session", () => ({ useSession: () => ({ config: {} }) }));
vi.mock("../../components/ui", async (load) => ({
  ...(await load<typeof import("../../components/ui")>()),
  useLoad: () => ({ data: booking }),
  useToast: () => vi.fn(),
}));
afterEach(() => vi.unstubAllGlobals());

async function page(rescheduled: boolean, done: boolean) {
  const path = `/booking/demo?token=test${done ? "&done=1" : ""}`;
  vi.stubGlobal("window", { location: new URL(path, "https://calendar.example.com") });
  const { ManageBookingPage } = await import("./ManageBooking");
  booking = {
    uid: "demo",
    title: "Intro",
    startAt: "2099-01-05T10:00:00Z",
    endAt: "2099-01-05T10:30:00Z",
    status: "accepted",
    rescheduled,
    location: { kind: "google_meet", value: "https://meet.google.com/abc-defg-hij" },
    hosts: [{ name: "Host", image: null }],
    attendee: {
      name: "Guest",
      email: "guest@example.com",
      timezone: "UTC",
      cancelled: false,
      added: false,
    },
    addedByName: null,
    addedAttendees: [],
    canAddAttendees: false,
    otherAttendees: [],
    eventTypeId: null,
    bookingPath: "/host/intro",
    ownerPath: "/host",
    proposal: null,
    canChange: true,
    seatsTotal: null,
    series: [],
    organizationName: "",
    organizationLogo: null,
  };
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <ManageBookingPage uid="demo" />
    </MemoryRouter>,
  );
}

it.each([true, false])(
  "points returning guests to the same invite after a move (done=%s)",
  async (done) => {
    const original = await page(false, done);
    expect(original).toContain("calendar.google.com/calendar/render");
    expect(original).toContain("outlook.live.com");
    const updated = await page(true, done);
    expect(updated).toContain("updated invitation");
    expect(updated).not.toContain("calendar.google.com/calendar/render");
    expect(updated).not.toContain("outlook.live.com");
    expect(updated).toContain("https://meet.google.com/abc-defg-hij");
  },
);
