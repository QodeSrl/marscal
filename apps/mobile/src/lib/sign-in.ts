import type { AuthConfig, DeviceToken } from "@marscal/contracts";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { ApiError, request } from "./api";
import { signInAnswer } from "./sign-in-answer";

/** The same as APP_REDIRECT in packages/contracts/src/devices.ts. */
const REDIRECT = "io.marscal.app://signed-in";

const base64url = (base64: string) =>
  base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function secret(): string {
  const bytes = Crypto.getRandomBytes(32);
  return base64url(btoa(String.fromCharCode(...bytes)));
}

function phoneName(): string {
  const name = Device.modelName ?? (Platform.OS === "ios" ? "iPhone" : "Android phone");
  return name.slice(0, 60);
}

/**
 * Opens the phone's browser, where the person signs in as on the web, and returns the session for
 * this phone. Null when the person closes the browser.
 */
export async function signIn(server: string): Promise<string | null> {
  const config = await request<AuthConfig>(server, "GET", "/api/auth/config").catch((err) => {
    if (err instanceof ApiError && err.code === "offline") throw err;
    throw new ApiError(0, "not_marscal", "There is no Marscal at this address.");
  });
  if (typeof config.instanceName !== "string")
    throw new ApiError(0, "not_marscal", "There is no Marscal at this address.");
  if (!config.phoneSignIn)
    throw new ApiError(0, "old_server", "This Marscal needs an update to work with the app.");

  const verifier = secret();
  const state = secret();
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  const query = Object.entries({ challenge: base64url(digest), state, name: phoneName() })
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  const result = await WebBrowser.openAuthSessionAsync(`${server}/app/phone?${query}`, REDIRECT);
  if (result.type !== "success") return null;
  const code = signInAnswer(result.url, state);
  if (!code) throw new ApiError(0, "wrong_answer", "The sign in did not finish. Try again.");
  const { token } = await request<DeviceToken>(server, "POST", "/api/auth/device/token", {
    body: { code, verifier },
  });
  return token;
}
