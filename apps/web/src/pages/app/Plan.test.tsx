import type { CloudOverview } from "@marscal/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "../../api";
import { PlanPage } from "./Plan";

type Payments = NonNullable<CloudOverview["payments"]>;
let plan: CloudOverview;

vi.mock("../../session", () => ({
  useMe: () => ({ deployment: "cloud", isAdmin: true, timezone: "UTC" }),
}));
vi.mock("../../components/ui", async (load) => ({
  ...(await load<typeof import("../../components/ui")>()),
  useLoad: () => ({ data: plan }),
  useConfirm: () => vi.fn(),
  useToast: () => vi.fn(),
}));
vi.mock("./Company", () => ({ CompanyBillingCard: () => null }));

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

it("offers an explicit choice and four unchecked confirmations before a new order", () => {
  const page = render({});
  expect(page).toContain("2 × €120 = €240 per year plus applicable tax");
  expect(page).toContain("A card is required");
  expect(page).toContain("automatically after 14 days");
  expect(page).toContain("seven days");
  expect(page.match(/type="checkbox"/g)).toHaveLength(4);
  expect(page.match(/type="radio"/g)).toHaveLength(2);
  expect(page).not.toContain(' checked=""');
  for (const policy of ["terms", "dpa", "privacy"])
    expect(page).toContain(`href="https://marscal.io/${policy}/"`);
  expect(page).toMatch(/<button[^>]*disabled[^>]*>Continue to payment/);
});

it("limits the trial separately from the paid seat count", () => {
  const page = render({ trialMaxQuantity: 2 }, { billingInterval: "month", memberCount: 2 });
  expect(page).toContain("3 × €12 = €36 per month plus applicable tax");
  expect(page).toContain("Trials allow up to 2 seats");
  expect(page).toMatch(/<input type="radio"[^>]*disabled/);
  expect(page).toContain("Subscribe without a trial");
});

it("requires fresh confirmations to resume the same trial and waits for a verified return", () => {
  const draft = { status: "checkout", trial: true, quantity: 3, orderAvailable: true } as const;
  const page = render(draft);
  expect(page).toContain("Resume checkout");
  expect(page).toContain("A card is required");
  expect(page).not.toContain("Subscribe without a trial");
  expect(page.match(/type="checkbox"/g)).toHaveLength(4);
  expect(page).not.toContain(' checked=""');
  const returning = render(draft, {}, "?checkout=return");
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
  expect(page).not.toContain("Review your Team subscription");
  const ending = render({ ...current, cancelAtEnd: true }, trial);
  expect(ending).toContain("You will not be charged");
  expect(ending).not.toContain("automatically charge your card");
});

it("does not offer a trial without payments or turn a legacy trial into an automatic order", () => {
  for (const payments of [null, { checkoutEnabled: false }]) {
    const page = render(payments, { status: "trial", teamFeatures: true });
    expect(page).toContain("without an automatic charge");
    expect(page).not.toContain("Start with a 14-day trial");
    expect(page).not.toContain("Review your Team subscription");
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
