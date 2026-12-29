import type { CloudOverview } from "@marscal/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../api";
import { PlanPage } from "./Plan";

type Payments = NonNullable<CloudOverview["payments"]>;
let plan: CloudOverview;

vi.mock("../../session", () => ({
  useSession: () => ({ refresh: vi.fn() }),
  useMe: () => ({ deployment: "cloud", isAdmin: true, timezone: "UTC" }),
}));
vi.mock("../../components/ui", async (load) => ({
  ...(await load<typeof import("../../components/ui")>()),
  useLoad: () => ({ data: plan }),
  useConfirm: () => vi.fn(),
  useToast: () => vi.fn(),
}));
vi.mock("./Company", () => ({ CompanyBillingCard: () => <div data-company-form="" /> }));

function render(
  payments: Partial<Payments> | null,
  overrides: Partial<CloudOverview> = {},
  search = "",
) {
  plan = {
    deployment: "cloud",
    status: "personal",
    billingInterval: "year",
    trialEndsAt: null,
    canStartTrial: true,
    teamFeatures: false,
    memberLimit: 1,
    revision: 1,
    members: [],
    memberCount: 1,
    pendingInvitations: 1,
    monthlyUnitCents: 1200,
    annualUnitCents: 12000,
    totalCents: 24000,
    currency: "EUR",
    paymentsConnected: payments !== null,
    payments: payments
      ? {
          test: false,
          status: null,
          quantity: null,
          maxQuantity: 100,
          trialMaxQuantity: 25,
          checkoutEnabled: true,
          orderAvailable: false,
          trial: false,
          graceUntil: null,
          paidUntil: null,
          cancelAtEnd: false,
          portalAvailable: false,
          ...payments,
        }
      : undefined,
    ...overrides,
  };
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/app/billing${search}`]}>
      <PlanPage />
    </MemoryRouter>,
  );
}

it("leads with Team but leaves the order and company form closed", () => {
  const page = render({});
  expect(page).toContain("Upgrade to Team");
  expect(page).toContain("14 days free with a card");
  expect(page).toContain("€12");
  expect(page).toContain("€120");
  expect(page).not.toContain('role="dialog"');
  expect(page).not.toContain("<input");
  expect(page).not.toContain("data-company-form");
  expect(page).not.toContain("Review billing preference");
});

it("opens the seat and interval choice without submitting or asking for consent", () => {
  const page = render({}, {}, "?upgrade=1");
  expect(page).toContain('role="dialog"');
  expect(page).toMatch(/type="number"[^>]+min="2"/);
  expect(page).toContain("2 seats × €120");
  expect(page).toContain("€240 / year");
  expect(page).toContain("Save €24 per seat");
  expect(page).toContain("Try free for 14 days");
  expect(page).toContain("Skip trial");
  expect(page).toContain("A card is required");
  expect(page).toContain("automatically after 14 days");
  expect(page).not.toContain('type="checkbox"');
  expect(page).not.toContain("Continue to Stripe");
});

it("offers only a paid review to a returning customer", () => {
  const page = render(
    { status: "canceled", portalAvailable: true, orderAvailable: true },
    { canStartTrial: false },
    "?upgrade=1",
  );
  expect(page).toContain("Manage in Stripe");
  expect(page).toContain('href="/api/cloud/billing/order"');
  expect(page).toContain("Review order");
  expect(page).not.toContain("Skip trial");
  expect(page).not.toContain("Try free");
});

it("limits the trial separately from the paid seat count", () => {
  const page = render(
    { trialMaxQuantity: 2 },
    { billingInterval: "month", memberCount: 2 },
    "?upgrade=1",
  );
  expect(page).toContain("3 seats × €12");
  expect(page).toContain("€36 / month");
  expect(page).toContain("Trials allow up to 2 seats");
  expect(page).not.toContain("Try free");
  expect(page).toContain("Review order");
});

it("keeps unavailable orders closed even with a direct link", () => {
  for (const payments of [null, { checkoutEnabled: false }, { maxQuantity: 1 }]) {
    const page = render(payments, {}, "?upgrade=1");
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toContain("Upgrade to Team");
  }
  const grant = render(
    { checkoutEnabled: false },
    { status: "team", teamFeatures: true },
    "?upgrade=1",
  );
  expect(grant).toContain("Included");
  expect(grant).not.toContain("Upgrade to Team");
  expect(grant).not.toContain("paused");
  expect(grant).not.toContain("data-company-form");
  expect(grant).not.toContain("€");
});

it.each([true, false])("requires one fresh confirmation on resume, trial %s", (trial) => {
  const draft = { status: "checkout", trial, quantity: 3, orderAvailable: true } as const;
  const closed = render(draft);
  expect(closed).toContain("Resume checkout");
  expect(closed).not.toContain('type="checkbox"');
  const page = render(draft, {}, "?upgrade=1");
  expect(page).toContain(trial ? "A card is required" : "Your first payment is due");
  expect(page).toContain("3 seats × €120");
  expect(page).toContain("€360 / year");
  expect(page).toContain("seven days");
  expect(page).toContain("authorised to order Team for work");
  expect(page).toContain("automatic renewal and charges");
  expect(page).not.toContain("Skip trial");
  expect(page).not.toContain('type="number"');
  expect(page.match(/type="checkbox"/g)).toHaveLength(1);
  expect(page).not.toContain(' checked=""');
  for (const policy of ["terms", "dpa", "privacy"])
    expect(page).toContain(`href="https://marscal.io/${policy}/"`);
  expect(page).toMatch(/<button[^>]*disabled[^>]*>Resume checkout/);
  const returning = render(draft, {}, "?checkout=return&upgrade=1");
  expect(returning).not.toContain("Resume checkout");
  expect(returning).toContain("Waiting for Stripe");
  expect(returning).toContain("Check status with Stripe");
});

it("offers to close a checkout that predates recorded orders", () => {
  const page = render({ status: "checkout", quantity: 2 });
  expect(page).not.toContain("Resume checkout");
  expect(page).toContain("Cancel checkout");
  expect(page).toContain("older checkout");
});

it("keeps the portal, order and sync available when new sales are paused", () => {
  const current = {
    status: "trialing",
    trial: true,
    quantity: 3,
    checkoutEnabled: false,
    portalAvailable: true,
    orderAvailable: true,
  } as const;
  const trial = {
    status: "trial",
    trialEndsAt: "2030-01-21T18:00:00Z",
    teamFeatures: true,
  } as const;
  const page = render(current, trial);
  expect(page).toContain("automatically charge your card on 21 January 2030");
  expect(page).toContain("Manage in Stripe");
  expect(page).toContain("Check status with Stripe");
  expect(page).toContain('href="/api/cloud/billing/order"');
  expect(page).not.toContain("Review your Team order");
  const ending = render({ ...current, cancelAtEnd: true }, trial);
  expect(ending).toContain("You will not be charged");
  expect(ending).not.toContain("automatically charge your card");
});

it("does not offer a trial without payments or turn a legacy trial into an automatic order", () => {
  for (const payments of [null, { checkoutEnabled: false }]) {
    const page = render(payments, { status: "trial", teamFeatures: true });
    expect(page).toContain("without an automatic charge");
    expect(page).not.toContain("Try free for 14 days");
    expect(page).not.toContain("Review your Team order");
  }
});

it("shows a repayment deadline only for a renewal within its grace period", () => {
  const overdue = { status: "past_due", quantity: 2, portalAvailable: true } as const;
  expect(render(overdue)).not.toContain("Pay by");
  const graceUntil = new Date(Date.now() + 86400000).toISOString();
  expect(render({ ...overdue, graceUntil })).toContain("Pay by");
});

afterEach(() => vi.unstubAllGlobals());

it("requests a status check with an empty JSON object", async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  await api.syncBilling();
  expect(send).toHaveBeenCalledWith(
    "/api/cloud/billing/sync",
    expect.objectContaining({ method: "POST", credentials: "same-origin", body: "{}" }),
  );
});
