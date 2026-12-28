import { type CheckoutRequest, type CloudOverview, LEGAL_VERSION } from "@marscal/contracts";
import { useState } from "react";
import { Button, Card, Checkbox, Radio } from "../../components/ui";
import { useT } from "../../i18n";

type Payments = NonNullable<CloudOverview["payments"]>;
type Order = Pick<CheckoutRequest, "billingInterval" | "quantity" | "revision">;

export function CheckoutReview({
  order,
  payments,
  canStartTrial,
  price,
  busy,
  onCheckout,
}: {
  order: Order;
  payments: Payments;
  canStartTrial: boolean;
  price: string;
  busy: boolean;
  onCheckout: (request: CheckoutRequest) => void;
}) {
  const t = useT();
  const resume = payments.status === "checkout";
  const offerTrial = !resume && canStartTrial;
  const overLimit = order.quantity > payments.trialMaxQuantity;
  const [choice, setChoice] = useState<boolean | null>(null);
  const trial = resume ? payments.trial : offerTrial ? choice : false;
  const [business, setBusiness] = useState(false);
  const [authority, setAuthority] = useState(false);
  const [terms, setTerms] = useState(false);
  const [dpa, setDpa] = useState(false);
  const ready = trial !== null && !(trial && overLimit);
  const accepted = business && authority && terms && dpa;

  function choose(withTrial: boolean) {
    setChoice(withTrial);
    setTerms(false);
    setDpa(false);
  }

  function checkout() {
    if (!ready || !accepted || busy) return;
    onCheckout({
      ...order,
      trial,
      acceptance: { version: LEGAL_VERSION, business, authority, terms, dpa },
    });
  }

  const document = (page: "terms" | "dpa" | "privacy") => (
    <a href={`https://marscal.io/${page}/`} target="_blank" rel="noopener noreferrer" hrefLang="en">
      {t(page === "terms" ? "login.signup.document" : `login.signup.${page}`)}
      <span className="sr-only"> ({t("legal.english")})</span>
    </a>
  );

  return (
    <Card title={t("billing.order")} description={price}>
      <div className="stack-lg">
        {offerTrial ? (
          <div className="stack">
            <Radio
              name="team-start"
              checked={trial === true}
              onChange={() => choose(true)}
              disabled={busy || overLimit}
              label={t("billing.startTrial")}
              description={
                overLimit
                  ? t("billing.trialLimit", { count: payments.trialMaxQuantity })
                  : t("billing.trialTerms")
              }
            />
            <Radio
              name="team-start"
              checked={trial === false}
              onChange={() => choose(false)}
              disabled={busy}
              label={t("billing.startNow")}
              description={t("billing.payNow")}
            />
          </div>
        ) : (
          <p className="strong">{t(trial ? "billing.trialTerms" : "billing.payNow")}</p>
        )}
        <div className="stack-sm">
          <p>{t("billing.renewal", { interval: t(`plan.${order.billingInterval}`) })}</p>
          <p className="small muted">{t("billing.graceTerms")}</p>
          <p className="small muted">
            {t("billing.orderDetails")} {t("billing.privacy")} {document("privacy")}.
          </p>
        </div>
        <div className="stack">
          <Checkbox
            label={t("billing.business")}
            checked={business}
            onChange={setBusiness}
            disabled={busy || !ready}
          />
          <Checkbox
            label={t("billing.authority")}
            checked={authority}
            onChange={setAuthority}
            disabled={busy || !ready}
          />
          <Checkbox
            label={
              <>
                {t("billing.acceptTerms")} {document("terms")}.
              </>
            }
            checked={terms}
            onChange={setTerms}
            disabled={busy || !ready}
          />
          <Checkbox
            label={
              <>
                {t("billing.acceptDpa")} {document("dpa")}.
              </>
            }
            checked={dpa}
            onChange={setDpa}
            disabled={busy || !ready}
          />
        </div>
        <div className="row">
          <Button
            variant="primary"
            loading={busy}
            disabled={!ready || !accepted}
            onClick={checkout}
          >
            {t(
              resume
                ? "billing.resume"
                : payments.test
                  ? "billing.checkout"
                  : trial
                    ? "billing.startWithCard"
                    : "billing.subscribe",
            )}
          </Button>
        </div>
      </div>
    </Card>
  );
}
