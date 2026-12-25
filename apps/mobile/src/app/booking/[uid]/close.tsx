import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView } from "react-native";
import type { HostAction } from "@/lib/api";
import { useAccount } from "@/lib/session";
import { Button, ErrorNote, Input, Text } from "@/ui";
import { space } from "@/ui/theme";

type Closing = Exclude<HostAction, "confirm">;
const ACTIONS: Record<Closing, { title: string; body: string; label: string }> = {
  cancel: {
    title: "Cancel this booking?",
    body: "The time becomes free again. Every guest gets an email.",
    label: "Cancel booking",
  },
  reject: {
    title: "Decline this request?",
    body: "The guest gets an email and the time becomes free again.",
    label: "Decline",
  },
  "request-reschedule": {
    title: "Ask for another time?",
    body: "This booking is cancelled. The guest gets an email with a link to choose a new time.",
    label: "Ask for another time",
  },
};

export default function CloseScreen() {
  const { uid, action } = useLocalSearchParams<{ uid: string; action: string }>();
  const { api } = useAccount();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const kind: Closing = action === "reject" || action === "request-reschedule" ? action : "cancel";
  const { title, body, label } = ACTIONS[kind];

  const send = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api.bookingAction(uid, kind, reason.trim() || undefined);
      router.back();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: space.l, gap: space.l }}
    >
      <Stack.Screen options={{ title: "" }} />
      <Text type="title">{title}</Text>
      <Text tone="text2">{body}</Text>
      <Input
        label="Message for the guest (optional)"
        value={reason}
        onChangeText={setReason}
        maxLength={1000}
        multiline
      />
      <ErrorNote error={error} />
      <Button
        kind={kind === "request-reschedule" ? "primary" : "danger"}
        label={label}
        busy={busy}
        onPress={() => void send()}
      />
      <Button kind="plain" label="Go back" disabled={busy} onPress={() => router.back()} />
    </ScrollView>
  );
}
