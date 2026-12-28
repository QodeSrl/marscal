import { CloudBilling, CloudOverview } from "@marscal/contracts";
import type { AppDeps, TypedApp } from "../app.js";
import { requireAdmin } from "../auth/guard.js";
import {
  ANNUAL_CENTS,
  activeMembers,
  cloudAccess,
  cloudPrice,
  loadCloudState,
  MONTHLY_CENTS,
  memberLimit,
  orderOpen,
  seatsInUse,
  TRIAL_MEMBERS,
} from "../cloud.js";
import { withTx } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { conflict, forbidden, notFound } from "../lib/errors.js";

export async function cloudRoutes(app: TypedApp, { db, config }: AppDeps) {
  const enabled = () => {
    if (!config.cloud) throw notFound("Cloud plan management");
  };
  async function overview(): Promise<CloudOverview> {
    const state = await loadCloudState(db);
    const access = cloudAccess(config, state);
    const members = await activeMembers(db, config);
    const seats = await seatsInUse(db, config);
    const quantity = config.cloud?.stripe && orderOpen(state) ? state.stripe_quantity : null;
    const stripe = config.cloud?.stripe;
    const checkoutEnabled =
      !!stripe &&
      (stripe.checkoutEnabled ?? !stripe.live) &&
      (!state.stripe_account || state.stripe_account === stripe.account);
    const orderAvailable =
      !!stripe &&
      !!state.stripe_order &&
      !!(await db.query("SELECT 1 FROM billing_orders WHERE id=$1", [state.stripe_order])).rowCount;
    return {
      deployment: config.cloud ? "cloud" : "self_hosted",
      ...access,
      memberLimit: memberLimit(config, state),
      billingInterval: state.billing_interval,
      trialEndsAt: state.trial_ends_at?.toISOString() ?? null,
      canStartTrial:
        checkoutEnabled &&
        !state.trial_started_at &&
        !state.stripe_customer &&
        !orderOpen(state) &&
        access.status !== "team",
      revision: state.revision,
      members: members.map((u) => ({
        ...u,
        bookable: !config.cloud || access.teamFeatures || u.id === state.personal_host_id,
      })),
      memberCount: members.length,
      pendingInvitations: seats - members.length,
      monthlyUnitCents: MONTHLY_CENTS,
      annualUnitCents: ANNUAL_CENTS,
      totalCents: cloudPrice(
        quantity ?? (config.cloud?.stripe ? seats : members.length),
        state.billing_interval,
      ),
      currency: "EUR",
      paymentsConnected: !!config.cloud?.stripe,
      ...(config.cloud?.stripe
        ? {
            payments: {
              test: !config.cloud.stripe.live,
              status: state.stripe_status,
              quantity,
              checkoutEnabled,
              trialMaxQuantity: Math.min(config.cloud.hostLimit, TRIAL_MEMBERS),
              trial: !!quantity && state.stripe_trial,
              graceUntil: state.stripe_grace_until?.toISOString() ?? null,
              orderAvailable,
              maxQuantity: config.cloud.hostLimit,
              paidUntil: state.stripe_paid_until?.toISOString() ?? null,
              cancelAtEnd: state.stripe_cancel_at_end,
              portalAvailable: !!state.stripe_customer,
            },
          }
        : {}),
    };
  }
  app.get("/api/cloud", { schema: { response: { 200: CloudOverview } } }, async (req) => {
    requireAdmin(req);
    return overview();
  });
  // Older clients must not open a trial without going through Checkout.
  app.post("/api/cloud/trial", async (req) => {
    enabled();
    if (requireAdmin(req).viaApiKey) throw forbidden("Start the trial from the web app");
    throw conflict("trial_unavailable", "Review Team and add a card in Billing");
  });
  app.put(
    "/api/cloud/billing",
    { schema: { body: CloudBilling, response: { 200: CloudOverview } } },
    async (req) => {
      enabled();
      const actor = requireAdmin(req);
      if (actor.viaApiKey) throw forbidden("Change the billing preference from the web app");
      await withTx(db, async (tx) => {
        const state = await loadCloudState(tx, "UPDATE");
        if (state.billing_interval === req.body.billingInterval) return;
        if (orderOpen(state))
          throw conflict("billing_in_progress", "An order already uses this billing period");
        await tx.query(
          "UPDATE cloud_settings SET billing_interval = $1, revision = revision + 1 WHERE id = true",
          [req.body.billingInterval],
        );
        await audit(
          tx,
          req,
          "cloud.billing.update",
          { type: "cloud", id: "instance" },
          { billingInterval: req.body.billingInterval },
        );
      });
      return overview();
    },
  );
}
