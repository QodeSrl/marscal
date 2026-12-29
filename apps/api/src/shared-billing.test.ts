import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { LEGAL_VERSION } from "@marscal/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, type TypedApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db/pool.js";
import { installShared } from "./db/shared.js";
import { MemoryMailer } from "./notifications/mailer.js";
import { adminUrl, client, databaseAvailable } from "./test/harness.js";
import { fixture, settings } from "./test/stripe-fixture.js";

describe.skipIf(!(await databaseAvailable()))("shared service, billing", () => {
  const name = `billing_${randomBytes(6).toString("hex")}`;
  const password = randomBytes(16).toString("hex");
  const admin = createPool(adminUrl);
  const target = new URL(adminUrl);
  target.pathname = `/${name}`;
  const owner = createPool(target.href);
  target.username = name;
  target.password = password;
  const runtime = new pg.Pool({ connectionString: target.href, max: 3 });
  const mailer = new MemoryMailer();
  const { fake, sdk } = fixture();
  const acceptance = {
    version: LEGAL_VERSION,
    business: true,
    authority: true,
    terms: true,
    dpa: true,
  };
  let app: TypedApp;

  beforeAll(async () => {
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.query(`CREATE ROLE ${name} LOGIN PASSWORD '${password}'`);
    await installShared(owner, name);
    const config = loadConfig({
      DATABASE_URL: target.href,
      MARSCAL_PUBLIC_URL: "https://cloud.example.test",
      MARSCAL_DEPLOYMENT: "shared",
      MARSCAL_COOKIE_SECRET: randomBytes(32).toString("hex"),
      MARSCAL_METRICS_TOKEN: randomBytes(32).toString("hex"),
      MARSCAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      MARSCAL_WAITLIST_ONLY: "false",
      MARSCAL_EMAIL_LOGIN: "true",
      SMTP_HOST: "mail.example.test",
      MARSCAL_STRIPE_MODE: "sandbox",
      MARSCAL_STRIPE_SANDBOX_ID: settings.account,
      MARSCAL_STRIPE_TEST_KEY: settings.key,
      MARSCAL_STRIPE_WEBHOOK_SECRET: settings.webhookSecret,
      MARSCAL_STRIPE_PORTAL_CONFIGURATION: settings.portal,
    });
    app = await buildApp({
      db: runtime,
      config,
      mailer,
      logger: false,
      rateLimit: false,
      stripeClient: sdk,
    });
    await app.ready();
  });
  afterAll(async () => {
    await app?.close();
    await Promise.all([owner.end(), runtime.end()]);
    await admin.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin.query(`DROP ROLE IF EXISTS ${name}`);
    await admin.end();
  });

  async function member(email: string) {
    await client({ app })("POST", "/api/auth/email/start", { email });
    const code = mailer.sent.findLast((m) => m.to === email)?.subject.match(/\d{6}/)?.[0];
    const res = await app.inject({
      method: "POST",
      url: "/api/auth/email/verify",
      payload: { email, code, acceptTerms: LEGAL_VERSION },
    });
    const cookie = res.cookies.find((c) => c.name === "marscal_session")?.value;
    assert(cookie, res.body);
    const request = client({ app }, cookie);
    return { cookie, request, plan: async () => (await request("GET", "/api/cloud")).body };
  }
  async function deliver(id: string, type: string, object: object, session?: string) {
    const payload = JSON.stringify({ id, type, livemode: false, data: { object } });
    const res = await app.inject({
      method: "POST",
      url: "/api/cloud/stripe/webhook",
      headers: {
        "content-type": "application/json",
        "stripe-signature": sdk.webhooks.generateTestHeaderString({
          payload,
          secret: settings.webhookSecret,
        }),
      },
      cookies: session ? { marscal_session: session } : {},
      payload,
    });
    return res.statusCode;
  }

  it("offers a new order only to an eligible administrator in the current workspace", async () => {
    const email = "owner@included.test";
    const attempts = fake.requests.length;
    const included = await member(email);
    const other = await member("owner@other.test");
    const me = async () => (await included.request("GET", "/api/me")).body;
    expect((await me()).canUpgradeTeam).toBe(true);
    const { revision } = await included.plan();
    await owner.query(
      `UPDATE cloud_settings SET team_access_until=now()+interval '1 day'
       WHERE workspace_id=marscal_shared.resolve('email',$1)`,
      [email],
    );
    expect((await me()).canUpgradeTeam).toBe(false);
    expect((await other.request("GET", "/api/me")).body.canUpgradeTeam).toBe(true);
    await owner.query(
      `UPDATE cloud_settings SET stripe_account='acct_other'
       WHERE workspace_id=marscal_shared.resolve('email',$1)`,
      ["owner@other.test"],
    );
    expect((await other.request("GET", "/api/me")).body.canUpgradeTeam).toBe(false);
    const plan = await included.plan();
    expect(plan).toMatchObject({
      status: "team",
      canStartTrial: false,
      payments: { checkoutEnabled: false },
    });
    for (const trial of [true, false]) {
      const result = await included.request("POST", "/api/cloud/checkout", {
        acceptance,
        quantity: 1,
        trial,
        billingInterval: "month",
        revision,
      });
      expect(result).toMatchObject({ status: 409, body: { error: "team_included" } });
    }
    expect(await included.plan()).toEqual(plan);
    expect(fake.requests).toHaveLength(attempts);
    await owner.query(
      `UPDATE cloud_settings SET team_access_until=now()-interval '1 day'
       WHERE workspace_id=marscal_shared.resolve('email',$1)`,
      [email],
    );
    expect((await me()).canUpgradeTeam).toBe(true);
    await owner.query(
      `INSERT INTO instance_settings (workspace_id, key, value)
       VALUES (marscal_shared.resolve('email',$1), 'general', '{"requireTwoFactor":true}')
       ON CONFLICT (workspace_id, key) DO UPDATE SET value=excluded.value`,
      [email],
    );
    expect(await me()).toMatchObject({
      security: { enrollmentRequired: true },
      canUpgradeTeam: false,
    });
  });

  it("caps trial invitations at the smaller of the trial and checkout allowances", async () => {
    const trial = await member("owner@trial.test");
    expect((await trial.request("POST", "/api/cloud/trial")).status).toBe(409);
    await owner.query(
      `UPDATE cloud_settings SET trial_started_at=now(),trial_ends_at=now()+interval '14 days' WHERE workspace_id=marscal_shared.resolve('email',$1)`,
      ["owner@trial.test"],
    );
    expect(await trial.plan()).toMatchObject({ status: "trial", memberLimit: 25 });

    // The order reserves seats even if the response from Stripe is lost.
    async function startOrder(quantity: number) {
      const { billingInterval, revision } = await trial.plan();
      const order = { acceptance, billingInterval, quantity, revision };
      fake.failCreate = true;
      try {
        expect((await trial.request("POST", "/api/cloud/checkout", order)).status).toBe(503);
      } finally {
        fake.failCreate = false;
      }
      return { ...order, revision: (await trial.plan()).revision };
    }

    const order = await startOrder(2);
    const invite = (email: string) => trial.request("POST", "/api/invitations", { email });
    expect((await invite("first@trial.test")).status).toBe(201);
    expect(await invite("second@trial.test")).toMatchObject({
      status: 403,
      body: { error: "member_limit" },
    });
    expect(await trial.plan()).toMatchObject({
      status: "trial",
      memberLimit: 2,
      pendingInvitations: 1,
      payments: { status: "checkout", quantity: 2 },
    });

    expect((await trial.request("POST", "/api/cloud/checkout/discard", order)).status).toBe(204);
    expect(await trial.plan()).toMatchObject({ status: "trial", memberLimit: 25 });
    expect((await invite("second@trial.test")).status).toBe(201);
    await startOrder(30);
    expect(await trial.plan()).toMatchObject({
      status: "trial",
      memberLimit: 25,
      payments: { status: "checkout", quantity: 30 },
    });
  });

  it("bills one organisation through its whole subscription and never changes the other", async () => {
    const [a, b] = [await member("ada@acme.test"), await member("bob@globex.test")];
    const untouched = await b.plan();
    ok(await a.request("PUT", "/api/cloud/billing", { billingInterval: "month" }));
    const order = {
      acceptance,
      quantity: 2,
      trial: true,
      billingInterval: "month",
      revision: (await a.plan()).revision,
    };
    const attempts = await Promise.all([
      a.request("POST", "/api/cloud/checkout", order),
      a.request("POST", "/api/cloud/checkout", order),
    ]);
    for (const checkout of attempts) ok(checkout);
    const accepted = await owner.query("SELECT count(*)::int AS n FROM billing_orders WHERE trial");
    expect(accepted.rows[0].n).toBe(1);
    expect((await a.plan()).payments.orderAvailable).toBe(true);
    expect((await b.plan()).payments.orderAvailable).toBe(false);
    expect((await b.request("GET", "/api/cloud/billing/order")).status).toBe(404);
    expect((await a.plan()).teamFeatures).toBe(false);

    const period = fake.startTrial();
    // A subscription can be announced first. Its metadata alone selects nobody.
    expect(await deliver("evt_early", "customer.subscription.created", fake.sub)).toBe(204);
    const earlyReads = fake.reads;
    expect(await deliver("evt_early_invoice", "invoice.paid", fake.invoice)).toBe(204);
    expect(fake.reads).toBe(earlyReads);
    expect((await a.plan()).teamFeatures).toBe(false);
    expect(await deliver("evt_other", "checkout.session.completed", { id: "cs_unknown" })).toBe(
      204,
    );
    // The browser session on the request belongs to the other organisation.
    const done = { id: fake.open.id };
    expect(await deliver("evt_done", "checkout.session.completed", done, b.cookie)).toBe(204);
    expect(await a.plan()).toMatchObject({
      status: "trial",
      trialEndsAt: new Date(period.end * 1000).toISOString(),
      teamFeatures: true,
      memberLimit: 2,
      payments: { status: "trialing", paidUntil: null, portalAvailable: true },
    });
    expect(await b.plan()).toEqual(untouched);
    fake.convertTrial();
    expect(await deliver("evt_first", "invoice.paid", fake.invoice)).toBe(204);
    expect(await a.plan()).toMatchObject({ status: "team", teamFeatures: true, memberLimit: 2 });

    const reads = fake.reads;
    expect(await deliver("evt_done", "checkout.session.completed", done)).toBe(204);
    expect(fake.reads).toBe(reads);
    // A customer in the same Stripe account can have orders for other products.
    const before = await a.plan();
    const other = { id: "in_other", customer: fake.sub.customer, status: "open" };
    const unrelated = [
      { ...other, parent: null },
      { ...other, subscription: "sub_other" },
      { ...other, parent: { subscription_details: { subscription: { id: "sub_other" } } } },
      { ...other, parent: fake.invoice.parent, customer: "cus_other" },
      { ...other, parent: fake.invoice.parent, subscription: "sub_other" },
    ];
    for (const [i, invoice] of unrelated.entries()) {
      expect(await deliver(`evt_unrelated_${i}`, "invoice.payment_failed", invoice)).toBe(204);
    }
    expect(fake.reads).toBe(reads);
    expect(await a.plan()).toEqual(before);
    expect(
      (await owner.query("SELECT 1 FROM stripe_events WHERE id LIKE 'evt_unrelated_%'")).rowCount,
    ).toBe(0);

    // The portal opens only for the organisation that has a customer.
    ok(await a.request("POST", "/api/cloud/portal", {}));
    expect((await b.request("POST", "/api/cloud/portal", {})).status).toBe(409);

    // A renewal can carry expanded identifiers, including the customer.
    const item = fake.sub.items.data[0];
    assert(item);
    item.current_period_start = item.current_period_end;
    item.current_period_end += 31 * 86400;
    fake.line.period = { start: item.current_period_start, end: item.current_period_end };
    const renewal = {
      ...fake.invoice,
      customer: { id: fake.sub.customer },
      parent: {
        type: "subscription_details",
        subscription_details: { subscription: { id: fake.sub.id } },
      },
    };
    expect(await deliver("evt_renewed", "invoice.paid", renewal, b.cookie)).toBe(204);
    expect((await a.plan()).payments.paidUntil).toBe(
      new Date(item.current_period_end * 1000).toISOString(),
    );
    // Earlier event versions used a top-level subscription reference.
    for (const subscription of [fake.sub.id, { id: fake.sub.id }]) {
      const prior = fake.reads;
      const invoice = { id: "in_paid", customer: fake.sub.customer, subscription };
      expect(await deliver(`evt_legacy_${prior}`, "invoice.paid", invoice)).toBe(204);
      expect(fake.reads).toBe(prior + 1);
    }
    expect(await b.plan()).toEqual(untouched);

    // Metadata naming this order does not attach a stranger's subscription.
    const stranger = { ...fake.sub, id: "sub_other", customer: "cus_other" };
    expect(await deliver("evt_meta", "customer.subscription.deleted", stranger)).toBe(204);
    expect((await a.plan()).teamFeatures).toBe(true);

    fake.sub.status = "canceled";
    expect(await deliver("evt_end", "customer.subscription.deleted", { id: "sub_team" })).toBe(204);
    expect(await a.plan()).toMatchObject({ teamFeatures: false, memberLimit: 1 });
    // A late success cannot bring the subscription back.
    expect(await deliver("evt_late", "invoice.paid", fake.invoice)).toBe(204);
    expect((await a.plan()).teamFeatures).toBe(false);
    expect(await b.plan()).toEqual(untouched);
    const { rows } = await owner.query("SELECT DISTINCT workspace_id FROM stripe_events");
    expect(rows).toHaveLength(1);
  });

  it("does not let two organisations hold the same Stripe customer", async () => {
    await expect(
      owner.query("UPDATE cloud_settings SET stripe_customer = 'cus_team'"),
    ).rejects.toMatchObject({ code: "23505" });
  });

  const ok = (res: { status: number; body: unknown }) =>
    expect(res.status, JSON.stringify(res.body)).toBe(200);
});
