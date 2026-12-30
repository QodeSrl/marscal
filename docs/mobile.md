# Mobile app

The app for iOS and Android is in `apps/mobile`. It is made with [Expo](https://docs.expo.dev) and
React Native, and both systems share all of the code. It covers what people do away from their desk:
bookings, links, weekly hours, time away and notifications. Everything else opens on the web.

## Run it

Start the [local services](development.md), then one of these:

```sh
pnpm --filter @marscal/mobile ios       # needs Xcode 26.4 or later and CocoaPods
pnpm --filter @marscal/mobile android   # needs JDK 17 and the Android SDK
```

For Android set `ANDROID_HOME` to the folder of the SDK, which is `~/Library/Android/sdk` on a Mac.
It needs the platform 37, the build tools 37.0.0, the NDK 27.1.12297006 and CMake 3.30.5.

The command makes the native project, installs the app in a simulator and reloads it when the code
changes. The first time takes several minutes. The app has its own native parts, so it does not run
in Expo Go. Xcode 27 shows the simulator in the app Device Hub. A warning at the bottom of the screen can catch the taps of the whole screen: close it.

In the app choose **Use your own server** and enter `http://localhost:5180`. An Android emulator
first needs `adb reverse tcp:5180 tcp:5180`. Any other server needs HTTPS.

The folders `ios` and `android` are made from `app.config.ts` and are not in Git. Change the
configuration, never those folders.

## Where things are

- Screens: `src/app`, one file for each address.
- Server, sign in, notifications and dates: `src/lib`.
- Colours, type and components: `src/ui`. The values are those of the
  [design system](design-system.md).
- What a phone may do: `apps/api/src/auth/devices.ts`. A new request in the app also needs a line
  there, and a test.

`pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` include the app. The build makes the
JavaScript for both systems. It does not compile the native projects.

## Notifications

They need the accounts that publish the app:

1. Apple: a key for the Apple Push Notification service, from the developer account.
2. Google: a Firebase project with the Android app `io.marscal.app`. Save its
   `google-services.json` in `apps/mobile`, where Git ignores it, before making the Android app.
3. The server: the keys in [Configuration](configuration.md#notifications-on-phones).

Without those accounts the iPhone simulator can still show one, to try what a tap opens. Turn on
notifications in the app, then use the `uid` of a booking:

```sh
echo '{"aps":{"alert":{"title":"Booking moved"}},"body":{"bookingUid":"UID"}}' |
  xcrun simctl push booted io.marscal.app -
```

Try the real ones on a real phone before each release.

## Publish

Maintainers only. The identifier `io.marscal.app` is the same in both stores and never changes. The
version comes from `package.json`, like in the other packages. The build number follows from it. For
the second upload of the same version set `APP_BUILD=2`.

```sh
pnpm --filter @marscal/mobile release android   # release/marscal-<version>.aab
pnpm --filter @marscal/mobile release ios       # release/Marscal.ipa
```

- Android needs `ANDROID_UPLOAD_KEYSTORE`, a keystore with the key `upload`, and
  `ANDROID_UPLOAD_PASSWORD`. Google Play signs the app for the phones with its own key.
- iOS needs `APPLE_TEAM_ID` and Xcode signed in to that team.

The commands upload nothing. Reviewers cannot read a mailbox: give them the account of
`MARSCAL_REVIEW_EMAIL`, described in [Configuration](configuration.md#sign-in).

Both stores ask that people can delete their account from the app. The request goes to whoever runs
the server, see `apps/api/src/modules/account-deletion.ts`.
