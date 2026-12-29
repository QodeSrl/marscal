import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.fn<(url: string, redirect: string) => Promise<{ type: string; url?: string }>>();
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-device", () => ({ modelName: "iPhone 17" }));
vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: (url: string, redirect: string) => browser(url, redirect),
}));
vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "sha256" },
  CryptoEncoding: { BASE64: "base64" },
  getRandomBytes: (n: number) => new Uint8Array(randomBytes(n)),
  digestStringAsync: async (_: string, text: string) =>
    createHash("sha256").update(text).digest("base64"),
}));

const { signIn } = await import("./sign-in");
const SERVER = "https://cal.example.org";
const CODE = "c".repeat(43);

describe("signing in", () => {
  let challenge = "";
  const calls: string[] = [];
  let config: object;

  beforeEach(() => {
    calls.length = 0;
    config = { instanceName: "Marscal", phoneSignIn: true };
    browser.mockImplementation(async (url) => {
      const query = new URL(url).searchParams;
      challenge = query.get("challenge") ?? "";
      return {
        type: "success",
        url: `io.marscal.app://signed-in?code=${CODE}&state=${query.get("state")}`,
      };
    });
    // Checks the proof as apps/api/src/auth/devices.ts does.
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push(url);
      if (url === `${SERVER}/api/auth/config`) return Response.json(config);
      const { code, verifier } = JSON.parse(String(init.body));
      const proof = createHash("sha256").update(verifier).digest("base64url");
      return code === CODE && proof === challenge
        ? Response.json({ token: "mdev_token" })
        : Response.json({ error: "invalid_code", message: "No" }, { status: 400 });
    });
  });

  it("proves to the server that this phone started it", async () => {
    expect(await signIn(SERVER)).toBe("mdev_token");
    const [url, redirect] = browser.mock.lastCall ?? [];
    expect(url).toMatch(
      /^https:\/\/cal\.example\.org\/app\/phone\?challenge=[\w-]{43}&state=[\w-]{43}&name=iPhone%2017$/,
    );
    expect(redirect).toBe("io.marscal.app://signed-in");
  });

  it("stops when the browser is closed or the answer belongs to another sign in", async () => {
    browser.mockResolvedValueOnce({ type: "cancel" });
    expect(await signIn(SERVER)).toBeNull();
    browser.mockResolvedValueOnce({
      type: "success",
      url: `io.marscal.app://signed-in?code=${CODE}&state=someone-else`,
    });
    await expect(signIn(SERVER)).rejects.toThrow("did not finish");
    expect(calls.some((url) => url.endsWith("/device/token"))).toBe(false);
  });

  it("says when the server is too old, instead of opening a page that it does not have", async () => {
    browser.mockClear();
    config = { instanceName: "Marscal" };
    await expect(signIn(SERVER)).rejects.toThrow("needs an update");
    expect(browser).not.toHaveBeenCalled();
  });

  it("never opens the browser on something that is not Marscal", async () => {
    browser.mockClear();
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 200 }));
    await expect(signIn(SERVER)).rejects.toThrow("no Marscal");
    expect(browser).not.toHaveBeenCalled();
  });
});
