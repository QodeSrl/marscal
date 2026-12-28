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
  const cursors: (string | null)[] = [];
  const send: typeof fetch = async (input, init) => {
    const { pathname: path, searchParams } = new URL(String(input));
    expect(init?.redirect).toBe("error");
    if (path === "/v1/account") return Response.json(account);
    if (init?.method === "GET") {
      if (path === "/v1/prices") return Response.json({ data: prices, has_more: false });
      expect(path).toBe("/v1/products");
      expect(searchParams.get("limit")).toBe("100");
      const cursor = searchParams.get("starting_after");
      cursors.push(cursor);
      const start = cursor ? products.findIndex((p) => p.id === cursor) + 1 : 0;
      if (cursor) expect(start).toBeGreaterThan(0);
      return Response.json({
        data: products.slice(start, start + 100),
        has_more: start + 100 < products.length,
      });
    }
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
  return { send, changes, prices, products, account, cursors };
}

it("rejects live credentials and another account in the sandbox before any write", async () => {
  const mock = catalog();
  await expect(
    stripeCatalog({ ...env, MARSCAL_STRIPE_TEST_KEY: "sk_live_example" }, true, mock.send),
  ).rejects.toThrow("selected mode");
  await expect(
    stripeCatalog({ ...env, MARSCAL_STRIPE_SANDBOX_ID: "acct_elsewhere" }, true, mock.send),
  ).rejects.toThrow("dedicated");
  const other = catalog("Other service");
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

it("requires the exact configured live display name and account ID at startup and in the catalogue", async () => {
  const name = "Example Payments";
  const live = { ...liveEnv, MARSCAL_STRIPE_ACCOUNT_NAME: name };
  const { send, account, changes } = catalog(name, true);
  const { fake, sdk } = fixture(true);
  const config = { ...settings, live: true, key: live.MARSCAL_STRIPE_LIVE_KEY, accountName: name };
  const connect = () => StripeBilling.connect(config, "https://cloud.example.test", sdk);
  for (const display of ["Marscal", "Example payments", `${name} `, `${name} Marscal`, ""]) {
    account.settings.dashboard.display_name = display;
    fake.accountName = display;
    for (const apply of [false, true])
      await expect(stripeCatalog(live, apply, send)).rejects.toThrow("Stripe account");
    await expect(connect()).rejects.toThrow("Stripe account");
  }
  account.settings.dashboard.display_name = name;
  fake.accountName = name;
  for (const apply of [false, true]) {
    await expect(stripeCatalog(liveEnv, apply, send)).rejects.toThrow("Stripe account");
    await expect(
      stripeCatalog({ ...live, MARSCAL_STRIPE_ACCOUNT_ID: "acct_other" }, apply, send),
    ).rejects.toThrow("Stripe account");
  }
  await expect(
    StripeBilling.connect({ ...config, account: "acct_other" }, "https://cloud.example.test", sdk),
  ).rejects.toThrow("Stripe account");
  await stripeCatalog(live, false, send);
  expect(changes).toHaveLength(0);
  await stripeCatalog(live, true, send);
  expect(changes).toEqual(["/v1/products", "/v1/prices", "/v1/prices"]);
  await connect();
});

it("does not use a blank live name as a fallback or override sandbox selection", async () => {
  for (const name of ["", "  "]) {
    const mock = catalog("Marscal", true);
    await expect(
      stripeCatalog({ ...liveEnv, MARSCAL_STRIPE_ACCOUNT_NAME: name }, true, mock.send),
    ).rejects.toThrow("ACCOUNT_NAME");
    expect(mock.changes).toHaveLength(0);
  }
  const sandbox = { ...env, MARSCAL_STRIPE_ACCOUNT_NAME: "Other service" };
  await stripeCatalog(sandbox, false, catalog().send);
  await expect(stripeCatalog(sandbox, true, catalog("Other service").send)).rejects.toThrow(
    "dedicated",
  );
});

it("reads every product page before creating or reusing the Team product", async () => {
  const { send, changes, products, cursors } = catalog("Marscal", true);
  const others = Array.from({ length: 205 }, (_, i) => ({ id: `prod_other_${i}`, name: "Other" }));
  products.push(...others);
  products.push({ id: "prod_unrelated", name: "Marscal Team" });
  await expect(stripeCatalog(liveEnv, true, send)).rejects.toThrow("product and prices");
  expect(changes).toHaveLength(0);
  products.pop();
  cursors.length = 0;
  const created = await stripeCatalog(liveEnv, true, send);
  expect(cursors).toEqual([null, "prod_other_99", "prod_other_199"]);
  expect(changes).toEqual(["/v1/products", "/v1/prices", "/v1/prices"]);
  expect(await stripeCatalog(liveEnv, true, send)).toEqual(created);
  expect(changes).toHaveLength(3);
  expect(products.slice(0, 205)).toEqual(others);
  products.unshift({ id: "prod_other_team", name: "MARSCAL TEAM" });
  for (const apply of [false, true])
    await expect(stripeCatalog(liveEnv, apply, send)).rejects.toThrow(
      "Review all existing products",
    );
  expect(changes).toHaveLength(3);
});

it("stops without writes when Stripe repeats or omits the next product cursor", async () => {
  for (const data of [[], [{ id: "prod_other", name: "Other" }]]) {
    const { send, changes } = catalog("Marscal", true);
    let pages = 0;
    const stuck: typeof fetch = async (input, init) => {
      if (new URL(String(input)).pathname === "/v1/products" && init?.method === "GET") {
        if (++pages > 2) throw new Error("Repeated page requested");
        return Response.json({ data, has_more: true });
      }
      return send(input, init);
    };
    await expect(stripeCatalog(liveEnv, true, stuck)).rejects.toThrow("product");
    expect(changes).toHaveLength(0);
  }
});
