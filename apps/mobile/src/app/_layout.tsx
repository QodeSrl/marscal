import { HostGrotesk_400Regular } from "@expo-google-fonts/host-grotesk/400Regular";
import { HostGrotesk_500Medium } from "@expo-google-fonts/host-grotesk/500Medium";
import { SpaceGrotesk_400Regular } from "@expo-google-fonts/space-grotesk/400Regular";
import { SpaceGrotesk_500Medium } from "@expo-google-fonts/space-grotesk/500Medium";
import { useFonts } from "expo-font";
import * as Notifications from "expo-notifications";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useColorScheme, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SessionProvider, useSession } from "@/lib/session";
import { Button, ErrorNote, Loading } from "@/ui";
import { fonts, space, useColors } from "@/ui/theme";

void SplashScreen.preventAutoHideAsync();

/** A tap on a notification opens its booking, once. */
function useNotificationTap(ready: boolean) {
  const router = useRouter();
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!ready || !response) return;
    Notifications.clearLastNotificationResponse();
    const uid = response.notification.request.content.data?.bookingUid;
    if (typeof uid === "string" && /^[\w-]{6,64}$/.test(uid))
      router.push({ pathname: "/booking/[uid]", params: { uid } });
  }, [ready, response, router]);
}

/** Signed in, but the account is not here yet. */
function Connecting() {
  const { error, reload, signOut } = useSession();
  const colors = useColors();
  return (
    <SafeAreaView style={{ flex: 1, justifyContent: "center", backgroundColor: colors.bg }}>
      {error ? (
        <View style={{ gap: space.l, padding: space.xl }}>
          <ErrorNote error={error} onRetry={() => void reload()} />
          <Button kind="plain" label="Sign out" onPress={() => void signOut()} />
        </View>
      ) : (
        <Loading />
      )}
    </SafeAreaView>
  );
}

function Screens() {
  const { saved, me } = useSession();
  const colors = useColors();
  useNotificationTap(!!me);
  if (saved && !me) return <Connecting />;
  return (
    <Stack
      screenOptions={{
        headerTitleStyle: { fontFamily: fonts.display },
        headerTintColor: colors.text,
        headerBackButtonDisplayMode: "minimal",
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={!me}>
        <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade" }} />
      </Stack.Protected>
      <Stack.Protected guard={!!me}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "Marscal" }} />
        <Stack.Screen name="booking/[uid]/index" options={{ title: "Booking" }} />
        <Stack.Screen name="booking/[uid]/close" options={{ title: "", presentation: "modal" }} />
        <Stack.Screen
          name="booking/[uid]/propose"
          options={{ title: "Propose new times", presentation: "modal" }}
        />
        <Stack.Screen name="hours" options={{ title: "Weekly hours" }} />
        <Stack.Screen name="time-away" options={{ title: "Time away", presentation: "modal" }} />
      </Stack.Protected>
    </Stack>
  );
}

function App() {
  const { saved } = useSession();
  const scheme = useColorScheme();
  const [loaded, failed] = useFonts({
    HostGrotesk_400Regular,
    HostGrotesk_500Medium,
    SpaceGrotesk_400Regular,
    SpaceGrotesk_500Medium,
  });
  // Without its fonts the app still works, on those of the system.
  const ready = saved !== undefined && (loaded || !!failed);
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  if (!ready) return null;
  return (
    <ThemeProvider value={scheme === "dark" ? DarkTheme : DefaultTheme}>
      <StatusBar style="auto" />
      <Screens />
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <SessionProvider>
      <App />
    </SessionProvider>
  );
}
