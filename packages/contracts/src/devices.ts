import { IsoDateTime, Nullable, Uuid } from "./common.js";
import { type Static, T } from "./typebox.js";

/** The Marscal app for iPhone and Android, as the stores know it. */
export const APP_ID = "io.marscal.app";
/** Where the browser hands the sign in back to the app. */
export const APP_REDIRECT = `${APP_ID}://signed-in`;

/** SHA-256 in base64url, as PKCE with S256 defines it. */
const Challenge = T.String({ pattern: "^[A-Za-z0-9_-]{43}$" });

/** A signed-in person lets the app on their phone use the account. */
export const DeviceCodeRequest = T.Object(
  {
    challenge: Challenge,
    /** Comes back unchanged, so the app knows that it started this sign in. */
    state: T.String({ pattern: "^[A-Za-z0-9_-]{16,128}$" }),
    /** What the phone calls itself, such as "iPhone 17". */
    name: T.String({ minLength: 1, maxLength: 60 }),
  },
  { additionalProperties: false },
);
export type DeviceCodeRequest = Static<typeof DeviceCodeRequest>;

/** The address that opens the app with its code. */
export const DeviceCode = T.Object({ url: T.String() });
export type DeviceCode = Static<typeof DeviceCode>;

export const DeviceTokenRequest = T.Object(
  {
    code: T.String({ minLength: 20, maxLength: 100 }),
    verifier: T.String({ minLength: 43, maxLength: 128 }),
  },
  { additionalProperties: false },
);
export type DeviceTokenRequest = Static<typeof DeviceTokenRequest>;

/** Sent as `Authorization: Bearer`. Shown once; only a hash is stored. */
export const DeviceToken = T.Object({ token: T.String() });
export type DeviceToken = Static<typeof DeviceToken>;

/** `apns_sandbox` is for builds that come from Xcode instead of the App Store. */
export const PushService = T.Union([
  T.Literal("apns"),
  T.Literal("apns_sandbox"),
  T.Literal("fcm"),
]);
export type PushService = Static<typeof PushService>;

/** The address of this phone at Apple or Google; null turns notifications off. */
export const PushAddress = T.Object(
  {
    push: Nullable(
      T.Object(
        { service: PushService, token: T.String({ minLength: 1, maxLength: 4096 }) },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type PushAddress = Static<typeof PushAddress>;

/** False when this server has no keys for the phone's notification service. */
export const PushStatus = T.Object({ available: T.Boolean() });
export type PushStatus = Static<typeof PushStatus>;

export const Device = T.Object({
  id: Uuid,
  name: T.String(),
  notifications: T.Boolean(),
  lastUsedAt: IsoDateTime,
  createdAt: IsoDateTime,
});
export type Device = Static<typeof Device>;
