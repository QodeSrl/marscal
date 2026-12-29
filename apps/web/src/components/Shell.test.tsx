import type { Me } from "@marscal/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { MembersPage } from "../pages/app/Members";
import { AuthenticationTab } from "./admin/AuthenticationTab";
import { Shell } from "./Shell";

const security: Me["security"] = {
  enrollmentRequired: false,
  totp: false,
  passkeys: 0,
  recoveryCodesLeft: 0,
  suggest: false,
};
let me: Partial<Me>;
vi.mock("../session", () => ({
  useMe: () => me,
  useSession: () => ({ me, refresh: vi.fn() }),
  useTheme: () => ["system", vi.fn()],
}));
vi.mock("./ui", async (load) => ({
  ...(await load<typeof import("./ui")>()),
  useConfirm: () => vi.fn(),
  useLoad: () => ({
    data: { overview: { available: false, invitations: [] }, canConfigure: false, managed: false },
  }),
}));

afterEach(() => vi.unstubAllGlobals());

function render(path = "/app", overrides: Partial<Me> = {}, View = Shell) {
  vi.stubGlobal("window", { location: { origin: "https://app.example.test" } });
  me = {
    name: "Alex",
    username: "alex",
    organisationSlug: "studio",
    deployment: "cloud",
    isAdmin: true,
    canUpgradeTeam: true,
    authMethod: "email",
    security,
    ...overrides,
  };
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <View />
    </MemoryRouter>,
  );
}

it("links directly to Team from the mobile header and the sidebar", () => {
  const page = render();
  for (const tag of ["header", "aside"]) {
    const region = page.match(new RegExp(`<${tag}[^>]*>(.*?)</${tag}>`, "s"))?.[1];
    expect(region).toContain('href="/app/billing?upgrade=1"');
    expect(region).toContain("Upgrade to Team");
  }
});

it.each([
  ["/app/members?tab=invitations", MembersPage],
  ["/app/authentication", AuthenticationTab],
] as const)("opens Team from %s and keeps Billing available when ineligible", (path, view) => {
  const eligible = render(path, {}, view);
  expect(eligible).toContain('href="/app/billing?upgrade=1"');
  expect(eligible).toContain("Upgrade to Team");
  const existing = render(path, { canUpgradeTeam: false }, view);
  expect(existing).toContain('href="/app/billing"');
  expect(existing).not.toContain("Upgrade to Team");
});

it("only shows the offer for eligible Cloud admins", () => {
  for (const overrides of [
    { isAdmin: false },
    { deployment: "self_hosted" as const },
    { canUpgradeTeam: false },
    { canUpgradeTeam: undefined },
  ]) {
    expect(render("/app", overrides)).not.toContain("Upgrade to Team");
  }
});

it("keeps the offer out of the security gate and Billing itself", () => {
  const locked = render("/app/security", {
    security: { ...security, enrollmentRequired: true },
  });
  expect(locked).not.toContain("Upgrade to Team");
  for (const path of ["/app/billing", "/app/billing/?upgrade=1", "/app/plan"]) {
    expect(render(path)).not.toContain("Upgrade to Team");
  }
});
