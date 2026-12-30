// Makes the file that a store takes, for maintainers. It uploads nothing.
//
//   pnpm --filter @marscal/mobile release android   → release/marscal-<version>.aab
//   pnpm --filter @marscal/mobile release ios       → release/Marscal.ipa
//
// Android: ANDROID_HOME, ANDROID_UPLOAD_KEYSTORE (alias "upload") and ANDROID_UPLOAD_PASSWORD.
// iOS: APPLE_TEAM_ID, and Xcode signed in to that team.
// Both: APP_BUILD=2 for the second upload of the same version.

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import pkg from "../package.json" with { type: "json" };

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "release");
const platform = process.argv[2];

function stop(message) {
  console.error(message);
  process.exit(1);
}
function need(name) {
  if (!process.env[name]) stop(`Set ${name}. See docs/mobile.md.`);
  return process.env[name];
}
function run(command, args, cwd = root) {
  const { status } = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (status !== 0) stop(`${command} failed`);
}

if (platform === "android") {
  need("ANDROID_HOME");
  need("ANDROID_UPLOAD_PASSWORD");
  const key = need("ANDROID_UPLOAD_KEYSTORE");
  if (!isAbsolute(key) || !existsSync(key)) stop("ANDROID_UPLOAD_KEYSTORE is not a file");
  run("pnpm", ["exec", "expo", "prebuild", "--platform", "android", "--clean", "--no-install"]);
  run("./gradlew", ["bundleRelease"], join(root, "android"));
  mkdirSync(out, { recursive: true });
  const file = join(out, `marscal-${pkg.version}.aab`);
  copyFileSync(join(root, "android/app/build/outputs/bundle/release/app-release.aab"), file);
  console.log(file);
} else if (platform === "ios") {
  const teamID = need("APPLE_TEAM_ID");
  run("pnpm", ["exec", "expo", "prebuild", "--platform", "ios", "--clean"]);
  mkdirSync(out, { recursive: true });
  const archive = join(out, "Marscal.xcarchive");
  const options = join(out, "export.plist");
  writeFileSync(
    options,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>teamID</key><string>${teamID}</string>
</dict></plist>
`,
  );
  run("xcodebuild", [
    ...["-workspace", "ios/Marscal.xcworkspace", "-scheme", "Marscal", "-configuration", "Release"],
    ...["-destination", "generic/platform=iOS", "-archivePath", archive],
    ...["-allowProvisioningUpdates", "archive"],
  ]);
  run("xcodebuild", [
    ...["-exportArchive", "-archivePath", archive, "-exportOptionsPlist", options],
    ...["-exportPath", out, "-allowProvisioningUpdates"],
  ]);
  console.log(join(out, "Marscal.ipa"));
} else stop("Name a platform: ios or android");
