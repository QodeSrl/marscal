import * as Application from "expo-application";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Alert, Linking } from "react-native";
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
  const { me, server } = useAccount();
  const { push, setPush, signOut } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const toggle = async (on: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      if ((await setPush(on)) === "blocked") await Linking.openSettings();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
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
            Alert.alert("Sign out?", "This phone stops getting notifications.", [
              { text: "Stay", style: "cancel" },
              { text: "Sign out", style: "destructive", onPress: () => void signOut() },
            ])
          }
        />
      </Card>
      <Text type="small" tone="muted" style={{ textAlign: "center" }}>
        {`Marscal ${Application.nativeApplicationVersion ?? ""}`.trim()}
      </Text>
    </TabScreen>
  );
}
