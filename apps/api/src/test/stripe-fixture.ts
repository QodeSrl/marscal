import Stripe from "stripe";
import { prices, productId } from "../billing/stripe-catalog.js";

export const settings = {
  checkoutEnabled: true,
  live: false,
  key: "rk_test_example",
  account: "acct_test",
  portal: "bpc_example",
  webhookSecret: "whsec_example",
};

// Exercise the real SDK, including request encoding and webhook signature checks.
// Only the transport is replaced, and no credentials leave the test process.
export function fixture(live = false) {
  const priceData = prices.map((p) => ({
    id: `price_${p.interval}`,
    product: productId,
    lookup_key: p.key,
    unit_amount: p.amount,
    currency: "eur",
    tax_behavior: "exclusive",
    billing_scheme: "per_unit",
    active: true,
    livemode: live,
    recurring: { interval: p.interval, interval_count: 1, usage_type: "licensed" },
  }));
  const start = Math.floor(Date.now() / 1000);
  const end = start + 30 * 86400;
  const line = {
    amount: 2400,
    quantity: 2,
    pricing: { price_details: { price: "price_month" } },
    period: { start, end },
  };
  const invoice = {
    id: "in_paid",
    customer: "cus_team",
    parent: { subscription_details: { subscription: "sub_team" } },
    currency: "eur",
    status: "paid",
    automatic_tax: { status: "complete" },
    amount_paid: 2928,
    amount_remaining: 0,
    livemode: live,
    lines: { data: [line] },
  };
  const card = { id: "pm_trial", type: "card", customer: "cus_team", livemode: live };
  const sub = {
    id: "sub_team",
    livemode: live,
    customer: "cus_team",
    status: "active",
    collection_method: "charge_automatically",
    default_payment_method: null as typeof card | null,
    trial_start: null as number | null,
    trial_end: null as number | null,
    trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
    automatic_tax: { enabled: true },
    items: {
      has_more: false,
      data: [
        { quantity: 2, price: priceData[0], current_period_start: start, current_period_end: end },
      ],
    },
    latest_invoice: invoice,
    metadata: { marscal_order: "", marscal_trial: "" },
    cancel_at: null as number | null,
    cancel_at_period_end: false,
  };
  const open = {
    id: "cs_test_session",
    mode: "subscription",
    livemode: live,
    status: "open",
    client_reference_id: "",
    url: "https://checkout.stripe.com/c/pay/cs_test_session",
  };
  const fake = {
    requests: [] as URLSearchParams[],
    keys: new Set<string>(),
    portals: [] as URLSearchParams[],
    chargesEnabled: true,
    accountName: live ? "Marscal" : "Sandbox di Marscal",
    product: {
      id: productId,
      name: "Marscal Team",
      livemode: live,
      active: true,
      metadata: { service: "marscal" },
      tax_code: "txcd_10103001",
    },
    paid: false,
    registered: true,
    failRead: false,
    failCreate: false,
    card,
    sub,
    invoice,
    line,
    open,
    reads: 0,
    onRead: async () => {},
    startTrial() {
      const order = fake.requests.at(-1);
      const item = sub.items.data[0];
      const price = priceData.find((p) => p.id === order?.get("line_items[0][price]"));
      if (!item || !price || order?.get("subscription_data[trial_period_days]") !== "14")
        throw new Error("Missing trial checkout");
      sub.status = "trialing";
      sub.default_payment_method = card;
      sub.trial_start = Math.floor(Date.now() / 1000);
      sub.trial_end = sub.trial_start + 14 * 86400;
      item.current_period_start = sub.trial_start;
      item.current_period_end = sub.trial_end;
      item.price = price;
      item.quantity = Number(order.get("line_items[0][quantity]"));
      invoice.amount_paid = 0;
      line.amount = 0;
      line.quantity = item.quantity;
      line.pricing.price_details.price = price.id;
      line.period = { start: sub.trial_start, end: sub.trial_end };
      return line.period;
    },
    convertTrial() {
      const item = sub.items.data[0];
      if (!sub.trial_end || !item?.price) throw new Error("Missing trial subscription");
      sub.status = "active";
      fake.paid = true;
      item.current_period_start = sub.trial_end;
      item.current_period_end =
        sub.trial_end + (item.price.recurring.interval === "year" ? 365 : 30) * 86400;
      line.period = { start: item.current_period_start, end: item.current_period_end };
      line.amount = item.price.unit_amount * item.quantity;
      invoice.amount_paid = line.amount;
    },
  };
  const send: typeof fetch = async (input, init) => {
    const { pathname, searchParams } = new URL(String(input));
    const body = new URLSearchParams(String(init?.body ?? ""));
    switch (pathname) {
      case "/v1/account":
        return Response.json({
          id: settings.account,
          charges_enabled: fake.chargesEnabled,
          settings: { dashboard: { display_name: fake.accountName } },
        });
      case `/v1/products/${productId}`:
        return Response.json(fake.product);
      case "/v1/prices":
        return Response.json({ data: priceData, has_more: false });
      case "/v1/tax/settings":
        return Response.json({
          livemode: live,
          status: "active",
          head_office: { address: { country: "IT" } },
        });
      case "/v1/tax/registrations":
        return Response.json({
          data: fake.registered ? [{ status: "active", livemode: live, country: "IT" }] : [],
        });
      case "/v1/billing_portal/configurations/bpc_example":
        return Response.json({
          active: true,
          livemode: live,
          metadata: { service: "marscal" },
          features: {
            invoice_history: { enabled: true },
            payment_method_update: { enabled: true },
            subscription_cancel: { enabled: true, mode: "at_period_end" },
            subscription_update: { enabled: false },
          },
        });
      case "/v1/billing_portal/sessions":
        fake.portals.push(body);
        return Response.json({
          livemode: live,
          customer: "cus_team",
          url: "https://billing.stripe.com/p/session/test",
        });
      case "/v1/checkout/sessions":
        fake.keys.add(new Headers(init?.headers).get("idempotency-key") ?? "");
        fake.requests.push(body);
        open.client_reference_id = body.get("client_reference_id") ?? "";
        sub.metadata.marscal_order = body.get("subscription_data[metadata][marscal_order]") ?? "";
        sub.metadata.marscal_trial = body.get("subscription_data[metadata][marscal_trial]") ?? "";
        if (fake.failCreate) throw new Error("lost response");
        return Response.json(open);
      case "/v1/checkout/sessions/cs_test_session":
        fake.reads++;
        if (fake.failRead) throw new Error("unavailable");
        if (fake.paid || sub.trial_start !== null)
          return Response.json({
            ...open,
            status: "complete",
            customer: sub.customer,
            subscription: sub.id,
          });
        return Response.json(open);
      case "/v1/subscriptions/sub_team":
        await fake.onRead();
        fake.reads++;
        if (
          ![...searchParams].some(
            ([key, value]) => key.startsWith("expand[") && value === "default_payment_method",
          )
        )
          return Response.json({
            ...sub,
            default_payment_method: sub.default_payment_method?.id ?? null,
          });
        return Response.json(fake.sub);
      case "/v1/checkout/sessions/cs_test_session/expire":
        open.status = "expired";
        return Response.json(open);
      default:
        throw new Error("Unexpected request");
    }
  };
  const sdk = new Stripe(live ? "rk_live_example" : settings.key, {
    httpClient: Stripe.createFetchHttpClient(send),
    maxNetworkRetries: 0,
  });
  return { fake, sdk };
}
