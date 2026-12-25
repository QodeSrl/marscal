import { randomBytes } from "node:crypto";
import type { TypedApp } from "../app.js";
import { sha256 } from "../lib/crypto.js";
import { client } from "./harness.js";

/** Signs a phone in the way the app does: the browser gets a code, the app exchanges it. */
export async function connectPhone(app: TypedApp, session: string, name = "iPhone 17") {
  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const started = await client({ app }, session)("POST", "/api/auth/device/code", {
    challenge: sha256(verifier).toString("base64url"),
    state,
    name,
  });
  const url = started.status === 200 ? new URL(started.body.url) : undefined;
  const code = url?.searchParams.get("code") ?? "";
  const exchange = (body: object = {}) =>
    client({ app })("POST", "/api/auth/device/token", { code, verifier, ...body });
  return { started, url, state, code, exchange };
}

export async function phoneToken(app: TypedApp, session: string, name?: string): Promise<string> {
  const { exchange } = await connectPhone(app, session, name);
  const res = await exchange();
  if (res.status !== 200) throw new Error(JSON.stringify(res.body));
  return res.body.token;
}
