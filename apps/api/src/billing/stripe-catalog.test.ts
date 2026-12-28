import { expect, it } from "vitest";
import { fixture, settings } from "../test/stripe-fixture.js";
import { StripeBilling } from "./stripe.js";
import { stripeCatalog } from "./stripe-catalog.js";

const env = {
  MARSCAL_STRIPE_TEST_KEY: "rk_test_example",
  MARSCAL_STRIPE_SANDBOX_ID: "acct_example",
};
const liveEnv = {
  MARSCAL_STRIPE_MODE: "live",
  MARSCAL_STRIPE_LIVE_KEY: "rk_live_example",
  MARSCAL_STRIPE_ACCOUNT_ID: "acct_example",
};

function catalog(display = "Sandbox di Marscal", live = false) {
  const account = {
    id: "acct_example",
    charges_enabled: live,
    settings: { dashboard: { display_name: display } },
  };
  const products: Record<string, unknown>[] = [];
  const prices: Record<string, unknown>[] = [];
  const changes: string[] = [];
  const send: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    expect(init?.redirect).toBe("error");
    if (path === "/v1/account") return Response.json(account);
    if (init?.method === "GET")
      return Response.json({ data: path === "/v1/products" ? products : prices, has_more: false });
    expect(init?.body).toBeInstanceOf(URLSearchParams);
    expect(new Headers(init?.headers).get("Idempotency-Key")).toMatch(/^acct_example-/);
    const data = Object.fromEntries(init?.body as URLSearchParams);
    changes.push(path);
    const base = { ...data, active: true, livemode: live };
    if (path === "/v1/products") {
      const product = { ...base, metadata: { service: data["metadata[service]"] } };
      products.push(product);
      return Response.json(product);
    }
    expect(path).toBe("/v1/prices");
    const result = {
      ...base,
      id: `price_${prices.length}`,
      unit_amount: Number(data.unit_amount),
      billing_scheme: "per_unit",
      recurring: {
        interval: data["recurring[interval]"],
        interval_count: 1,
        usage_type: data["recurring[usage_type]"],
      },
    };
    prices.push(result);
    return Response.json(result);
  };
  return { send, changes, prices, products, account };
}

it("rejects live credentials, another account and the Infrar catalogue before any write", async () => {
  const mock = catalog();
  await expect(
    stripeCatalog({ ...env, MARSCAL_STRIPE_TEST_KEY: "sk_live_example" }, true, mock.send),
  ).rejects.toThrow("selected mode");
  await expect(
    stripeCatalog({ ...env, MARSCAL_STRIPE_SANDBOX_ID: "acct_elsewhere" }, true, mock.send),
  ).rejects.toThrow("dedicated");
  const other = catalog("Infrar");
  await expect(stripeCatalog(env, true, other.send)).rejects.toThrow("dedicated");
  expect([...mock.changes, ...other.changes]).toHaveLength(0);
});

it("previews, creates and reuses Team monthly and annual prices without a free subscription", async () => {
  const { send, changes, prices } = catalog();
  const preview = await stripeCatalog(env, false, send);
  expect(preview.prices.map((p) => [p.amount, p.interval, p.id])).toEqual([
    [1200, "month", null],
    [12000, "year", null],
  ]);
  expect(changes).toHaveLength(0);
  const created = await stripeCatalog(env, true, send);
  expect(await stripeCatalog(env, true, send)).toEqual(created);
  expect(changes).toEqual(["/v1/products", "/v1/prices", "/v1/prices"]);
  expect(prices[0]).toBeDefined();
  Object.assign(prices[0] ?? {}, { unit_amount: 900 });
  await expect(stripeCatalog(env, true, send)).rejects.toThrow("Conflicting price");
  expect(changes).toHaveLength(3);
});

it("requires explicit charge capability before previewing or creating live prices", async () => {
  const { send, changes, account } = catalog("Marscal", true);
  for (const charges_enabled of [false, undefined]) {
    Object.assign(account, { charges_enabled });
    for (const apply of [false, true])
      await expect(stripeCatalog(liveEnv, apply, send)).rejects.toThrow("charges");
  }
  expect(changes).toHaveLength(0);
  account.charges_enabled = true;
  const created = await stripeCatalog(liveEnv, true, send);
  expect(created.live).toBe(true);
  expect(await stripeCatalog(liveEnv, false, send)).toEqual(created);
  expect(changes).toEqual(["/v1/products", "/v1/prices", "/v1/prices"]);
});

it("requires charges at live startup and allows an inactive sandbox account", async () => {
  const { fake, sdk } = fixture();
  fake.chargesEnabled = false;
  await expect(
    StripeBilling.connect(
      { ...settings, live: true, key: "rk_live_example" },
      "https://x.test",
      sdk,
    ),
  ).rejects.toThrow("charges");
  await StripeBilling.connect(settings, "http://localhost", sdk);
});

it("checks product ownership and tax code before writes and at startup", async () => {
  const { changes, send, products } = catalog();
  const { fake, sdk } = fixture();
  const original = { ...fake.product };
  for (const invalid of [
    { metadata: { service: "elsewhere" } },
    { metadata: undefined },
    { tax_code: null },
    { tax_code: { id: "txcd_other" } },
  ]) {
    products[0] = { ...original, ...invalid };
    Object.assign(fake.product, products[0]);
    for (const apply of [false, true])
      await expect(stripeCatalog(env, apply, send)).rejects.toThrow("product and prices");
    await expect(StripeBilling.connect(settings, "http://localhost", sdk)).rejects.toThrow(
      "product and prices",
    );
  }
  expect(changes).toHaveLength(0);
  products[0] = { ...original, tax_code: { id: "txcd_10103001" } };
  Object.assign(fake.product, products[0]);
  await stripeCatalog(env, false, send);
  await StripeBilling.connect(settings, "http://localhost", sdk);
});
