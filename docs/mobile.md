# Mobile app

The app for iOS and Android is in `apps/mobile`. It is made with [Expo](https://docs.expo.dev) and
React Native, and both systems share all of the code. It covers what people do away from their desk:
bookings, links, weekly hours, time away and notifications. Everything else opens on the web.

## Run it

Start the [local services](development.md), then one of these:

```sh
pnpm --filter @marscal/mobile ios       # needs Xcode
pnpm --filter @marscal/mobile android   # needs a JDK and the Android SDK
```

The command makes the native project, installs the app in a simulator and reloads it when the code
changes. The app has its own native parts, so it does not run in Expo Go.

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

Simulators have no notification address. Try notifications on a real phone.

## Publish

Maintainers only. The identifier `io.marscal.app` is the same in both stores and never changes. The
version comes from `package.json`, like in the other packages. Each upload to a store also needs a
higher build number.
