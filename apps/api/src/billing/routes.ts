import { randomUUID } from "node:crypto";
import { BillingAction, BillingLink, CheckoutRequest, LEGAL_VERSION } from "@marscal/contracts";
import type { FastifyRequest } from "fastify";
import type Stripe from "stripe";
import type { AppDeps, TypedApp } from "../app.js";
import { requireAdmin } from "../auth/guard.js";
import {
  type CloudState,
  cloudAccess,
  loadCloudState,
  orderOpen,
  seatsInUse,
  TRIAL_MEMBERS,
  teamGrantActive,
} from "../cloud.js";
import { type Tx, withTx } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { conflict, forbidden, HttpError, notFound } from "../lib/errors.js";
import { saveOrder } from "./receipt.js";
import { concernsOrder, eventBinding, StripeBilling } from "./stripe.js";

function admin(req: FastifyRequest) {
  const user = requireAdmin(req);
  if (user.viaApiKey) throw forbidden("Use the web app to manage billing");
  return user;
}

// Only the Stripe handlers need to serialize remote lookups. Keep the settings
// row available to the booking transaction's FOR SHARE until the final update.
// The lock is per organisation: one slow Stripe reply never holds up the others.
async function billingState(tx: Tx, workspace = "") {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('marscal_stripe_sync'), hashtext($1))", [
    workspace,
  ]);
  return loadCloudState(tx);
}

const limits = { rateLimit: { max: 20, timeWindow: "1 minute" } };
const target = { type: "cloud", id: "instance" };

export async function stripeRoutes(app: TypedApp, { config, db }: AppDeps, injected?: Stripe) {
  const settings = config.cloud?.stripe;
  if (!settings) return;
  if (!config.cloud || config.cloud.teamAccessUntil)
    throw new Error("Stripe needs a cloud deployment without operator grants");
  const shared = "workspace" in db ? db : undefined;
  const limit = config.cloud.hostLimit;
  const sameAccount = (state: CloudState) =>
    !state.stripe_account || state.stripe_account === settings.account;
  // A dedicated instance has one organisation, so a mismatch stops it at startup.
  if (!shared && !sameAccount(await loadCloudState(db)))
    throw new Error("Use the original Stripe account for this organisation");
  const billing = await StripeBilling.connect(settings, config.publicUrl, injected);

  app.post(
    "/api/cloud/checkout",
    { schema: { body: CheckoutRequest, response: { 200: BillingLink } }, config: limits },
    async (req, reply) => {
      const actor = admin(req);
      const { quantity, billingInterval, revision, trial = false, acceptance } = req.body;
      if (!(settings.checkoutEnabled ?? !settings.live))
        throw conflict("checkout_paused", "New checkout links are temporarily unavailable");
      if (acceptance?.version !== LEGAL_VERSION)
        throw conflict(
          "order_acceptance_required",
          "Review the current order, terms and data processing agreement",
        );
      // Commit the attempt first. After a network failure another admin can safely
      // resume this same order. No hosted URL is returned before the binding commits.
      const order = await withTx(db, async (tx) => {
        const state = await loadCloudState(tx, "UPDATE");
        if (!sameAccount(state))
          throw conflict("billing_account_changed", "Billing for this organisation has moved");
        if (orderOpen(state)) {
          if (
            state.stripe_status !== "checkout" ||
            state.stripe_trial !== trial ||
            state.billing_interval !== billingInterval ||
            state.stripe_quantity !== quantity ||
            state.stripe_price !== billing.price[billingInterval] ||
            !state.stripe_order ||
            !state.stripe_checkout_expires
          )
            throw conflict("billing_in_progress", "Refresh Billing and review the existing order");
          const accepted = await tx.query(
            "SELECT 1 FROM billing_orders WHERE id=$1 AND legal_version=$2",
            [state.stripe_order, LEGAL_VERSION],
          );
          if (!accepted.rowCount)
            throw conflict(
              "checkout_changed",
              "Discard the old checkout and review the current order",
            );
          await audit(tx, req, "cloud.checkout.resume", target, {
            order: state.stripe_order,
            version: LEGAL_VERSION,
          });
          return {
            trial,
            id: state.stripe_order,
            price: state.stripe_price,
            quantity,
            expires: state.stripe_checkout_expires,
            customer: state.stripe_customer,
            session: state.stripe_checkout,
          };
        }
        if (teamGrantActive(state))
          throw conflict("team_included", "Team is already included for this organisation");
        if (state.revision !== revision)
          throw conflict("billing_changed", "Review the updated billing preference");
        if (
          trial &&
          (state.trial_started_at ||
            state.stripe_customer ||
            cloudAccess(config, state).status === "team" ||
            quantity > TRIAL_MEMBERS)
        )
          throw conflict("trial_unavailable", "Review the Team trial and seat allowance");
        const seats = await seatsInUse(tx, config);
        if (quantity < seats || quantity > limit)
          throw conflict(
            "billing_seats",
            "Check active members, pending invitations and the seat limit",
          );
        const id = randomUUID();
        const expires = new Date(Date.now() + 60 * 60 * 1000);
        const price = billing.price[billingInterval];
        await tx.query(
          `UPDATE cloud_settings SET stripe_account=$1, stripe_order=$2, stripe_price=$3,
        stripe_quantity=$4, stripe_checkout_expires=$5, stripe_status='checkout',stripe_checkout=NULL,
        stripe_trial=$6,billing_interval=$7,stripe_grace_until=NULL,stripe_paid_until=NULL,stripe_subscription=NULL,stripe_cancel_at_end=false,revision=revision+1 WHERE id`,
          [settings.account, id, price, quantity, expires, trial, billingInterval],
        );
        await saveOrder(tx, {
          id,
          actor: actor.id,
          quantity,
          billingInterval,
          trial,
          sandbox: !settings.live,
        });
        await audit(tx, req, "cloud.checkout.start", target, {
          order: id,
          quantity,
          billingInterval,
          trial,
          version: LEGAL_VERSION,
        });
        return {
          id,
          price,
          quantity,
          trial,
          expires,
          customer: state.stripe_customer,
          session: null,
        };
      });
      const checkout = await billing.checkout(order, order.session);
      const result = await db.query(
        `UPDATE cloud_settings SET stripe_checkout=$1 WHERE id
        AND stripe_order=$2 AND stripe_status='checkout' AND (stripe_checkout IS NULL OR stripe_checkout=$1)`,
        [checkout.id, order.id],
      );
      if (!result.rowCount) throw conflict("checkout_closed", "This order has closed");
      reply.header("Cache-Control", "no-store");
      return { url: checkout.url };
    },
  );

  app.post(
    "/api/cloud/checkout/discard",
    { schema: { body: CheckoutRequest }, config: limits },
    async (req, reply) => {
      admin(req);
      await withTx(db, async (tx) => {
        const state = await billingState(tx, shared?.workspace);
        if (
          !sameAccount(state) ||
          state.stripe_status !== "checkout" ||
          !state.stripe_order ||
          state.revision !== req.body.revision ||
          state.stripe_quantity !== req.body.quantity ||
          state.billing_interval !== req.body.billingInterval
        )
          throw conflict("checkout_changed", "Refresh Billing to review the current order");
        // A session that never committed its ID was never given to any browser.
        if (state.stripe_checkout) await billing.discard(state.stripe_order, state.stripe_checkout);
        const closed = await tx.query(
          `UPDATE cloud_settings SET stripe_status='expired', revision=revision+1
             WHERE id AND stripe_order=$1 AND stripe_status='checkout'
             AND stripe_checkout IS NOT DISTINCT FROM $2`,
          [state.stripe_order, state.stripe_checkout],
        );
        if (!closed.rowCount)
          throw conflict("checkout_changed", "Refresh Billing to review the current order");
        await audit(tx, req, "cloud.checkout.discard", target);
      });
      return reply.code(204).send();
    },
  );

  app.post(
    "/api/cloud/portal",
    { schema: { body: BillingAction, response: { 200: BillingLink } }, config: limits },
    async (req, reply) => {
      admin(req);
      const state = await loadCloudState(db);
      if (!state.stripe_customer || state.stripe_account !== settings.account)
        throw conflict("no_customer", "No Stripe customer is connected");
      const link = await billing.portal(state.stripe_customer);
      await audit(db, req, "cloud.portal.open", target);
      reply.header("Cache-Control", "no-store");
      return link;
    },
  );

  // The return URL and the event payload never establish access. Both paths
  // read the current subscription using the same workspace lock and checks.
  async function reconcile(tx: Tx, state: CloudState, ip: string, reason: string) {
    const current = await billing.snapshot(state);
    if (current.status === "checkout") {
      if (reason.startsWith("checkout.session."))
        throw new HttpError(503, "checkout_pending", "Checkout is still open");
      return;
    }
    const inTrial = current.status === "trialing";
    if (
      inTrial &&
      (!current.trialStart ||
        !current.trialEnd ||
        state.stripe_paid_until ||
        (state.trial_started_at &&
          current.trialStart.getTime() !== state.trial_started_at.getTime()) ||
        (state.trial_ends_at && current.trialEnd > state.trial_ends_at))
    )
      throw conflict("trial_changed", "Review the original trial in Stripe");
    // A failed first charge has no paid period. Retries and repeated events
    // must never move a renewal deadline forward.
    const lastPaid =
      current.until ??
      (["past_due", "pending"].includes(current.status) ? state.stripe_paid_until : null);
    const grace =
      current.renewalFailed && lastPaid ? new Date(lastPaid.getTime() + 7 * 86400000) : null;
    await tx.query(
      `UPDATE cloud_settings SET stripe_status=$1,stripe_paid_until=$2,
       stripe_cancel_at_end=$3,stripe_customer=COALESCE(stripe_customer,$4),
       stripe_subscription=COALESCE(stripe_subscription,$5),revision=revision+1,
       trial_started_at=COALESCE(trial_started_at,$6),
       trial_ends_at=COALESCE($7,trial_ends_at),stripe_grace_until=$8
       WHERE id AND stripe_order=$9`,
      [
        current.status,
        lastPaid,
        current.cancelAtEnd ?? false,
        current.customer ?? null,
        current.subscription ?? null,
        current.trialStart ?? null,
        current.trialEnd ?? null,
        grace,
        state.stripe_order,
      ],
    );
    await audit(tx, { ip }, "cloud.subscription.sync", target, {
      status: current.status,
      event: reason,
    });
  }

  app.post(
    "/api/cloud/billing/sync",
    { schema: { body: BillingAction }, config: limits },
    async (req, reply) => {
      admin(req);
      await withTx(db, async (tx) => {
        const state = await billingState(tx, shared?.workspace);
        if (state.stripe_account === settings.account && state.stripe_checkout && orderOpen(state))
          await reconcile(tx, state, req.ip, "admin.refresh");
      });
      return reply.code(204).send();
    },
  );

  app.get("/api/cloud/billing/order", { config: limits }, async (req, reply) => {
    admin(req);
    const { rows } = await db.query<{ receipt: string; accepted_at: Date }>(
      `SELECT o.receipt,o.accepted_at FROM billing_orders o
       JOIN cloud_settings c ON c.stripe_order=o.id WHERE c.id AND c.stripe_account=$1`,
      [settings.account],
    );
    const row = rows[0];
    if (!row) throw notFound("Order");
    return reply
      .type("text/plain; charset=utf-8")
      .header("Cache-Control", "no-store")
      .header("Content-Disposition", 'attachment; filename="marscal-team-order.txt"')
      .send(`Accepted at ${row.accepted_at.toISOString()}\n${row.receipt}`);
  });

  // Encapsulate the binary parser so every other endpoint keeps Fastify's
  // strict JSON parsing. The signature covers the exact bytes Stripe sent.
  await app.register(async (scope) => {
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, buffer, done) =>
      done(null, buffer),
    );
    scope.post("/api/cloud/stripe/webhook", { schema: { hide: true } }, async (req, reply) => {
      const signature = req.headers["stripe-signature"];
      const event = billing.verify(
        req.body as Buffer,
        typeof signature === "string" ? signature : undefined,
      );
      const sync = async (tx: Tx) => {
        const state = await billingState(tx, shared?.workspace);
        if (
          state.stripe_account !== settings.account ||
          !orderOpen(state) ||
          !concernsOrder(event, state)
        )
          return;
        const inserted = await tx.query(
          "INSERT INTO stripe_events(id) VALUES ($1) ON CONFLICT DO NOTHING",
          [event.id],
        );
        if (!inserted.rowCount) return;
        await reconcile(tx, state, req.ip, event.type);
      };
      if (!shared) await withTx(db, sync);
      else {
        // Only identifiers this service stored select an organisation. Metadata, which
        // anyone with access to the Stripe account can edit, never does.
        const binding = eventBinding(event);
        const id = binding && (await shared.resolve(binding.kind, binding.id));
        if (id) await shared.run(id, () => withTx(shared, sync));
      }
      return reply.code(204).send();
    });
  });
}
