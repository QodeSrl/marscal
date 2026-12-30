-- Whether the account can create Google Meet or Teams links in this calendar, as the provider
-- says. Null until the next check of the account. Personal Microsoft accounts have no Teams.
ALTER TABLE calendars ADD COLUMN meetings boolean;
