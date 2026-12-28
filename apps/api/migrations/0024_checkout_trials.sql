-- Keep existing cardless trials intact. An order can request a Stripe trial,
-- but the trial timestamps come only from the verified subscription.
ALTER TABLE cloud_settings
  ADD COLUMN stripe_trial boolean NOT NULL DEFAULT false,
  ADD COLUMN stripe_grace_until timestamptz,
  DROP CONSTRAINT cloud_settings_stripe_status_check,
  ADD CONSTRAINT cloud_settings_stripe_status_check CHECK (stripe_status IN
    ('checkout','pending','trialing','active','past_due','canceled','expired'));

-- A separate row per order preserves the accepted terms across releases and
-- repeat purchases. No card data, hosted URLs or invoice addresses.
CREATE TABLE billing_orders (
  id uuid PRIMARY KEY,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  accepted_by uuid NOT NULL,
  legal_version text NOT NULL,
  seat_count integer NOT NULL CHECK (seat_count BETWEEN 1 AND 1000),
  billing_interval text NOT NULL CHECK (billing_interval IN ('month','year')),
  subtotal_cents integer NOT NULL CHECK (subtotal_cents > 0),
  trial boolean NOT NULL,
  receipt text NOT NULL
);
