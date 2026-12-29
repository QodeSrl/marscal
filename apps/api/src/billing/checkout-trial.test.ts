import { type CheckoutRequest, type CloudOverview, LEGAL_VERSION } from "@marscal/contracts";
import { describe, expect, it, onTestFinished } from "vitest";
import { client, createHarness, databaseAvailable } from "../test/harness.js";
import { fixture, settings } from "../test/stripe-fixture.js";

const acceptance = {
  version: LEGAL_VERSION,
  business: true,
  authority: true,
  terms: true,
  dpa: true,
} as const;

async function workspace(checkoutEnabled = true) {
  const { fake, sdk } = fixture();
  const h = await createHarness({
    config: {
      cloud: {
        stripe: { ...settings, checkoutEnabled },
        hostLimit: 40,
        allowedEmails: [],
        allowedDomains: ["example.com"],
      },
    },
    stripeClient: sdk,
  });
  onTestFinished(() => h.close());
  const cookie = await h.login({
    email: "owner@example.com",
    subject: "owner",
    groups: ["marscal-admins"],
  });
  const admin = client(h, cookie);
  const plan = async (): Promise<CloudOverview> => {
    const res = await admin("GET", "/api/cloud");
    expect(res.status).toBe(200);
    return res.body;
  };
  const initial = await plan();
  const order: CheckoutRequest = {
    billingInterval: initial.billingInterval,
    revision: initial.revision,
    trial: true,
    quantity: 2,
    acceptance,
  };
  const checkout = async () => {
    const res = await admin("POST", "/api/cloud/checkout", order);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  };
  const sync = async () => {
    expect((await admin("POST", "/api/cloud/billing/sync", {})).status).toBe(204);
  };
  let event = 0;
  async function notify(type: string, object: object) {
    const payload = JSON.stringify({
      id: `evt_${++event}`,
      type,
      livemode: false,
      data: { object },
    });
    const res = await h.app.inject({
      method: "POST",
      url: "/api/cloud/stripe/webhook",
      payload,
      headers: {
        "content-type": "application/json",
        "stripe-signature": sdk.webhooks.generateTestHeaderString({
          payload,
          secret: settings.webhookSecret,
        }),
      },
    });
    expect(res.statusCode, res.body).toBe(204);
  }
  const receipt = () =>
    h.app.inject({
      method: "GET",
      url: "/api/cloud/billing/order",
      cookies: { marscal_session: cookie },
    });
  return { admin, initial, plan, order, checkout, sync, notify, receipt, fake, db: h.db };
}

describe.skipIf(!(await databaseAvailable()))("Team trial with a card", () => {
  it("requires the current business order and keeps its terms when checkout resumes", async () => {
    const { admin, initial, plan, order, checkout, fake, receipt, db } = await workspace();
    expect(initial).toMatchObject({
      canStartTrial: true,
      payments: { checkoutEnabled: true, trialMaxQuantity: 25, orderAvailable: false },
    });
    expect((await receipt()).statusCode).toBe(404);
    for (const consent of [undefined, { ...acceptance, version: "previous" }]) {
      const res = await admin("POST", "/api/cloud/checkout", { ...order, acceptance: consent });
      expect(res).toMatchObject({ status: 409, body: { error: "order_acceptance_required" } });
    }
    for (const field of ["business", "authority", "terms", "dpa"]) {
      const res = await admin("POST", "/api/cloud/checkout", {
        ...order,
        acceptance: { ...acceptance, [field]: false },
      });
      expect(res.status).toBe(400);
    }
    const tooMany = await admin("POST", "/api/cloud/checkout", { ...order, quantity: 26 });
    expect(tooMany).toMatchObject({ status: 409, body: { error: "trial_unavailable" } });
    expect(fake.requests).toHaveLength(0);
    expect(await plan()).toEqual(initial);
    await checkout();
    await checkout();
    expect(fake.requests).toHaveLength(1);
    expect(await plan()).toMatchObject({
      status: "personal",
      teamFeatures: false,
      trialEndsAt: null,
      canStartTrial: false,
      payments: { status: "checkout", trial: true, orderAvailable: true },
    });
    const { rows } = await db.query(
      "SELECT legal_version, seat_count, trial, receipt FROM billing_orders",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ legal_version: LEGAL_VERSION, seat_count: 2, trial: true });
    const copy = await receipt();
    expect(copy.statusCode).toBe(200);
    expect(copy.headers["content-disposition"]).toMatch(/^attachment;/);
    expect(copy.headers["content-type"]).toMatch(/^text\/plain/);
    expect(copy.headers["cache-control"]).toBe("no-store");
    expect(copy.body).toContain(rows[0].receipt);
    expect(copy.body).toContain("Terms of service");
    expect(copy.body).toContain("Data processing agreement");
    expect(copy.body).toContain(LEGAL_VERSION);
    expect(copy.body).toContain("EUR 240.00 per year");
    expect(copy.body).toContain("14 day trial");
  });

  it("saves the chosen interval with a new order and keeps it fixed on resume", async () => {
    const { admin, initial, plan, order, fake, receipt, db } = await workspace();
    const monthly = { ...order, billingInterval: "month" };
    const start = (body: object) => admin("POST", "/api/cloud/checkout", body);
    expect(initial.billingInterval).toBe("year");
    expect(await start({ ...monthly, revision: initial.revision + 1 })).toMatchObject({
      status: 409,
      body: { error: "billing_changed" },
    });
    expect(await start({ ...monthly, quantity: 41, trial: false })).toMatchObject({
      status: 409,
      body: { error: "billing_seats" },
    });
    expect(await plan()).toEqual(initial);
    expect(fake.requests).toHaveLength(0);
    expect((await start(monthly)).status).toBe(200);
    const accepted = await plan();
    expect(accepted).toMatchObject({
      billingInterval: "month",
      revision: initial.revision + 1,
      totalCents: 2400,
    });
    expect(await start({ ...order, revision: accepted.revision })).toMatchObject({
      status: 409,
      body: { error: "billing_in_progress" },
    });
    expect((await start(monthly)).status).toBe(200);
    expect(await plan()).toEqual(accepted);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.get("line_items[0][price]")).toBe("price_month");
    expect(
      (await db.query("SELECT billing_interval, subtotal_cents FROM billing_orders")).rows,
    ).toEqual([{ billing_interval: "month", subtotal_cents: 2400 }]);
    expect((await receipt()).body).toContain("EUR 24.00 per month");
  });

  it("recovers a missing checkout event and converts only after the first paid invoice", async () => {
    const { admin, plan, checkout, sync, notify, fake } = await workspace();
    await checkout();
    const period = fake.startTrial();
    expect((await admin("GET", "/api/cloud?checkout=return")).body.teamFeatures).toBe(false);
    await sync();
    expect(await plan()).toMatchObject({
      status: "trial",
      teamFeatures: true,
      trialEndsAt: new Date(period.end * 1000).toISOString(),
      memberLimit: 2,
      payments: { status: "trialing", paidUntil: null, graceUntil: null, portalAvailable: true },
    });
    expect((await admin("GET", "/api/me")).body.canUpgradeTeam).toBe(false);
    fake.convertTrial();
    await notify("invoice.paid", fake.invoice);
    expect((await admin("GET", "/api/me")).body.canUpgradeTeam).toBe(false);
    expect(await plan()).toMatchObject({
      status: "team",
      canStartTrial: false,
      payments: {
        status: "active",
        paidUntil: new Date(fake.line.period.end * 1000).toISOString(),
      },
    });
  });

  it("waits for the card on the completed subscription", async () => {
    const { plan, checkout, notify, fake, sync } = await workspace();
    await checkout();
    fake.startTrial();
    fake.sub.default_payment_method = null;
    await notify("checkout.session.completed", { id: fake.open.id });
    expect(await plan()).toMatchObject({
      teamFeatures: false,
      trialEndsAt: null,
      payments: { status: "pending", paidUntil: null },
    });
    fake.sub.default_payment_method = fake.card;
    await sync();
    expect(await plan()).toMatchObject({ status: "trial", teamFeatures: true });
  });

  it("keeps the trial until cancellation and refuses a second trial", async () => {
    const { admin, plan, order, checkout, fake, notify } = await workspace();
    await checkout();
    const { end } = fake.startTrial();
    await notify("checkout.session.completed", { id: fake.open.id });
    fake.sub.cancel_at_period_end = true;
    await notify("customer.subscription.updated", { id: fake.sub.id });
    expect(await plan()).toMatchObject({
      status: "trial",
      teamFeatures: true,
      trialEndsAt: new Date(end * 1000).toISOString(),
      payments: { cancelAtEnd: true, paidUntil: null },
    });
    fake.sub.status = "canceled";
    await notify("customer.subscription.deleted", { id: fake.sub.id });
    const canceled = await plan();
    expect((await admin("GET", "/api/me")).body.canUpgradeTeam).toBe(true);
    expect(canceled).toMatchObject({
      status: "personal",
      teamFeatures: false,
      canStartTrial: false,
      payments: { status: "canceled", graceUntil: null, paidUntil: null },
    });
    const retry = await admin("POST", "/api/cloud/checkout", {
      ...order,
      revision: canceled.revision,
    });
    expect(retry).toMatchObject({ status: 409, body: { error: "trial_unavailable" } });
    expect(fake.requests).toHaveLength(1);
  });

  it("grants no renewal grace when the first payment fails after a trial", async () => {
    const { plan, checkout, fake, sync, notify } = await workspace();
    await checkout();
    fake.startTrial();
    await sync();
    fake.sub.status = "past_due";
    fake.invoice.status = "open";
    await notify("invoice.payment_failed", fake.invoice);
    await sync();
    expect(await plan()).toMatchObject({
      teamFeatures: false,
      canStartTrial: false,
      payments: { status: "past_due", graceUntil: null, paidUntil: null },
    });
  });

  it("allows no new trial or immediate purchase while checkout is paused", async () => {
    const { admin, initial, order, fake, plan } = await workspace(false);
    expect((await admin("GET", "/api/me")).body.canUpgradeTeam).toBe(false);
    expect(initial).toMatchObject({
      canStartTrial: false,
      paymentsConnected: true,
      payments: { checkoutEnabled: false },
    });
    for (const trial of [true, false]) {
      const res = await admin("POST", "/api/cloud/checkout", { ...order, trial });
      expect(res).toMatchObject({ status: 409, body: { error: "checkout_paused" } });
    }
    expect(fake.requests).toHaveLength(0);
    expect(await plan()).toEqual(initial);
  });
});
