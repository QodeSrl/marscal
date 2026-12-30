import * as Application from "expo-application";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Alert, Linking } from "react-native";
import { date } from "@/lib/format";
import { CLOUD } from "@/lib/server";
import { useAccount, useSession } from "@/lib/session";
import { Avatar, Card, ErrorNote, Icon, Row, Text, Toggle } from "@/ui";
import { Section, TabScreen } from "@/ui/screen";

const PUSH_DETAIL = {
  on: "When somebody books, moves or cancels.",
  off: "When somebody books, moves or cancels.",
  blocked: "Allow them for Marscal in the settings of your phone.",
  unavailable: "This server or this phone cannot send them.",
};

export default function SettingsScreen() {
  const { api, me, server } = useAccount();
  const { push, canPush, setPush, signOut, reload } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const toggle = (on: boolean) =>
    run(async () => {
      if ((await setPush(on)) === "blocked") await Linking.openSettings();
    });

  const cloud = me.deployment === "cloud";
  const asked = me.deletionRequestedAt;
  const askDeletion = () =>
    Alert.alert(
      "Delete your account?",
      cloud
        ? "Within 30 days we delete your account, your booking page and your bookings. Bookings of an organisation stay with it. Cancel an open subscription on the web first. Until then everything works and you can change your mind here."
        : "The administrators of this Marscal get your request. Until they complete it everything works and you can change your mind here.",
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => void run(() => api.requestDeletion().then(reload)),
        },
      ],
    );
  const open = (path: string) => void WebBrowser.openBrowserAsync(path);
  const external = <Icon name="external" size={16} />;

  return (
    <TabScreen title="Settings">
      <ErrorNote error={error} />
      <Card>
        <Row
          first
          title={me.name}
          detail={me.email}
          left={<Avatar name={me.name} image={me.image && server + me.image} />}
        />
        <Row title="Server" detail={server.replace(/^https?:\/\//, "")} />
        <Row title="Time zone" detail={me.timezone.replace(/_/g, " ")} />
      </Card>
      {canPush ? (
        <Card>
          <Row
            first
            title="Notifications"
            detail={PUSH_DETAIL[push]}
            right={
              <Toggle
                accessibilityLabel="Notifications"
                value={push === "on"}
                disabled={busy || push === "unavailable"}
                onValueChange={(on) => void toggle(on)}
              />
            }
          />
        </Card>
      ) : null}
      <Section title="On the web">
        <Card>
          <Row
            first
            title="Open Marscal"
            detail="Event types, calendars, teams and everything else."
            onPress={() => open(`${server}/app`)}
            right={external}
          />
          {server === CLOUD ? (
            <>
              <Row
                title="Privacy"
                onPress={() => open("https://marscal.io/privacy/")}
                right={external}
              />
              <Row
                title="Terms"
                onPress={() => open("https://marscal.io/terms/")}
                right={external}
              />
            </>
          ) : null}
        </Card>
      </Section>
      <Card>
        <Row
          first
          title="Sign out"
          tone="danger"
          onPress={() =>
            Alert.alert(
              "Sign out?",
              push === "on"
                ? "This phone stops getting notifications."
                : "You can sign in again at any time.",
              [
                { text: "Stay", style: "cancel" },
                { text: "Sign out", style: "destructive", onPress: () => void signOut() },
              ],
            )
          }
        />
        {asked === undefined ? null : asked ? (
          <Row
            title="Keep my account"
            detail={
              cloud
                ? `You asked to delete it on ${date(asked, me)}. We complete it within 30 days.`
                : `You asked to delete it on ${date(asked, me)}. An administrator completes it.`
            }
            onPress={busy ? undefined : () => void run(() => api.withdrawDeletion().then(reload))}
          />
        ) : (
          <Row title="Delete account" tone="danger" onPress={busy ? undefined : askDeletion} />
        )}
      </Card>
      <Text type="small" tone="muted" style={{ textAlign: "center" }}>
        {`Marscal ${Application.nativeApplicationVersion ?? ""}`.trim()}
      </Text>
    </TabScreen>
  );
}
