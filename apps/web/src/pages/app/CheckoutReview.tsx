import {
  type BillingInterval,
  type CheckoutRequest,
  type CloudOverview,
  LEGAL_VERSION,
} from "@marscal/contracts";
import { useId, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  ErrorNote,
  IconButton,
  Input,
  Segmented,
} from "../../components/ui";
import { plural, useT } from "../../i18n";

interface Props {
  plan: CloudOverview;
  payments: NonNullable<CloudOverview["payments"]>;
  minimum: number;
  money: (cents: number) => string;
  busy: boolean;
  error: unknown;
  clearError: () => void;
  onClose: () => void;
  onCheckout: (request: CheckoutRequest) => void;
}

export function CheckoutReview({
  plan,
  payments,
  minimum,
  money,
  busy,
  error,
  clearError,
  onClose,
  onCheckout,
}: Props) {
  const t = useT();
  const seatsId = useId();
  const hintId = useId();
  const resume = payments.status === "checkout";
  const [interval, setInterval] = useState(plan.billingInterval);
  const [seats, setSeats] = useState(String(payments.quantity ?? minimum));
  // A new order only reaches review after an explicit trial or paid choice.
  const [trial, setTrial] = useState<boolean | null>(resume ? payments.trial : null);
  const [accepted, setAccepted] = useState(false);
  const quantity = Number(seats);
  const valid =
    Number.isSafeInteger(quantity) && quantity >= minimum && quantity <= payments.maxQuantity;
  const offerTrial = plan.canStartTrial && quantity <= payments.trialMaxQuantity;
  const unit = interval === "year" ? plan.annualUnitCents : plan.monthlyUnitCents;
  const saving = plan.monthlyUnitCents * 12 - plan.annualUnitCents;
  const total = money(unit * quantity);
  const summary = valid && (
    <div className="upgrade-total">
      <div>
        <strong>{plural(t, "billing.reserved", quantity, { unit: money(unit) })}</strong>
        <p className="small muted">{t("billing.beforeTax")}</p>
      </div>
      <strong>{t(interval === "year" ? "billing.perYear" : "billing.perMonth", { total })}</strong>
    </div>
  );

  function choose(withTrial: boolean | null) {
    clearError();
    setAccepted(false);
    setTrial(withTrial);
  }

  if (trial === null) {
    return (
      <Dialog
        key="configure"
        title={t("nav.upgradeTeam")}
        description={t("billing.teamIncludes")}
        onClose={onClose}
        footer={
          <>
            {offerTrial && (
              <Button variant="ghost" disabled={!valid} onClick={() => choose(false)}>
                {t("billing.startNow")}
              </Button>
            )}
            <Button
              variant="primary"
              iconEnd="arrowRight"
              disabled={!valid}
              onClick={() => choose(offerTrial)}
            >
              {t(offerTrial ? "billing.startTrial" : "billing.reviewOrder")}
            </Button>
          </>
        }
      >
        <div className="stack-lg">
          <ErrorNote error={error} />
          <div className="stack-sm">
            <Segmented<BillingInterval>
              className="upgrade-interval"
              label={t("billing.cycle")}
              value={interval}
              onChange={setInterval}
              options={[
                { value: "month", label: t("billing.monthly") },
                { value: "year", label: t("billing.yearly") },
              ]}
            />
            <p className="small">
              {t(interval === "year" ? "billing.yearRate" : "billing.monthRate", {
                price: money(unit),
              })}
              {saving > 0 && (
                <span className="upgrade-saving">
                  {" "}
                  {t("billing.save", { amount: money(saving) })}
                </span>
              )}
            </p>
          </div>
          <div className="upgrade-seats">
            <div>
              <label htmlFor={seatsId} className="strong">
                {t("billing.seats")}
              </label>
              <p id={hintId} className={valid ? "small muted" : "small upgrade-invalid"}>
                {valid
                  ? t("billing.seatHint", { count: minimum })
                  : t("billing.seatRange", { min: minimum, max: payments.maxQuantity })}
              </p>
            </div>
            <div className="upgrade-stepper">
              <IconButton
                icon="minus"
                label={t("billing.removeSeat")}
                disabled={!valid || quantity <= minimum}
                onClick={() => setSeats(String(quantity - 1))}
              />
              <Input
                id={seatsId}
                aria-describedby={hintId}
                type="number"
                inputMode="numeric"
                step={1}
                min={minimum}
                max={payments.maxQuantity}
                value={seats}
                onChange={(e) => setSeats(e.target.value)}
                invalid={!valid}
              />
              <IconButton
                icon="plus"
                label={t("billing.addSeat")}
                disabled={!valid || quantity >= payments.maxQuantity}
                onClick={() => setSeats(String(quantity + 1))}
              />
            </div>
          </div>
          <div aria-live="polite">
            {summary}
            {valid && plan.canStartTrial && (
              <p className="upgrade-trial small">
                {offerTrial
                  ? t("billing.trialTerms")
                  : t("billing.trialLimit", { count: payments.trialMaxQuantity })}
              </p>
            )}
          </div>
        </div>
      </Dialog>
    );
  }

  function checkout() {
    if (!valid || trial === null || !accepted || busy) return;
    onCheckout({
      revision: plan.revision,
      billingInterval: interval,
      quantity,
      trial,
      acceptance: {
        version: LEGAL_VERSION,
        business: accepted,
        authority: accepted,
        terms: accepted,
        dpa: accepted,
      },
    });
  }

  const document = (page: "terms" | "dpa" | "privacy") => (
    <a href={`https://marscal.io/${page}/`} target="_blank" rel="noopener noreferrer" hrefLang="en">
      {t(page === "terms" ? "login.signup.document" : `login.signup.${page}`)}
      <span className="sr-only"> ({t("legal.english")})</span>
    </a>
  );

  return (
    <Dialog
      key="review"
      title={t("billing.order")}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          {!resume && (
            <Button variant="ghost" disabled={busy} onClick={() => choose(null)}>
              {t("action.back")}
            </Button>
          )}
          <Button
            variant="primary"
            iconEnd="arrowRight"
            loading={busy}
            disabled={!valid || !accepted}
            onClick={checkout}
          >
            {t(resume ? "billing.resume" : payments.test ? "billing.checkout" : "billing.continue")}
          </Button>
        </>
      }
    >
      <div className="stack-lg">
        <ErrorNote error={error} />
        {payments.test && <Alert tone="neutral">{t("billing.testOnly")}</Alert>}
        {summary}
        <div className="stack-sm">
          <p className="strong">{t(trial ? "billing.trialTerms" : "billing.payNow")}</p>
          <p>{t("billing.renewal", { interval: t(`plan.${interval}`) })}</p>
          <p className="small muted">{t("billing.graceTerms")}</p>
          <p className="small muted">
            {t("billing.orderDetails")} {t("billing.privacy")} {document("privacy")}.
          </p>
        </div>
        <Checkbox
          label={
            <>
              {t("billing.acceptOrder")} {document("terms")}
              {t("billing.andDpa")}
              {document("dpa")}
              {t("billing.autoRenew")}
            </>
          }
          checked={accepted}
          onChange={setAccepted}
          disabled={busy}
        />
      </div>
    </Dialog>
  );
}
