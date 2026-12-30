-- When a person asked to have the account deleted. Whoever runs the server completes it.
ALTER TABLE users ADD COLUMN deletion_requested_at timestamptz;
