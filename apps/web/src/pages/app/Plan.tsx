import type { BillingInterval, CheckoutRequest } from "@marscal/contracts";
import { DateTime } from "luxon";
import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { api } from "../../api";
import { Icon } from "../../components/icons";
import {
  Alert,
  Badge,
  Button,
  buttonClass,
  Card,
  ErrorNote,
  KeyValue,
  Segmented,
  Skeleton,
  StatusDot,
  useAction,
  useConfirm,
  useLoad,
  useToast,
} from "../../components/ui";
import { plural, useT } from "../../i18n";
import { useMe, useSession } from "../../session";
import { CheckoutReview } from "./CheckoutReview";
import { CompanyBillingCard } from "./Company";
import "../../components/organisation.css";
import "./upgrade.css";

/** Organisation › Billing (cloud only): the plan, the billing preference and invoice details. */
export function PlanPage() {
  const me = useMe();
  return me.isAdmin && me.deployment === "cloud" ? (
    <Billing />
  ) : (
    <Navigate to="/app/settings" replace />
  );
}

function Billing() {
  const t = useT();
  const me = useMe();
  const { data, error, setData, reload } = useLoad(() => api.cloud());
  const [preference, setPreference] = useState<BillingInterval>();
  const { refresh } = useSession();
  const [params, setParams] = useSearchParams();
  const [returned, setReturned] = useState(params.get("checkout") === "return");
  const [offerCompanySetup, setOfferCompanySetup] = useState(returned);
  const action = useAction();
  const confirm = useConfirm();
  const toast = useToast();

  const awaitingPayment =
    data?.payments?.status === "pending" || (data?.payments?.status === "checkout" && returned);
  // Allow time for the webhook. Only a manual refresh requests a Stripe read.
  useEffect(() => {
    if (!awaitingPayment || action.busy) return;
    let stopped = false;
    const timer = window.setTimeout(async () => {
      try {
        const latest = await api.cloud();
        if (!stopped) setData(latest);
      } catch {
        // The visible refresh action can retry after a transient failure.
      }
    }, 5000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [awaitingPayment, action.busy, setData]);

  // Refresh the navigation only if the latest order changed upgrade availability.
  const available =
    data &&
    !!data.payments?.checkoutEnabled &&
    data.status !== "team" &&
    data.payments.quantity === null &&
    !awaitingPayment;
  useEffect(() => {
    if (
      available !== undefined &&
      me.canUpgradeTeam !== undefined &&
      available !== me.canUpgradeTeam
    )
      void refresh().catch(() => {});
  }, [available, me.canUpgradeTeam, refresh]);

  if (error && !data)
    return (
      <div className="org-billing">
        <ErrorNote title={t("billing.loadError")} error={error} onRetry={() => void reload()} />
      </div>
    );
  if (!data) return <BillingSkeleton />;

  const plan = data;
  const payments = plan.payments;
  const locked = payments?.quantity != null;
  const interval = payments ? plan.billingInterval : (preference ?? plan.billingInterval);
  const minimum = Math.max(1, plan.memberCount + plan.pendingInvitations);
  const quantity = payments?.quantity ?? plan.memberCount;
  const included = plan.status === "team" && !locked;
  const showPricing = !included && (locked || !payments);
  const order = { revision: plan.revision, billingInterval: plan.billingInterval, quantity };
  const unit = interval === "year" ? plan.annualUnitCents : plan.monthlyUnitCents;
  const money = (cents: number) =>
    new Intl.NumberFormat("en", {
      style: "currency",
      currency: plan.currency,
      maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100);
  const price = t(interval === "year" ? "billing.yearTotal" : "billing.monthTotal", {
    count: quantity,
    unit: money(unit),
    total: money(quantity * unit),
  });
  const date = (iso: string) =>
    DateTime.fromISO(iso, { zone: me.timezone }).toFormat("d LLLL yyyy, HH:mm ZZZZ");
  const resume = payments?.status === "checkout" && !awaitingPayment;
  const newOrder = !!payments && available;
  const canResume =
    resume &&
    payments.checkoutEnabled &&
    payments.orderAvailable &&
    locked &&
    quantity >= minimum &&
    quantity <= payments.maxQuantity;
  const reviewing =
    params.get("upgrade") === "1" && (canResume || (newOrder && minimum <= payments.maxQuantity));

  function showUpgrade(open: boolean) {
    const next = new URLSearchParams(params);
    next.delete("checkout");
    if (open) next.set("upgrade", "1");
    else next.delete("upgrade");
    setParams(next, { replace: true });
    action.setError(undefined);
  }

  async function changeInterval() {
    const saved = await action.run(async () => {
      if (
        !(await confirm({
          title: t("billing.reviewTitle"),
          message: t("plan.review", {
            total: money(quantity * unit),
            interval: t(`plan.${interval}`),
          }),
          confirmLabel: t("action.save"),
          danger: false,
        }))
      )
        return null;
      return api.updateCloudBilling({ billingInterval: interval });
    });
    if (saved) {
      setPreference(undefined);
      setData(saved);
      toast(t("billing.saved"), "success");
    }
  }

  async function openStripe(request?: CheckoutRequest) {
    const link = await action.run(async () => {
      try {
        return await (request ? api.checkout(request) : api.billingPortal());
      } catch (error) {
        // A checkout failure may still leave a resumable order. Keep the dialog
        // busy until Billing knows which choices the server has locked.
        await reload();
        throw error;
      }
    });
    if (link) window.location.assign(link.url);
  }

  async function discard() {
    if (
      !(await confirm({
        title: t("billing.discard"),
        message: t("billing.discardNote"),
        confirmLabel: t("billing.discard"),
        danger: false,
      }))
    )
      return;
    await action.run(() => api.discardCheckout(order));
    await reload();
  }

  async function sync() {
    await action.run(async () => {
      await api.syncBilling();
      await reload();
      setReturned(false);
    });
  }

  return (
    <div className="org-billing">
      <ErrorNote error={error} onRetry={() => void reload()} />
      {!reviewing && <ErrorNote error={action.error} />}
      {payments?.test && <Alert tone="neutral">{t("billing.testOnly")}</Alert>}
      {offerCompanySetup &&
        plan.teamFeatures &&
        (payments?.status === "trialing" || payments?.status === "active") && (
          <Alert
            tone="success"
            action={
              <span className="row-nowrap">
                <Link className={buttonClass({ size: "sm" })} to="/app/company">
                  {t("organisation.profile")}
                </Link>
                <Button size="sm" variant="ghost" onClick={() => setOfferCompanySetup(false)}>
                  {t("overview.setup.later")}
                </Button>
              </span>
            }
          >
            {t("billing.companySetup")}
          </Alert>
        )}
      {plan.status === "expired" && <Alert tone="warning">{t("plan.expired")}</Alert>}

      {newOrder &&
        (minimum > payments.maxQuantity ? (
          <Alert tone="warning">
            {t("billing.seatLimitReached", { max: payments.maxQuantity })}
          </Alert>
        ) : (
          <section className="upgrade-team" aria-label={t("nav.upgradeTeam")}>
            <div className="upgrade-offer">
              <span className="overline">
                <Icon name="users" size={16} />
                {t("billing.team")}
              </span>
              <h2>{t("billing.teamHeading")}</h2>
              <p>{t("billing.teamBenefits")}</p>
            </div>
            <div className="upgrade-action">
              <p>
                <strong>{money(plan.monthlyUnitCents)}</strong> {t("billing.perMemberMonth")}
              </p>
              <p className="small">
                {t("billing.orYearly", { price: money(plan.annualUnitCents) })}
              </p>
              <Button
                iconEnd="arrowRight"
                size="lg"
                onClick={() => showUpgrade(true)}
                disabled={action.busy}
              >
                {t("nav.upgradeTeam")}
              </Button>
              {plan.canStartTrial && minimum <= payments.trialMaxQuantity && (
                <span className="small">{t("billing.trialAvailable")}</span>
              )}
            </div>
          </section>
        ))}

      <section
        className={`card org-plan${showPricing ? "" : " org-plan-current"}`}
        aria-label={t("billing.summary")}
      >
        <div className="org-plan-main">
          <span className="overline">{t("billing.currentPlan")}</span>
          <div className="org-plan-title">
            <h2>{t(`plan.status.${plan.status}`)}</h2>
            {plan.teamFeatures && (
              <StatusDot tone="success">
                {t(included ? "billing.included" : "billing.active")}
              </StatusDot>
            )}
          </div>
          <p className="muted">
            {t(plan.teamFeatures ? "billing.teamIncludes" : "plan.freePersonal")}
          </p>
          <KeyValue
            items={[
              {
                label: t("billing.membersLabel"),
                value: (
                  <span className="org-plan-fact">
                    <span className="figure" title={plural(t, "billing.member", plan.memberCount)}>
                      {plan.memberCount}
                    </span>
                    {plan.memberLimit !== null && (
                      <span className="muted small">
                        {t("billing.memberLimit", { count: plan.memberLimit })}
                      </span>
                    )}
                    <Link to="/app/members">{t("billing.manageMembers")}</Link>
                  </span>
                ),
              },
              ...(plan.trialEndsAt && plan.status === "trial"
                ? [
                    {
                      label: t("billing.trialEndsLabel"),
                      value: <span className="figure">{date(plan.trialEndsAt)}</span>,
                    },
                  ]
                : []),
              ...(showPricing
                ? [
                    {
                      label: t("billing.preferenceLabel"),
                      value: t(
                        plan.billingInterval === "year" ? "billing.yearly" : "billing.monthly",
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </div>

        {showPricing && (
          <div className="org-plan-price">
            {!locked && (
              <Segmented
                value={interval}
                onChange={setPreference}
                label={t("plan.interval")}
                options={[
                  { value: "month", label: t("billing.monthly"), disabled: action.busy },
                  { value: "year", label: t("billing.yearly"), disabled: action.busy },
                ]}
              />
            )}
            <div className="org-price">
              <span className="org-price-label">{t("billing.teamPriceLabel")}</span>
              <span className="org-price-row">
                <span className="org-price-value">
                  {money(interval === "year" ? unit / 12 : unit)}
                </span>
                <span className="org-price-unit">{t("billing.perMemberMonth")}</span>
              </span>
            </div>
            {(locked || plan.memberCount > 0) && <p className="small muted">{price}</p>}
            {plan.status === "personal" && !locked && (
              <p className="small muted">{t("billing.teamPrice")}</p>
            )}
            {canResume && (
              <Button
                variant="primary"
                iconEnd="arrowRight"
                onClick={() => showUpgrade(true)}
                disabled={action.busy}
              >
                {t("billing.resume")}
              </Button>
            )}
            {resume && (
              <Button disabled={action.busy} onClick={() => void discard()}>
                {t("billing.discard")}
              </Button>
            )}
            {interval !== plan.billingInterval && (
              <Button loading={action.busy} onClick={() => void changeInterval()}>
                {t("billing.saveInterval")}
              </Button>
            )}
          </div>
        )}
      </section>

      {plan.status === "trial" && payments?.status !== "trialing" && (
        <Alert tone="neutral">{t("billing.legacyTrial")}</Alert>
      )}
      {payments && !included && !payments.checkoutEnabled && (!locked || resume) && (
        <Alert tone="neutral">{t("billing.paused")}</Alert>
      )}
      {resume && payments.checkoutEnabled && !payments.orderAvailable && (
        <Alert tone="warning">{t("billing.previousCheckout")}</Alert>
      )}
      {payments && awaitingPayment && <Alert tone="neutral">{t("billing.verifying")}</Alert>}
      {payments?.status === "past_due" && (
        <Alert tone="warning">
          {payments.graceUntil && Date.parse(payments.graceUntil) > Date.now()
            ? t("billing.grace", { date: date(payments.graceUntil) })
            : t("billing.pastDue")}
        </Alert>
      )}
      {payments?.status === "canceled" && <Alert tone="neutral">{t("billing.canceled")}</Alert>}
      {(payments?.status === "active" || payments?.status === "trialing") && !plan.teamFeatures && (
        <Alert tone="warning">{t("billing.verifying")}</Alert>
      )}
      {payments && reviewing && (
        <CheckoutReview
          key={`${plan.revision}:${minimum}:${payments.status}`}
          plan={plan}
          payments={payments}
          minimum={minimum}
          money={money}
          busy={action.busy}
          error={action.error}
          clearError={() => action.setError(undefined)}
          onClose={() => showUpgrade(false)}
          onCheckout={(request) => void openStripe(request)}
        />
      )}

      {(!payments || locked || payments.portalAvailable || payments.orderAvailable) && (
        <div className="grid-2 org-billing-grid">
          <CompanyBillingCard stripe={!!payments} />
          <Card
            title={t("plan.paymentsTitle")}
            description={payments && t("billing.portalDetails")}
            actions={payments?.test ? <Badge>{t("billing.sandbox")}</Badge> : undefined}
            className="org-payments-card"
          >
            {payments ? (
              <div className="stack">
                {payments.status === "trialing" && plan.trialEndsAt && plan.teamFeatures && (
                  <p>
                    {t(payments.cancelAtEnd ? "billing.trialCanceled" : "billing.trialCharge", {
                      date: date(plan.trialEndsAt),
                    })}
                  </p>
                )}
                {payments.status === "active" && payments.paidUntil && plan.teamFeatures && (
                  <p>
                    {t(payments.cancelAtEnd ? "billing.ends" : "billing.paidUntil", {
                      date: date(payments.paidUntil),
                    })}
                  </p>
                )}
                {!payments.portalAvailable && (
                  <p className="small muted">{t("billing.noInvoices")}</p>
                )}
                <div className="row">
                  {payments.portalAvailable && (
                    <Button loading={action.busy} onClick={() => void openStripe()}>
                      {t("billing.manage")}
                    </Button>
                  )}
                  {locked && (
                    <Button icon="refresh" loading={action.busy} onClick={() => void sync()}>
                      {t("billing.refresh")}
                    </Button>
                  )}
                  {payments.orderAvailable && (
                    <a className={buttonClass({})} href={api.billingOrderUrl} download>
                      {t("billing.orderDownload")}
                    </a>
                  )}
                </div>
              </div>
            ) : (
              <p className="small muted">{t("billing.paymentsPending")}</p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function BillingSkeleton() {
  return (
    <div className="org-billing" aria-busy="true">
      <div className="card org-plan">
        <div className="org-plan-main">
          <Skeleton height={12} width={96} />
          <Skeleton height={30} width="45%" />
          <Skeleton height={16} width="70%" />
          <Skeleton height={16} width="55%" />
        </div>
        <div className="org-plan-price">
          <Skeleton height={32} width={180} radius={8} />
          <Skeleton height={40} width={160} />
        </div>
      </div>
      <div className="grid-2 org-billing-grid">
        <Skeleton height={160} radius={12} />
        <Skeleton height={160} radius={12} />
      </div>
    </div>
  );
}
