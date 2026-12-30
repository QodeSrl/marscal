import { existsSync } from "node:fs";
import type { ExpoConfig } from "expo/config";
import {
  AndroidConfig,
  withAndroidColors,
  withAndroidColorsNight,
  withAndroidStyles,
  withAppBuildGradle,
} from "expo/config-plugins";
import { version } from "./package.json";

/** The same as APP_ID in packages/contracts/src/devices.ts. The stores never let it change. */
const APP_ID = "io.marscal.app";
/** From the Firebase console. Without it Android builds work, but get no notifications. */
const GOOGLE_SERVICES = "./google-services.json";

/**
 * Stores refuse a number they have seen, and Android compares it between versions: 0.4.0 is 40001,
 * and the second upload of the same version 40002. Set APP_BUILD for that one.
 */
const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
const BUILD = (major * 10_000 + minor * 100 + patch) * 100 + Number(process.env.APP_BUILD ?? 1);

/** Signs the release with the upload key, when scripts/release.mjs names one. */
function withUploadKey(config: ExpoConfig): ExpoConfig {
  return withAppBuildGradle(config, (c) => {
    const debug = "signingConfig signingConfigs.debug";
    const release = c.modResults.contents.lastIndexOf(debug);
    const configs = "signingConfigs {";
    if (release < 0 || !c.modResults.contents.includes(configs))
      throw new Error("app/build.gradle has changed: check withUploadKey in app.config.ts");
    const named = 'System.getenv("ANDROID_UPLOAD_KEYSTORE")';
    c.modResults.contents = (
      c.modResults.contents.slice(0, release) +
      `signingConfig ${named} ? signingConfigs.upload : signingConfigs.debug` +
      c.modResults.contents.slice(release + debug.length)
    ).replace(
      configs,
      `${configs}
        upload {
            if (${named}) {
                storeFile file(${named})
                storePassword System.getenv("ANDROID_UPLOAD_PASSWORD")
                keyAlias "upload"
                keyPassword System.getenv("ANDROID_UPLOAD_PASSWORD")
            }
        }`,
    );
    return c;
  });
}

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
    buildNumber: String(BUILD),
    appleTeamId: process.env.APPLE_TEAM_ID,
    supportsTablet: false,
    icon: { light: "./assets/icon.png", dark: "./assets/icon-dark.png" },
    // Only HTTPS and the system's own encryption.
    config: { usesNonExemptEncryption: false },
  },
  android: {
    package: APP_ID,
    versionCode: BUILD,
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

export default withUploadKey(withAccent(config));
