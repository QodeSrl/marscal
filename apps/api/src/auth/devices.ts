import { randomUUID } from "node:crypto";
import {
  APP_REDIRECT,
  Device,
  DeviceCode,
  DeviceCodeRequest,
  DeviceToken,
  DeviceTokenRequest,
  PushAddress,
  PushStatus,
  Uuid,
} from "@marscal/contracts";
import { Type as T } from "@sinclair/typebox";
import type { FastifyRequest } from "fastify";
import type { AppDeps, TypedApp } from "../app.js";
import { type Queryable, withTx } from "../db/pool.js";
import { audit } from "../lib/audit.js";
import { hashesEqual, newToken, sha256 } from "../lib/crypto.js";
import { badRequest, forbidden, notFound } from "../lib/errors.js";
import { requireUser } from "./guard.js";
import { type SessionUser, USER_COLUMNS } from "./sessions.js";

/**
 * Sign in for the Marscal app on a phone. The person signs in with the phone's own browser, so
 * company sign in, email codes and passkeys work as on the web. The browser then hands the app a
 * code, tied to the app by PKCE, which the app exchanges for a session of its own.
 */

export const DEVICE_PREFIX = "mdev_";
const CODE_SECONDS = 120;
/** A phone that nobody uses for this long is signed out. */
const DEVICE_DAYS = 30;

/** All that the app needs. A lost phone cannot add a passkey, an API key or an administrator. */
const ALLOWED: [method: string, path: RegExp][] = [
  ["GET", /^\/api\/(me|event-types|schedules|out-of-office|bookings)$/],
  ["GET", /^\/api\/bookings\/:uid(\/proposal\/slots)?$/],
  ["POST", /^\/api\/bookings\/:uid\/(confirm|reject|cancel|request-reschedule)$/],
  ["POST", /^\/api\/bookings\/:uid\/proposal$/],
  ["DELETE", /^\/api\/bookings\/:uid\/proposal$/],
  ["PUT", /^\/api\/schedules\/:id$/],
  ["POST", /^\/api\/out-of-office$/],
  ["DELETE", /^\/api\/out-of-office\/:id$/],
  ["PUT", /^\/api\/me\/device\/push$/],
  ["POST", /^\/api\/me\/deletion$/],
  ["DELETE", /^\/api\/me\/deletion$/],
  ["GET", /^\/api\/auth\/config$/],
  ["POST", /^\/api\/auth\/logout$/],
];

/** Decided on the matched route, not on the raw address. */
export function deviceMayUse(method: string, route: string | undefined): boolean {
  // Fastify answers HEAD with the handler of GET.
  const verb = method === "HEAD" ? "GET" : method;
  return ALLOWED.some(([allowed, path]) => allowed === verb && path.test(route ?? ""));
}

/** Resolves `Authorization: Bearer mdev_...` to its owner, and keeps a phone in use signed in. */
export async function findDeviceUser(
  db: Queryable,
  token: string,
): Promise<SessionUser | undefined> {
  const hash = sha256(token);
  const { rows } = await db.query<SessionUser>(
    `SELECT ${USER_COLUMNS}, s.device_id AS "deviceId"
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.device_id IS NOT NULL AND s.app_challenge IS NULL
        AND s.expires_at > now() AND u.disabled_at IS NULL`,
    [hash],
  );
  if (rows[0])
    await db.query(
      `UPDATE sessions SET last_used_at = now(), expires_at = now() + make_interval(days => $2)
        WHERE token_hash = $1 AND last_used_at < now() - interval '1 hour'`,
      [hash, DEVICE_DAYS],
    );
  return rows[0];
}

/** Only a person at the screen adds or removes a phone. */
function atTheScreen(req: FastifyRequest): SessionUser {
  const user = requireUser(req);
  if (user.viaApiKey) throw forbidden("Use the web app for this");
  return user;
}

export async function deviceRoutes(app: TypedApp, { config, db }: AppDeps): Promise<void> {
  const rateLimit = { max: 30, timeWindow: "15 minutes" };

  app.post(
    "/api/auth/device/code",
    { schema: { body: DeviceCodeRequest, response: { 200: DeviceCode } }, config: { rateLimit } },
    async (req) => {
      const user = atTheScreen(req);
      if (user.enrollmentRequired)
        throw forbidden("Add a passkey or an authenticator app before you use the app");
      const { challenge, state, name } = req.body;
      const code = newToken();
      await db.query(
        `INSERT INTO sessions (token_hash, user_id, expires_at, device_id, device_name, app_challenge)
         VALUES ($1, $2, now() + make_interval(secs => $3), $4, $5, $6)`,
        [
          sha256(code),
          user.id,
          CODE_SECONDS,
          randomUUID(),
          // One line, without invisible or direction changing characters.
          name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").trim() || "Phone",
          Buffer.from(challenge, "base64url"),
        ],
      );
      // Always the app's own address: the request cannot name another one.
      return { url: `${APP_REDIRECT}?${new URLSearchParams({ code, state })}` };
    },
  );

  app.post(
    "/api/auth/device/token",
    {
      schema: { body: DeviceTokenRequest, response: { 200: DeviceToken } },
      config: { rateLimit },
    },
    async (req, reply) => {
      const token = DEVICE_PREFIX + newToken();
      const device = await withTx(db, async (tx) => {
        // The code goes first, so it works once whatever happens next.
        const { rows } = await tx.query<{
          user_id: string;
          device_id: string;
          device_name: string;
          app_challenge: Buffer;
        }>(
          `DELETE FROM sessions s USING users u
            WHERE s.token_hash = $1 AND s.app_challenge IS NOT NULL AND s.expires_at > now()
              AND u.id = s.user_id AND u.disabled_at IS NULL
            RETURNING s.user_id, s.device_id, s.device_name, s.app_challenge`,
          [sha256(req.body.code)],
        );
        const code = rows[0];
        if (!code || !hashesEqual(sha256(req.body.verifier), code.app_challenge)) return undefined;
        await tx.query(
          `INSERT INTO sessions (token_hash, user_id, expires_at, device_id, device_name, last_used_at)
           VALUES ($1, $2, now() + make_interval(days => $3), $4, $5, now())`,
          [sha256(token), code.user_id, DEVICE_DAYS, code.device_id, code.device_name],
        );
        await audit(
          tx,
          { ip: req.ip, user: { id: code.user_id } },
          "device.create",
          { type: "device", id: code.device_id },
          { name: code.device_name },
        );
        return code;
      });
      if (!device) throw badRequest("invalid_code", "This sign in has expired. Start again");
      reply.header("cache-control", "no-store");
      return { token };
    },
  );

  app.put(
    "/api/me/device/push",
    { schema: { body: PushAddress, response: { 200: PushStatus } } },
    async (req) => {
      const user = requireUser(req);
      if (!user.deviceId) throw forbidden("Only the app on a phone can do this");
      const { push } = req.body;
      const available = !!push && !!(push.service === "fcm" ? config.push?.fcm : config.push?.apns);
      await db.query(
        "UPDATE sessions SET push_service = $3, push_token = $4 WHERE device_id = $1 AND user_id = $2",
        [user.deviceId, user.id, available ? push.service : null, available ? push.token : null],
      );
      return { available };
    },
  );

  app.get("/api/me/devices", { schema: { response: { 200: T.Array(Device) } } }, async (req) => {
    const user = atTheScreen(req);
    const { rows } = await db.query<Device>(
      `SELECT device_id AS id, device_name AS name, push_token IS NOT NULL AS notifications,
              last_used_at AS "lastUsedAt", created_at AS "createdAt"
         FROM sessions
        WHERE user_id = $1 AND device_id IS NOT NULL AND app_challenge IS NULL AND expires_at > now()
        ORDER BY created_at DESC`,
      [user.id],
    );
    return rows;
  });

  app.delete(
    "/api/me/devices/:id",
    { schema: { params: T.Object({ id: Uuid }) } },
    async (req, reply) => {
      const user = atTheScreen(req);
      const { rows } = await db.query<{ device_name: string }>(
        "DELETE FROM sessions WHERE device_id = $1 AND user_id = $2 RETURNING device_name",
        [req.params.id, user.id],
      );
      if (!rows[0]) throw notFound("Phone");
      await audit(
        db,
        req,
        "device.delete",
        { type: "device", id: req.params.id },
        { name: rows[0].device_name },
      );
      return reply.code(204).send();
    },
  );
}
