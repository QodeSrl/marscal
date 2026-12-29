import { existsSync } from "node:fs";
import type { ExpoConfig } from "expo/config";
import {
  AndroidConfig,
  withAndroidColors,
  withAndroidColorsNight,
  withAndroidStyles,
} from "expo/config-plugins";
import { version } from "./package.json";

/** The same as APP_ID in packages/contracts/src/devices.ts. The stores never let it change. */
const APP_ID = "io.marscal.app";
/** From the Firebase console. Without it Android builds work, but get no notifications. */
const GOOGLE_SERVICES = "./google-services.json";

/** The accent of src/ui/theme.ts for the clock, the calendar and the dialogs of Android. */
function withAccent(config: ExpoConfig): ExpoConfig {
  const { assignColorValue } = AndroidConfig.Colors;
  const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles;
  const name = "accent";
  const light = withAndroidColors(config, (c) => {
    c.modResults = assignColorValue(c.modResults, { name, value: "#d42c50" });
    return c;
  });
  const night = withAndroidColorsNight(light, (c) => {
    c.modResults = assignColorValue(c.modResults, { name, value: "#ee4764" });
    return c;
  });
  return withAndroidStyles(night, (c) => {
    c.modResults = assignStylesValue(c.modResults, {
      add: true,
      parent: getAppThemeGroup(),
      name: "colorAccent",
      value: `@color/${name}`,
    });
    return c;
  });
}

const config: ExpoConfig = {
  name: "Marscal",
  slug: "marscal",
  version,
  scheme: APP_ID,
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  platforms: ["ios", "android"],
  ios: {
    bundleIdentifier: APP_ID,
    supportsTablet: false,
    icon: { light: "./assets/icon.png", dark: "./assets/icon-dark.png" },
    // Only HTTPS and the system's own encryption.
    config: { usesNonExemptEncryption: false },
  },
  android: {
    package: APP_ID,
    // The session must not travel in a backup.
    allowBackup: false,
    // Libraries ask for these, but the app stores no files and draws over no other app.
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ],
    adaptiveIcon: {
      foregroundImage: "./assets/icon-foreground.png",
      monochromeImage: "./assets/icon-mono.png",
      backgroundColor: "#fbfaf9",
    },
    ...(existsSync(GOOGLE_SERVICES) ? { googleServicesFile: GOOGLE_SERVICES } : {}),
  },
  plugins: [
    "expo-router",
    ["expo-secure-store", { faceIDPermission: false }],
    "expo-web-browser",
    "@react-native-community/datetimepicker",
    [
      "expo-notifications",
      { icon: "./assets/notification.png", color: "#d42c50", defaultChannel: "bookings" },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/symbol.png",
        imageWidth: 96,
        backgroundColor: "#fbfaf9",
        dark: { backgroundColor: "#0c0c0c" },
      },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default withAccent(config);
