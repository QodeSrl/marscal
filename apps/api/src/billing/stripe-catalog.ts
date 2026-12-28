import type Stripe from "stripe";
import { ANNUAL_CENTS, MONTHLY_CENTS } from "../cloud.js";
import { stripeAccountName } from "../config.js";

export const productId = "prod_marscal_team";
const productName = "Marscal Team";
const productTaxCode = "txcd_10103001";
export const prices = [
  { interval: "month", amount: MONTHLY_CENTS, key: "marscal_team_eur_month_v1" },
  { interval: "year", amount: ANNUAL_CENTS, key: "marscal_team_eur_year_v1" },
] as const;

type Account = Pick<Stripe.Account, "id" | "charges_enabled" | "settings">;
type Product = Pick<
  Stripe.Product,
  "id" | "name" | "active" | "livemode" | "metadata" | "tax_code"
>;
interface Price {
  id: string;
  product: string | object;
  lookup_key: string | null;
  currency: string;
  unit_amount: number | null;
  recurring?: { interval: string; interval_count: number; usage_type: string } | null;
  transform_quantity?: object | null;
  tax_behavior: string | null;
  billing_scheme: string;
  active: boolean;
  livemode: boolean;
}
interface Page<T> {
  data: T[];
  has_more: boolean;
}

export function checkPrice(p: Price, plan: (typeof prices)[number], live = false) {
  if (
    p.product !== productId ||
    !p.active ||
    p.livemode !== live ||
    p.currency !== "eur" ||
    p.lookup_key !== plan.key ||
    p.unit_amount !== plan.amount ||
    p.billing_scheme !== "per_unit" ||
    p.transform_quantity ||
    p.tax_behavior !== "exclusive" ||
    p.recurring?.interval !== plan.interval ||
    p.recurring.interval_count !== 1 ||
    p.recurring.usage_type !== "licensed"
  )
    throw new Error(`Conflicting price ${plan.key}. Review the catalogue.`);
}

export function checkAccount(account: Account, expected: string, live: boolean, name?: string) {
  const display = account.settings?.dashboard?.display_name;
  if (live && name !== undefined) {
    if (account.id !== expected || !name.trim() || display !== name)
      throw new Error("Check the configured Stripe account ID and display name");
  } else if (account.id !== expected || !/\bmarscal\b/i.test(display ?? ""))
    throw new Error("Select the dedicated Marscal Stripe account");
  if (live && account.charges_enabled !== true)
    throw new Error("Enable charges on the Marscal Stripe account before going live");
}

export function checkProduct(p: Product, live: boolean) {
  const taxCode = typeof p.tax_code === "string" ? p.tax_code : p.tax_code?.id;
  if (
    p.id !== productId ||
    p.name !== productName ||
    p.livemode !== live ||
    !p.active ||
    p.metadata?.service !== "marscal" ||
    taxCode !== productTaxCode
  )
    throw new Error("Review the Marscal Team product and prices");
}

/** Offline provisioning only. No customer operations and no key in command arguments. */
export async function stripeCatalog(
  env: NodeJS.ProcessEnv,
  apply = false,
  send: typeof fetch = fetch,
) {
  const live = env.MARSCAL_STRIPE_MODE === "live";
  const key = (live ? env.MARSCAL_STRIPE_LIVE_KEY : env.MARSCAL_STRIPE_TEST_KEY)?.trim() ?? "";
  const expected =
    (live ? env.MARSCAL_STRIPE_ACCOUNT_ID : env.MARSCAL_STRIPE_SANDBOX_ID)?.trim() ?? "";
  if (
    !(live ? /^(sk|rk)_live_[a-zA-Z0-9]+$/ : /^(sk|rk)_test_[a-zA-Z0-9]+$/).test(key) ||
    !/^acct_[a-zA-Z0-9]+$/.test(expected)
  )
    throw new Error("Supply a Marscal key and account ID for the selected mode.");
  async function stripe<T>(
    path: string,
    create?: { id: string; fields: Record<string, string> },
  ): Promise<T> {
    const response = await send(`https://api.stripe.com/v1/${path}`, {
      method: create ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${key}`,
        ...(create ? { "Idempotency-Key": `${expected}-${create.id}` } : {}),
      },
      ...(create ? { body: new URLSearchParams(create.fields) } : {}),
    });
    if (!response.ok)
      throw new Error(`Stripe returned HTTP ${response.status} for ${path.split("?")[0]}`);
    return (await response.json()) as T;
  }
  const expectedName = stripeAccountName(env, live);
  const account = await stripe<Account>("account");
  checkAccount(account, expected, live, expectedName);

  // A later page may contain a conflicting product, even after an exact match.
  const productQuery = new URLSearchParams({ limit: "100" });
  const cursors = new Set<string>();
  let product: Product | undefined;
  for (;;) {
    const page = await stripe<Page<Product>>(`products?${productQuery}`);
    for (const p of page.data) {
      if (p.id !== productId && p.name.toLowerCase() !== productName.toLowerCase()) continue;
      if (product) throw new Error("Review all existing products in this account.");
      product = p;
    }
    if (page.has_more === false) break;
    const cursor = page.data.at(-1)?.id;
    if (page.has_more !== true || !cursor || cursors.has(cursor))
      throw new Error("Could not read all products in this account.");
    cursors.add(cursor);
    productQuery.set("starting_after", cursor);
  }
  if (product) checkProduct(product, live);
  const query = new URLSearchParams({ limit: "100" });
  for (const plan of prices) query.append("lookup_keys[]", plan.key);
  const found = await stripe<Page<Price>>(`prices?${query}`);
  if (found.has_more) throw new Error("Review all existing prices in this account.");
  for (const p of found.data) {
    const plan = prices.find((x) => x.key === p.lookup_key);
    if (!product || !plan) throw new Error("Unexpected price in this account.");
    checkPrice(p, plan, live);
  }

  if (!product && apply)
    checkProduct(
      await stripe<Product>("products", {
        id: productId,
        fields: {
          id: productId,
          name: productName,
          unit_label: "member",
          tax_code: productTaxCode,
          "metadata[service]": "marscal",
        },
      }),
      live,
    );
  const result = [];
  for (const plan of prices) {
    let price = found.data.find((p) => p.lookup_key === plan.key);
    if (!price && apply) {
      price = await stripe<Price>("prices", {
        id: plan.key,
        fields: {
          product: productId,
          currency: "eur",
          lookup_key: plan.key,
          unit_amount: String(plan.amount),
          tax_behavior: "exclusive",
          "recurring[interval]": plan.interval,
          "recurring[usage_type]": "licensed",
        },
      });
      checkPrice(price, plan, live);
    }
    result.push({ ...plan, id: price?.id ?? null });
  }
  return { live, account: expected, product: productId, prices: result };
}
