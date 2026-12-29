import * as SecureStore from "expo-secure-store";

/** What the phone remembers, in the Keychain or the Android Keystore. */
export interface Saved {
  server: string;
  token: string;
  /** The person wants notifications; the phone's own permission is separate. */
  push: boolean;
}

const KEY = "marscal.session";
// Readable for a notification while the phone is locked, and never copied to another phone.
const OPTIONS = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export async function load(): Promise<Saved | null> {
  try {
    const text = await SecureStore.getItemAsync(KEY, OPTIONS);
    return text ? (JSON.parse(text) as Saved) : null;
  } catch {
    // Android loses the key when a phone is restored: the person signs in again.
    return null;
  }
}

export const save = (value: Saved) => SecureStore.setItemAsync(KEY, JSON.stringify(value), OPTIONS);

export const clear = () => SecureStore.deleteItemAsync(KEY, OPTIONS);
