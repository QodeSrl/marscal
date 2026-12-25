-- The Marscal app on a phone has a session of its own, which the person starts in the browser.
-- Ending it, or disabling the person, signs the phone out and stops its notifications.
ALTER TABLE sessions
  ADD COLUMN device_id     uuid,
  ADD COLUMN device_name   text,
  ADD COLUMN last_used_at  timestamptz,
  -- Set while the phone has not collected the session: token_hash is then a code that works
  -- once, for whoever knows the secret behind this SHA-256.
  ADD COLUMN app_challenge bytea,
  ADD COLUMN push_service  text CHECK (push_service IN ('apns', 'apns_sandbox', 'fcm')),
  ADD COLUMN push_token    text,
  -- Browser sessions have a fixed limit and phones have none, so neither passes for the other.
  ADD CONSTRAINT sessions_device CHECK (
    (device_id IS NULL) = (device_name IS NULL)
    AND (device_id IS NULL OR absolute_expires_at IS NULL)
    AND (device_id IS NOT NULL OR (app_challenge IS NULL AND push_token IS NULL))
    AND (push_service IS NULL) = (push_token IS NULL));
