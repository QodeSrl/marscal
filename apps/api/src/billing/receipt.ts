import { type BillingInterval, LEGAL_VERSION } from "@marscal/contracts";
import legal from "../../../landing/src/legal.json" with { type: "json" };
import { cloudPrice } from "../cloud.js";
import type { Tx } from "../db/pool.js";

// Keep the actual wording with the order. The public website can change later.
const documents = legal.documents
  .filter((d) => d.slug === "terms" || d.slug === "dpa")
  .map((d) =>
    [
      d.title,
      d.summary,
      ...d.sections.map((s) => {
        const table = "table" in s ? s.table : undefined;
        return [
          s.title,
          ...(s.paragraphs ?? []),
          ...(("items" in s ? s.items : undefined) ?? []).map((item) => `* ${item}`),
          ...(table
            ? [
                table.caption,
                table.headers.join(" | "),
                ...table.rows.map((row) => row.join(" | ")),
              ]
            : []),
        ]
          .filter(Boolean)
          .join("\n\n");
      }),
    ].join("\n\n"),
  )
  .join("\n\n");

export async function saveOrder(
  tx: Tx,
  order: {
    id: string;
    actor: string;
    quantity: number;
    billingInterval: BillingInterval;
    trial: boolean;
    sandbox: boolean;
  },
) {
  if (legal.version !== LEGAL_VERSION || !documents)
    throw new Error("The checkout documents must match the published legal version");
  const amount = cloudPrice(order.quantity, order.billingInterval);
  const receipt = [
    order.sandbox ? "Marscal Team test order. No real payment." : "Marscal Team order",
    `Order reference: ${order.id}`,
    `Seats: ${order.quantity}`,
    "Subtotal: EUR " +
      (amount / 100).toFixed(2) +
      " per " +
      order.billingInterval +
      ", plus applicable taxes shown in Stripe Checkout.",
    order.trial
      ? "A card is required. After a 14 day trial, the first payment is automatic unless you cancel before the trial ends."
      : "The first payment is due when you complete checkout.",
    "The subscription renews automatically. Cancel in the Stripe portal from Billing before the next charge.",
    "The administrator confirmed authority to order for business purposes and accepted the order, terms and data processing agreement.",
    `Document version: ${LEGAL_VERSION}`,
    "This records the order presented for checkout. Check Billing for subscription status and Stripe for invoices.",
    "",
    documents,
  ].join("\n");
  await tx.query(
    `INSERT INTO billing_orders
     (id, accepted_by, legal_version, seat_count, billing_interval, subtotal_cents, trial, receipt)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      order.id,
      order.actor,
      LEGAL_VERSION,
      order.quantity,
      order.billingInterval,
      amount,
      order.trial,
      receipt,
    ],
  );
}
