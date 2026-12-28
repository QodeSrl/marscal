import { IsoDateTime, Nullable, UserSummary } from "./common.js";
import { type Static, T } from "./typebox.js";

export const BillingInterval = T.Union([T.Literal("month"), T.Literal("year")]);
export type BillingInterval = Static<typeof BillingInterval>;
export const PaymentStatus = T.Union([
  T.Literal("checkout"),
  T.Literal("pending"),
  T.Literal("trialing"),
  T.Literal("active"),
  T.Literal("past_due"),
  T.Literal("canceled"),
  T.Literal("expired"),
]);
export type PaymentStatus = Static<typeof PaymentStatus>;
export const CheckoutRequest = T.Object(
  {
    billingInterval: BillingInterval,
    revision: T.Integer({ minimum: 0 }),
    quantity: T.Integer({ minimum: 1, maximum: 1000 }),
    trial: T.Optional(T.Boolean()),
    acceptance: T.Optional(
      T.Object(
        {
          version: T.String({ maxLength: 20 }),
          business: T.Literal(true),
          authority: T.Literal(true),
          terms: T.Literal(true),
          dpa: T.Literal(true),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type CheckoutRequest = Static<typeof CheckoutRequest>;
export const BillingLink = T.Object({ url: T.String() });
export type BillingLink = Static<typeof BillingLink>;
export const BillingAction = T.Object({}, { additionalProperties: false });

export const CloudOverview = T.Object({
  deployment: T.Union([T.Literal("self_hosted"), T.Literal("cloud")]),
  status: T.Union([
    T.Literal("personal"),
    T.Literal("trial"),
    T.Literal("team"),
    T.Literal("expired"),
  ]),
  billingInterval: BillingInterval,
  trialEndsAt: Nullable(IsoDateTime),
  canStartTrial: T.Boolean(),
  teamFeatures: T.Boolean(),
  /** MARSCAL_CLOUD_HOST_LIMIT: active members plus pending invitations may not exceed it. */
  memberLimit: Nullable(T.Integer()),
  revision: T.Integer(),
  /** Every active member is bookable on Team; Personal books only the retained host. */
  members: T.Array(T.Intersect([UserSummary, T.Object({ bookable: T.Boolean() })])),
  memberCount: T.Integer(),
  pendingInvitations: T.Integer(),
  monthlyUnitCents: T.Integer(),
  annualUnitCents: T.Integer(),
  totalCents: T.Integer(),
  currency: T.Literal("EUR"),
  paymentsConnected: T.Boolean(),
  /** Present when Stripe is connected. */
  payments: T.Optional(
    T.Object({
      /** Stripe sandbox: no real money moves. */
      test: T.Boolean(),
      status: Nullable(PaymentStatus),
      quantity: Nullable(T.Integer()),
      maxQuantity: T.Integer(),
      trialMaxQuantity: T.Integer(),
      checkoutEnabled: T.Boolean(),
      orderAvailable: T.Boolean(),
      trial: T.Boolean(),
      graceUntil: Nullable(IsoDateTime),
      paidUntil: Nullable(IsoDateTime),
      cancelAtEnd: T.Boolean(),
      portalAvailable: T.Boolean(),
    }),
  ),
});
export type CloudOverview = Static<typeof CloudOverview>;
export const CloudBilling = T.Object(
  { billingInterval: BillingInterval },
  { additionalProperties: false },
);
export type CloudBilling = Static<typeof CloudBilling>;
