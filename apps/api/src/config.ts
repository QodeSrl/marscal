import { type LogService, parseLogServices } from "./feedback/collect-logs.js";
import { DEFAULT_FEEDBACK_API_URL } from "./feedback/relay.js";

export interface StripeSettings {
  /** Stop selling without interrupting existing subscriptions and the portal. */
  checkoutEnabled?: boolean;
  /** Real payments. Everything read from Stripe must match this mode. */
  live: boolean;
  key: string;
  account: string;
  /** Exact Stripe Dashboard display name when the live account also serves other products. */
  accountName?: string;
  webhookSecret: string;
  portal: string;
}

export interface OAuthApp {
  clientId: string;
  clientSecret: string;
}

export interface Config {
  /** Operator launch gate: existing accounts can sign in, public registration is closed. */
  waitlistOnly?: boolean;
  /** Who can review their calendars: lowercase email addresses, or `*` for everybody. */
  calendarReview?: string[];
  /** Opt-in cloud deployment. Unset: every self-hosted feature is unrestricted. */
  cloud?: {
    /** One database for many organisations, each on its own plan. */
    shared?: boolean;
    stripe?: StripeSettings;
    allowedEmails: string[];
    allowedDomains: string[];
    /** Operator-provisioned access, mutually exclusive with test subscriptions. */
    teamAccessUntil?: string;
    hostLimit: number;
  };
  host: string;
  port: number;
  /** Proxies whose forwarded headers count: how many hops, or their addresses. */
  trustedProxies: number | string[];
  /** Calendar servers and webhooks on private networks. Never on a service for others. */
  allowPrivateCalendars: boolean;
  allowPrivateWebhooks: boolean;
  /** Origin users see, e.g. https://cal.example.com. Used for redirects and links. */
  publicUrl: string;
  databaseUrl: string;
  /** Secret for signing short-lived cookies (OIDC login state). */
  cookieSecret: string;
  /** 32-byte key sealing stored credentials (calendar passwords, OAuth tokens, webhook secrets). */
  encryptionKey: Buffer;
  sessionTtlHours: number;
  sessionIdleMinutes: number;
  defaultTimezone: string;
  /** Organisation name shown in emails and page titles. */
  instanceName: string;
  /** Template for per-booking video links; `{uuid}` is replaced. */
  videoUrlTemplate: string;
  /** Built web app to serve as a single container; unset in development. */
  webDist: string | undefined;
  /** Run the background job worker in this process. */
  worker: boolean;
  /** Origins allowed to embed booking pages in an iframe (CSP frame-ancestors). */
  embedOrigins: string[];
  /** Websites allowed to call the public API from the browser (CORS), e.g. a marketing site. */
  corsOrigins: string[];
  /** Bearer token for SCIM provisioning; SCIM is disabled when unset. */
  scimToken: string | undefined;
  /** Optional link to this instance's source code. */
  sourceUrl: string | undefined;
  /** Bearer token protecting /metrics; open when unset. */
  metricsToken: string | undefined;
  smtp:
    | {
        host: string;
        port: number;
        secure: boolean;
        user: string | undefined;
        password: string | undefined;
        from: string;
      }
    | undefined;
  /** Keys of the Marscal app at Apple and Google. Without them phones get no notifications. */
  push?: {
    apns?: { key: string; keyId: string; teamId: string };
    fcm?: { projectId: string; clientEmail: string; privateKey: string };
  };
  google: OAuthApp | undefined;
  microsoft: (OAuthApp & { tenant: string }) | undefined;
  /** Passwordless sign in with a code sent by email; second factors are optional. */
  emailLogin: {
    enabled: boolean;
    /** Only these email domains may sign in or sign up; empty allows any. */
    domains: string[];
    /** Email accounts with these addresses are instance admins. */
    adminEmails: string[];
    /** One account for the reviewers of the app stores, whose code never changes and is not sent. */
    review?: { email: string; code: string };
  };
  /** Whoever runs the server gets the requests to delete an account here. */
  accountRequestsEmail?: string;
  /**
   * Infrar's Feedback module. Without a secret key the relay answers 503
   * FEEDBACK_RELAY_NOT_CONFIGURED and forwards nothing; unset in tests.
   */
  feedback?: {
    /** INFRAR_FEEDBACK_SECRET_KEY, a namespace secret given at run time. Never logged. */
    secretKey: string | undefined;
    /** Infrar's origin (INFRAR_FEEDBACK_API_URL). */
    apiUrl: string;
    /** This service's name in the marker's `settings.logs.services`. */
    serviceName: string;
    /** Other services whose logs a bug report carries (INFRAR_FEEDBACK_LOG_SERVICES). */
    logServices: LogService[];
    maxLinesPerService: number | undefined;
    maxBytesPerReport: number | undefined;
    retentionSeconds: number | undefined;
  };
  /** Single sign on; unset when the instance only uses email sign in. */
  oidc:
    | {
        issuer: string;
        clientId: string;
        clientSecret: string;
        tokenEndpointAuthMethod?: "client_secret_post" | "client_secret_basic";
        scopes: string;
        /** Label for the login button, e.g. "Authentik". */
        providerName: string;
        groupsClaim: string;
        /** Members of these groups become instance admins. Empty: first user is admin. */
        adminGroups: string[];
        /** Allow plain-http issuers (local development only). */
        allowInsecure: boolean;
        /** Treat an address as verified when the provider omits `email_verified`. */
        trustEmail?: boolean;
      }
    | undefined;
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const v = env[key]?.trim();
  if (!v) throw new Error(`missing required environment variable ${key}`);
  return v;
}

/** The instance's display name; the product default is written "Marscal". */
function instanceName(v: string | undefined): string {
  const name = v?.trim();
  return !name || name.toLowerCase() === "marscal" ? "Marscal" : name;
}

/** The sender as inboxes show it: a lowercase "marscal" display name reads "Marscal". */
/** Reviewers of the app stores cannot read a mailbox, so one account has a code that stays. */
function reviewAccount(env: NodeJS.ProcessEnv): Config["emailLogin"]["review"] {
  const email = env.MARSCAL_REVIEW_EMAIL?.trim().toLowerCase();
  const code = env.MARSCAL_REVIEW_CODE?.trim();
  if (!email && !code) return undefined;
  if (!email?.includes("@") || !/^\d{6}$/.test(code ?? ""))
    throw new Error("MARSCAL_REVIEW_EMAIL needs an address and MARSCAL_REVIEW_CODE six digits");
  if (list(env.MARSCAL_ADMIN_EMAILS).some((e) => e.toLowerCase() === email))
    throw new Error("MARSCAL_REVIEW_EMAIL must not be an administrator");
  return { email, code: code as string };
}

export function smtpFrom(v: string | undefined, publicUrl: string): string {
  const from = v?.trim();
  if (!from) return `Marscal <no-reply@${new URL(publicUrl).hostname}>`;
  return from.replace(/^("?)marscal("?\s*<)/i, "$1Marscal$2");
}

function list(v: string | undefined): string[] {
  return (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * One proxy by default: the client address is the one that proxy saw, whatever else the request
 * claims. More hops, or a list of addresses and ranges, when several proxies are in front.
 */
function trustedProxies(v: string | undefined): number | string[] {
  if (!v?.trim()) return 1;
  if (!/^\d+$/.test(v.trim())) return list(v);
  return Number(v);
}

function positiveInt(v: string | undefined): number | undefined {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

function sessionLimit(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  if (env[key] === undefined) return fallback;
  const value = positiveInt(env[key]);
  // PostgreSQL make_interval takes signed 32 bit integers.
  if (!value || value > 2_147_483_647) throw new Error(`${key} must be a positive integer`);
  return value;
}

function oauthApp(env: NodeJS.ProcessEnv, prefix: string): OAuthApp | undefined {
  const clientId = env[`${prefix}_CLIENT_ID`];
  const clientSecret = env[`${prefix}_CLIENT_SECRET`];
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

export function stripeAccountName(env: NodeJS.ProcessEnv, live: boolean) {
  const name = live ? env.MARSCAL_STRIPE_ACCOUNT_NAME : undefined;
  if (name !== undefined && !name.trim())
    throw new Error("MARSCAL_STRIPE_ACCOUNT_NAME cannot be blank");
  return name;
}

/** Keys come as base64 of the file that Apple or Google gives, so they fit on one line. */
function pushKeys(env: NodeJS.ProcessEnv): Config["push"] {
  const decode = (v: string) => Buffer.from(v, "base64").toString("utf8");
  const keys: NonNullable<Config["push"]> = {};
  if (env.MARSCAL_APNS_KEY) {
    const key = decode(env.MARSCAL_APNS_KEY);
    if (!key.includes("PRIVATE KEY"))
      throw new Error("MARSCAL_APNS_KEY must be the .p8 file from Apple, base64 encoded");
    keys.apns = {
      key,
      keyId: required(env, "MARSCAL_APNS_KEY_ID"),
      teamId: required(env, "MARSCAL_APNS_TEAM_ID"),
    };
  }
  if (env.MARSCAL_FCM_SERVICE_ACCOUNT) {
    let account: Record<string, unknown> = {};
    try {
      account = JSON.parse(decode(env.MARSCAL_FCM_SERVICE_ACCOUNT));
    } catch {
      // Reported below, without the content.
    }
    const { project_id: projectId, client_email: clientEmail, private_key: privateKey } = account;
    if (
      typeof projectId !== "string" ||
      typeof clientEmail !== "string" ||
      typeof privateKey !== "string"
    )
      throw new Error(
        "MARSCAL_FCM_SERVICE_ACCOUNT must be the service account file from Google, base64 encoded",
      );
    keys.fcm = { projectId, clientEmail, privateKey };
  }
  return keys.apns || keys.fcm ? keys : undefined;
}

/** Test and live settings have separate names, so a live key is never picked up by accident. */
function stripeSettings(env: NodeJS.ProcessEnv): StripeSettings | undefined {
  const mode = env.MARSCAL_STRIPE_MODE;
  if (!mode) return;
  if (
    !["sandbox", "live"].includes(mode) ||
    !["cloud", "shared"].includes(env.MARSCAL_DEPLOYMENT ?? "") ||
    env.MARSCAL_CLOUD_TEAM_ACCESS_UNTIL
  )
    throw new Error("Stripe requires a cloud deployment without operator grants");
  const live = mode === "live";
  const key = required(env, live ? "MARSCAL_STRIPE_LIVE_KEY" : "MARSCAL_STRIPE_TEST_KEY");
  const account = required(env, live ? "MARSCAL_STRIPE_ACCOUNT_ID" : "MARSCAL_STRIPE_SANDBOX_ID");
  const webhookSecret = required(env, "MARSCAL_STRIPE_WEBHOOK_SECRET");
  const portal = required(env, "MARSCAL_STRIPE_PORTAL_CONFIGURATION");
  if (
    !(live ? /^(rk|sk)_live_[a-zA-Z0-9]+$/ : /^(rk|sk)_test_[a-zA-Z0-9]+$/).test(key) ||
    !/^acct_[a-zA-Z0-9]+$/.test(account) ||
    !/^whsec_[a-zA-Z0-9]+$/.test(webhookSecret) ||
    !/^bpc_[a-zA-Z0-9]+$/.test(portal)
  )
    throw new Error(`Invalid Stripe ${mode} configuration`);
  const origin = new URL(required(env, "MARSCAL_PUBLIC_URL"));
  if (
    (origin.protocol !== "https:" &&
      !(
        !live &&
        origin.protocol === "http:" &&
        ["127.0.0.1", "localhost"].includes(origin.hostname)
      )) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw new Error("Use an HTTPS origin for Stripe returns, or localhost with the sandbox");
  const flag = env.MARSCAL_STRIPE_CHECKOUT_ENABLED;
  if (flag && flag !== "true" && flag !== "false")
    throw new Error("MARSCAL_STRIPE_CHECKOUT_ENABLED must be true or false");
  return {
    live,
    key,
    account,
    accountName: stripeAccountName(env, live),
    webhookSecret,
    portal,
    checkoutEnabled: flag ? flag === "true" : !live,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cookieSecret = required(env, "MARSCAL_COOKIE_SECRET");
  if (cookieSecret.length < 32) {
    throw new Error("MARSCAL_COOKIE_SECRET must be at least 32 characters");
  }
  const encryptionKey = Buffer.from(required(env, "MARSCAL_ENCRYPTION_KEY"), "base64");
  if (encryptionKey.length !== 32) {
    throw new Error(
      "MARSCAL_ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)",
    );
  }
  const videoUrlTemplate = env.MARSCAL_VIDEO_URL_TEMPLATE || "https://meet.jit.si/marscal-{uuid}";
  if (!videoUrlTemplate.includes("{uuid}")) {
    throw new Error("MARSCAL_VIDEO_URL_TEMPLATE must contain {uuid}");
  }
  const microsoft = oauthApp(env, "MICROSOFT");
  const emailLogin = env.MARSCAL_EMAIL_LOGIN === "true";
  if (emailLogin && !env.SMTP_HOST) {
    throw new Error("MARSCAL_EMAIL_LOGIN needs SMTP_HOST: sign in codes are sent by email");
  }
  if (!emailLogin && !env.OIDC_ISSUER) {
    throw new Error("configure a way to sign in: OIDC_ISSUER, MARSCAL_EMAIL_LOGIN=true, or both");
  }
  const stripe = stripeSettings(env);
  const shared = env.MARSCAL_DEPLOYMENT === "shared";
  const cloudMode = shared || env.MARSCAL_DEPLOYMENT === "cloud";
  if (
    env.MARSCAL_DEPLOYMENT &&
    !["cloud", "shared", "self_hosted"].includes(env.MARSCAL_DEPLOYMENT)
  )
    throw new Error("MARSCAL_DEPLOYMENT must be cloud, shared or self_hosted");
  const cloudEmails = list(env.MARSCAL_CLOUD_ALLOWED_EMAILS).map((v) => v.toLowerCase());
  const cloudDomains = list(env.MARSCAL_CLOUD_ALLOWED_DOMAINS).map((v) => v.toLowerCase());
  const cloudHostLimit = Number(env.MARSCAL_CLOUD_HOST_LIMIT ?? 1000);
  const teamAccessUntil = env.MARSCAL_CLOUD_TEAM_ACCESS_UNTIL || undefined;
  if (!Number.isInteger(cloudHostLimit) || cloudHostLimit < 1 || cloudHostLimit > 1000)
    throw new Error("MARSCAL_CLOUD_HOST_LIMIT must be between 1 and 1000");
  if (shared) {
    if (
      !emailLogin ||
      env.OIDC_ISSUER ||
      env.MARSCAL_SCIM_TOKEN ||
      teamAccessUntil ||
      cloudEmails.length ||
      cloudDomains.length ||
      list(env.MARSCAL_ADMIN_EMAILS).length ||
      list(env.MARSCAL_EMAIL_LOGIN_DOMAINS).length
    ) {
      throw new Error(
        "The shared service requires email login without organisation settings or grants",
      );
    }
    if (!env.MARSCAL_METRICS_TOKEN)
      throw new Error("The shared service requires MARSCAL_METRICS_TOKEN");
    if (!["true", "false"].includes(env.MARSCAL_WAITLIST_ONLY ?? ""))
      throw new Error("Explicitly set MARSCAL_WAITLIST_ONLY for the shared service");
  } else if (cloudMode) {
    if (!cloudEmails.length && !cloudDomains.length)
      throw new Error(
        "Cloud instances require MARSCAL_CLOUD_ALLOWED_EMAILS or MARSCAL_CLOUD_ALLOWED_DOMAINS",
      );
    if (teamAccessUntil && !Number.isFinite(Date.parse(teamAccessUntil)))
      throw new Error("MARSCAL_CLOUD_TEAM_ACCESS_UNTIL must be an ISO date-time");
    if (env.OIDC_ISSUER && !list(env.OIDC_ADMIN_GROUPS).length)
      throw new Error("Cloud SSO requires explicit OIDC_ADMIN_GROUPS");
    if (emailLogin && !list(env.MARSCAL_ADMIN_EMAILS).length)
      throw new Error("Cloud email sign in requires explicit MARSCAL_ADMIN_EMAILS");
  }
  return {
    waitlistOnly: env.MARSCAL_WAITLIST_ONLY === "true",
    calendarReview: list(env.MARSCAL_CALENDAR_REVIEW).map((v) => v.toLowerCase()),
    cloud: cloudMode
      ? {
          ...(stripe ? { stripe } : {}),
          allowedEmails: cloudEmails,
          allowedDomains: cloudDomains,
          hostLimit: cloudHostLimit,
          ...(shared ? { shared: true } : {}),
          teamAccessUntil,
        }
      : undefined,
    host: env.HOST ?? "0.0.0.0",
    port: Number(env.PORT ?? 3000),
    trustedProxies: trustedProxies(env.MARSCAL_TRUSTED_PROXIES),
    allowPrivateCalendars: !cloudMode && env.MARSCAL_CALDAV_ALLOW_PRIVATE !== "false",
    allowPrivateWebhooks: !cloudMode && env.MARSCAL_WEBHOOKS_ALLOW_PRIVATE === "true",
    publicUrl: required(env, "MARSCAL_PUBLIC_URL").replace(/\/$/, ""),
    databaseUrl: required(env, "DATABASE_URL"),
    cookieSecret,
    encryptionKey,
    sessionTtlHours: sessionLimit(env, "MARSCAL_SESSION_TTL_HOURS", 24),
    sessionIdleMinutes: sessionLimit(env, "MARSCAL_SESSION_IDLE_MINUTES", 240),
    defaultTimezone: env.MARSCAL_DEFAULT_TIMEZONE ?? "UTC",
    instanceName: instanceName(env.MARSCAL_INSTANCE_NAME),
    videoUrlTemplate,
    webDist: env.MARSCAL_WEB_DIST || undefined,
    worker: env.MARSCAL_WORKER !== "false",
    embedOrigins: list(env.MARSCAL_EMBED_ORIGINS ?? "*"),
    corsOrigins: list(env.MARSCAL_CORS_ORIGINS),
    scimToken: env.MARSCAL_SCIM_TOKEN || undefined,
    metricsToken: env.MARSCAL_METRICS_TOKEN || undefined,
    sourceUrl: env.MARSCAL_SOURCE_URL || undefined,
    smtp: env.SMTP_HOST
      ? {
          host: env.SMTP_HOST,
          port: Number(env.SMTP_PORT ?? 587),
          secure: env.SMTP_SECURE === "true",
          user: env.SMTP_USER || undefined,
          password: env.SMTP_PASSWORD || undefined,
          from: smtpFrom(env.SMTP_FROM, required(env, "MARSCAL_PUBLIC_URL")),
        }
      : undefined,
    feedback: {
      secretKey: env.INFRAR_FEEDBACK_SECRET_KEY?.trim() || undefined,
      apiUrl: (env.INFRAR_FEEDBACK_API_URL?.trim() || DEFAULT_FEEDBACK_API_URL).replace(/\/+$/, ""),
      serviceName: env.INFRAR_FEEDBACK_SERVICE_NAME?.trim() || "api",
      logServices: parseLogServices(env.INFRAR_FEEDBACK_LOG_SERVICES),
      maxLinesPerService: positiveInt(env.INFRAR_FEEDBACK_LOG_MAX_LINES),
      maxBytesPerReport: positiveInt(env.INFRAR_FEEDBACK_LOG_MAX_BYTES),
      retentionSeconds: positiveInt(env.INFRAR_FEEDBACK_LOG_RETENTION_SECONDS),
    },
    push: pushKeys(env),
    google: oauthApp(env, "GOOGLE"),
    microsoft: microsoft ? { ...microsoft, tenant: env.MICROSOFT_TENANT ?? "common" } : undefined,
    emailLogin: {
      enabled: emailLogin,
      domains: list(env.MARSCAL_EMAIL_LOGIN_DOMAINS).map((d) => d.toLowerCase()),
      adminEmails: list(env.MARSCAL_ADMIN_EMAILS).map((e) => e.toLowerCase()),
      review: reviewAccount(env),
    },
    accountRequestsEmail: env.MARSCAL_ACCOUNT_REQUESTS_EMAIL?.trim().toLowerCase() || undefined,
    oidc: env.OIDC_ISSUER
      ? {
          issuer: required(env, "OIDC_ISSUER"),
          clientId: required(env, "OIDC_CLIENT_ID"),
          clientSecret: required(env, "OIDC_CLIENT_SECRET"),
          scopes: env.OIDC_SCOPES ?? "openid email profile",
          providerName: env.OIDC_PROVIDER_NAME ?? "SSO",
          groupsClaim: env.OIDC_GROUPS_CLAIM ?? "groups",
          adminGroups: list(env.OIDC_ADMIN_GROUPS),
          allowInsecure: env.OIDC_ALLOW_INSECURE === "true",
          trustEmail: env.OIDC_TRUST_EMAIL === "true",
        }
      : undefined,
  };
}
