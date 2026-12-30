import type { PushAddress } from "@marscal/contracts";
import * as Application from "expo-application";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { Api } from "./api";

/** The same channel as in apps/api/src/notifications/push.ts. */
const CHANNEL = "bookings";

/**
 * Whether this server has the keys for this phone. One without them must not make people allow
 * notifications that never come. Servers before 0.4 do not say, and none of them has the keys.
 */
export async function serverCanPush(api: Api): Promise<boolean> {
  const { phoneNotifications } = await api.config();
  return !!phoneNotifications?.[Platform.OS === "ios" ? "ios" : "android"];
}

/** `unavailable`: this server, or this phone, has no notification service. */
export type PushState = "on" | "off" | "blocked" | "unavailable";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function pushAllowed(): Promise<{ granted: boolean; canAsk: boolean }> {
  const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  return { granted, canAsk: canAskAgain };
}

async function address(): Promise<PushAddress["push"]> {
  const { type, data } = await Notifications.getDevicePushTokenAsync();
  const token = String(data);
  if (type === "android") return { service: "fcm", token };
  // Builds from Xcode have another address, which only Apple's test service knows.
  const environment = await Application.getIosPushNotificationServiceEnvironmentAsync();
  return { service: environment === "development" ? "apns_sandbox" : "apns", token };
}

/** Asks for permission when needed, and tells the server where to find this phone. */
export async function turnOnPush(api: Api, ask: boolean): Promise<PushState> {
  if (Platform.OS === "android")
    // Android asks for permission only once there is a channel.
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "Bookings",
      importance: Notifications.AndroidImportance.HIGH,
    });
  let { granted } = await Notifications.getPermissionsAsync();
  if (!granted && ask) ({ granted } = await Notifications.requestPermissionsAsync());
  if (!granted) return "blocked";
  // Simulators, and Android builds without the file from Firebase, have no address.
  const push = await address().catch(() => null);
  if (!push) return "unavailable";
  return (await api.setPush(push)).available ? "on" : "unavailable";
}
