import type { FastifyRequest } from "fastify";
import type { AppDeps, TypedApp } from "../app.js";
import { requireUser } from "../auth/guard.js";
import type { SessionUser } from "../auth/sessions.js";
import { type Tx, withTx } from "../db/pool.js";
import { enqueue } from "../jobs/queue.js";
import { audit } from "../lib/audit.js";
import { conflict, forbidden } from "../lib/errors.js";
import { deletionNoticeEmail, deletionRequestedEmail } from "../notifications/account-emails.js";

/** The person asks, in the browser or in the app on a phone. A key or a connected app cannot. */
function inPerson(req: FastifyRequest): SessionUser {
  const user = requireUser(req);
  if (user.viaApiKey || user.app) throw forbidden("Use Marscal itself for this");
  return user;
}

/**
 * A request, not the deletion: bookings can belong to an organisation, and an open subscription
 * has to end first. People complete it, and the person can change their mind until then.
 */
export async function accountDeletionRoutes(app: TypedApp, { config, db }: AppDeps): Promise<void> {
  const limits = { rateLimit: { max: 10, timeWindow: "15 minutes" } };
  const ctx = {
    instanceName: config.instanceName,
    publicUrl: config.publicUrl,
    secret: config.encryptionKey,
  };

  /** Whoever runs the service, and the other administrators of the organisation. */
  async function recipients(tx: Tx, user: SessionUser): Promise<string[]> {
    const { rows } = await tx.query<{ email: string }>(
      "SELECT email FROM users WHERE is_admin AND disabled_at IS NULL AND id <> $1 ORDER BY email",
      [user.id],
    );
    const operator = config.accountRequestsEmail;
    return [...new Set([...(operator ? [operator] : []), ...rows.map((r) => r.email)])];
  }

  app.post("/api/me/deletion", { config: limits }, async (req, reply) => {
    const user = inPerson(req);
    await withTx(db, async (tx) => {
      const changed = await tx.query(
        "UPDATE users SET deletion_requested_at = now() WHERE id = $1 AND deletion_requested_at IS NULL",
        [user.id],
      );
      if (!changed.rowCount) return;
      const to = await recipients(tx, user);
      if (!to.length)
        throw conflict(
          "no_other_administrator",
          "You are the only administrator of this server, so there is nobody to ask",
        );
      const emails = [
        deletionRequestedEmail(ctx, user.email, !!config.cloud),
        ...to.map((address) => deletionNoticeEmail(ctx, address, user.email, "requested")),
      ];
      for (const m of emails) await enqueue(tx, "email.send", m, { maxAttempts: 6 });
      await audit(tx, req, "user.deletion_request", { type: "user", id: user.id });
    });
    return reply.code(204).send();
  });

  app.delete("/api/me/deletion", { config: limits }, async (req, reply) => {
    const user = inPerson(req);
    await withTx(db, async (tx) => {
      const changed = await tx.query(
        "UPDATE users SET deletion_requested_at = NULL WHERE id = $1 AND deletion_requested_at IS NOT NULL",
        [user.id],
      );
      if (!changed.rowCount) return;
      for (const address of await recipients(tx, user))
        await enqueue(
          tx,
          "email.send",
          deletionNoticeEmail(ctx, address, user.email, "withdrawn"),
          { maxAttempts: 6 },
        );
      await audit(tx, req, "user.deletion_withdraw", { type: "user", id: user.id });
    });
    return reply.code(204).send();
  });
}
