# Changelog

Notable changes to Marscal. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/). Before 1.0 a minor version can
contain breaking changes.

## [Unreleased]

## [0.6.1] - 2026-12-30

### Fixed

- The pause around a meeting now holds for meetings that are already booked. Before, with a pause
  only after the meeting, a guest could book a time that started right when a booked meeting ended.
  The pause counts for every event type of the host. When two meetings both have a pause between
  them, the longer one decides: they do not add up.

### Upgrading from 0.6.0

There is no database change. Guests can see fewer free times next to meetings whose event type has
a pause. Pull the image from `ghcr.io/byqode/marscal-app:0.6.1`.

## [0.6.0] - 2026-12-30

### Changed

- A new event type starts with the meeting service of the calendar: Google Meet for Google, Teams
  for Microsoft 365. When there is none, the person chooses the location. The link generated from
  `MARSCAL_VIDEO_URL_TEMPLATE` is no longer the default. Existing event types keep their location.
- **Breaking, API and connected apps:** creating an event type without `location` fails with
  `location_required` when the calendar has no meeting service. Send `{"kind": "video"}` to keep
  the generated link. Updating an event type without `location` now keeps the current one.

### Upgrading from 0.5.0

One migration adds a column and runs by itself. For calendars that are already connected, the
default appears after the next check of the account, within an hour or so. Pull the image from
`ghcr.io/byqode/marscal-app:0.6.0`.

## [0.5.0] - 2026-12-30

### Changed

- The repository is `byqode/marscal` on GitHub. Links to the old address still work. Images are at
  `ghcr.io/byqode/marscal-app` from this version. Earlier ones stay at `ghcr.io/infrarhq/marscal-app`.
- Marscal is presented as a product of Qode. Write to `hello@marscal.io` for help and security
  reports, and to `privacy@marscal.io` for privacy requests.

### Removed

- The feedback button and its `INFRAR_FEEDBACK_*` and `LANDING_FEEDBACK` settings. A server that
  still has them ignores them. `GET /api/auth/config` no longer has `feedback`.

### Upgrading from 0.4.0

There is no database change. Pull the image from `ghcr.io/byqode/marscal-app:0.5.0`: this version is
not published at the old address. You can remove the `INFRAR_FEEDBACK_*` settings.

## [0.4.0] - 2026-12-30

### Added

- People can ask to delete their account, in their settings and in the app, and take the request
  back. The other administrators and `MARSCAL_ACCOUNT_REQUESTS_EMAIL` get it by email.
- `MARSCAL_REVIEW_EMAIL` and `MARSCAL_REVIEW_CODE` give the reviewers of the app stores an account
  whose code is not sent by email.
- A command that makes the files for the App Store and Google Play.

### Changed

- The app offers notifications only when the server has the keys to send them.
- The privacy notice covers the app and requests to delete an account.

### Fixed

- Guests see every length they can choose on the booking page. With four or more the list scrolled
  sideways under its own scrollbar.

### Upgrading from 0.3.0

One database migration runs at the start. No setting has to change. Set
`MARSCAL_ACCOUNT_REQUESTS_EMAIL` if a mailbox should get the requests to delete an account. See
[Configuration](https://github.com/byqode/marscal/blob/v0.4.0/docs/configuration.md).

## [0.3.0] - 2026-12-29

### Added

- The Marscal app for iOS and Android, not in the stores yet: see, accept, reject and cancel
  bookings, propose new times, share booking links, change weekly hours and plan time away. It
  works with marscal.io and with your own server, from this version on.
- Sign in to the app through the browser of the phone, with any sign in method. Connected apps lists
  the phones that are signed in and removes them.
- Notifications on phones for new, moved and cancelled bookings and for the answers to proposed
  times, when the server has the keys of Apple and Google. They never contain the details of a
  guest.

### Upgrading from 0.2.0

One database migration runs at the start. No setting has to change. Without the keys of the
publisher of the app, notifications on phones stay off. See
[Configuration](https://github.com/byqode/marscal/blob/v0.3.0/docs/configuration.md#notifications-on-phones).

## [0.2.0] - 2026-12-29

### Changed

- Eligible Cloud administrators can open the Team upgrade from the dashboard.
  Choose seats and billing frequency together, then review the total and confirm
  the order once before continuing to Stripe. Organisations with Team already
  included cannot start a second subscription.
- Public booking details now include `rescheduled`. The current user response can include
  `canUpgradeTeam` so clients can show the upgrade option to eligible administrators.
- Updated Nodemailer to 11.2.0, Vite to 8.4.6 and Biome to 2.6.12.

### Fixed

- Moving a confirmed meeting with the same guest keeps each host's existing event
  on Google Calendar, Microsoft 365 and CalDAV when the destination stays the same.
  The organiser keeps the meeting link for Google Meet, Teams and Marscal video.
  Guests receive an updated invitation and are no longer prompted to add a second copy.

## [0.1.1] - 2026-12-28

### Fixed

- Cloud operators who share a live Stripe account with other products can now specify
  its expected display name. Marscal checks that name and the exact account ID when
  preparing the catalogue and when the application starts. Existing deployments can
  leave the name unset to keep the previous checks.
- Invoice notifications must match both the customer and the subscription. An
  invoice for another product no longer triggers a billing update for Marscal.

## [0.1.0] - 2026-12-28

Marscal starts a new release series based on the code and migrations from
version [0.6.0](https://github.com/byqode/marscal-archive/releases/tag/v0.6.0).
The [archive](https://github.com/byqode/marscal-archive) holds the earlier history and tags.

### Included

- Personal and team booking pages, recurring meetings, group sessions and proposals for new times.
- Calendar sync with CalDAV, Google Calendar and Microsoft 365.
- Email reminders, signed webhooks, routing forms, embeds, a REST API and connected apps.
- Sign in with OIDC or email codes. Use passkeys or an authenticator app as a second factor.
- Provision members through SCIM.
- Optional Stripe billing for cloud deployments. With billing configured, administrators can
  subscribe to Team through Checkout and manage billing in the customer portal. Stripe
  webhooks keep each organisation's subscription up to date. A new 14 day trial requires a card
  and converts to a paid subscription unless cancelled. Self hosting requires no Stripe account.

### Upgrading from 0.6.0

Use a fresh checkout of this repository and the new image `ghcr.io/infrarhq/marscal-app:0.1.0`.
Back up your installation first. Keep your database, configuration and keys. The migration
history continues from 0.6.0. Follow the [upgrade instructions](https://github.com/byqode/marscal/blob/v0.1.0/docs/self-hosting.md#upgrade-and-rollback).

[0.6.0]: https://github.com/byqode/marscal/releases/tag/v0.6.0
[0.5.0]: https://github.com/byqode/marscal/releases/tag/v0.5.0
[0.4.0]: https://github.com/byqode/marscal/releases/tag/v0.4.0
[0.3.0]: https://github.com/byqode/marscal/releases/tag/v0.3.0
[0.2.0]: https://github.com/byqode/marscal/releases/tag/v0.2.0
[0.1.1]: https://github.com/byqode/marscal/releases/tag/v0.1.1
[0.1.0]: https://github.com/byqode/marscal/releases/tag/v0.1.0
