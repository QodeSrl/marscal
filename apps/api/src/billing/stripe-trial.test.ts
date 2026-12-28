import { expect, it } from "vitest";
import { fixture, settings } from "../test/stripe-fixture.js";
import { type Order, StripeBilling } from "./stripe.js";

async function checkout(trial = true, interval: "month" | "year" = "month") {
  const { sdk, fake } = fixture();
  const billing = await StripeBilling.connect(settings, "https://cloud.example.test", sdk);
  const order: Order = {
    id: "7485941d-bbd6-431c-b510-945bd2199cec",
    customer: null,
    price: billing.price[interval],
    quantity: 3,
    expires: new Date(Date.now() + 3600000),
    trial,
  };
  const session = await billing.checkout(order, null);
  const state = {
    stripe_account: settings.account,
    stripe_order: order.id,
    stripe_checkout: session.id,
    stripe_subscription: null,
    stripe_customer: null,
    stripe_quantity: order.quantity,
    stripe_price: order.price,
    stripe_trial: trial,
    billing_interval: interval,
  };
  return { billing, fake, order, state };
}

it("collects a card for every trial and cancels if it is missing when the trial ends", async () => {
  const { billing, fake, order, state } = await checkout();
  await billing.checkout(order, null);
  expect(fake.keys).toEqual(new Set([`marscal-order-${order.id}`]));
  const [first, retry] = fake.requests;
  expect(first?.toString()).toEqual(retry?.toString());
  expect(Object.fromEntries(first ?? [])).toMatchObject({
    "allowed_payment_method_types[0]": "card",
    payment_method_collection: "always",
    "subscription_data[metadata][marscal_order]": order.id,
    "subscription_data[metadata][marscal_trial]": "14",
    "subscription_data[trial_period_days]": "14",
    "subscription_data[trial_settings][end_behavior][missing_payment_method]": "cancel",
  });
  expect(await billing.snapshot(state)).toEqual({ status: "checkout" });
});

it("keeps the previous request and idempotency key for an immediate purchase", async () => {
  const { fake, order } = await checkout(false);
  expect(fake.keys).toEqual(new Set([`marscal-order-${order.id}`]));
  const body = fake.requests[0];
  expect(body?.get("subscription_data[metadata][marscal_order]")).toEqual(order.id);
  expect(body?.toString()).not.toMatch(/trial|payment_method/);
});

it.each(["month", "year"] as const)(
  "starts a trial and verifies the first paid %s",
  async (interval) => {
    const { billing, fake, state } = await checkout(true, interval);
    const period = fake.startTrial();
    expect(await billing.snapshot(state)).toEqual({
      status: "trialing",
      subscription: fake.sub.id,
      customer: fake.sub.customer,
      trialStart: new Date(period.start * 1000),
      trialEnd: new Date(period.end * 1000),
      cancelAtEnd: false,
    });
    const bound = {
      ...state,
      stripe_customer: fake.sub.customer,
      stripe_subscription: fake.sub.id,
    };
    fake.sub.cancel_at_period_end = true;
    expect(await billing.snapshot(bound)).toMatchObject({ status: "trialing", cancelAtEnd: true });
    fake.sub.cancel_at_period_end = false;
    fake.convertTrial();
    const paid = fake.invoice.amount_paid;
    fake.invoice.amount_paid = 0;
    expect((await billing.snapshot(bound)).status).toBe("pending");
    fake.invoice.amount_paid = paid;
    expect(await billing.snapshot(bound)).toMatchObject({
      status: "active",
      until: new Date(fake.line.period.end * 1000),
    });
  },
);

it("requires the same trial offer and a card on the subscription", async () => {
  const { billing, fake, state } = await checkout();
  fake.startTrial();
  expect((await billing.snapshot({ ...state, stripe_trial: false })).status).toBe("pending");
  expect((await billing.snapshot({ ...state, stripe_quantity: 1 })).status).toBe("pending");
  const check = async () => expect((await billing.snapshot(state)).status).toBe("pending");
  fake.sub.default_payment_method = null;
  await check();
  fake.sub.default_payment_method = { ...fake.card, type: "sepa_debit" };
  await check();
  fake.sub.default_payment_method = { ...fake.card, customer: "cus_other" };
  await check();
  fake.sub.default_payment_method = { ...fake.card, livemode: true };
  await check();
  fake.sub.default_payment_method = fake.card;
  fake.sub.metadata.marscal_trial = "";
  await check();
});

it("rejects a trial outside the current 14 day subscription period", async () => {
  const { billing, fake, state } = await checkout();
  const { start, end } = fake.startTrial();
  const item = fake.sub.items.data[0];
  if (!item) throw new Error("Missing subscription item");
  fake.sub.trial_end = end + 1;
  expect((await billing.snapshot(state)).status).toBe("pending");
  item.current_period_end = end + 1;
  expect((await billing.snapshot(state)).status).toBe("pending");
  for (const offset of [-15 * 86400, 86400]) {
    item.current_period_start = fake.sub.trial_start = start + offset;
    item.current_period_end = fake.sub.trial_end = end + offset;
    expect((await billing.snapshot(state)).status).toBe("pending");
  }
});

it("distinguishes a past due renewal from paused and unpaid subscriptions", async () => {
  const { billing, fake, state } = await checkout();
  fake.startTrial();
  fake.convertTrial();
  for (const status of ["past_due", "unpaid", "paused"]) {
    fake.sub.status = status;
    expect(await billing.snapshot(state)).toMatchObject({
      status: "past_due",
      renewalFailed: status === "past_due",
    });
  }
});
