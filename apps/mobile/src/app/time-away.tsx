import { useRouter } from "expo-router";
import { DateTime } from "luxon";
import { useState } from "react";
import { ScrollView } from "react-native";
import { awayPeriod } from "@/lib/format";
import { useAccount } from "@/lib/session";
import { Button, Card, ErrorNote, Input, Row, Text } from "@/ui";
import { DateField } from "@/ui/date-field";
import { space } from "@/ui/theme";

const show = (d: Date) => DateTime.fromJSDate(d).setLocale("en").toFormat("ccc d LLL yyyy");

export default function TimeAwayScreen() {
  const { api, me } = useAccount();
  const router = useRouter();
  const [first, setFirst] = useState(() => new Date());
  const [last, setLast] = useState(() => new Date());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const period = awayPeriod(first, last, me.timezone);
      await api.addTimeAway({ ...period, ...(reason.trim() ? { reason: reason.trim() } : {}) });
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
      <Text tone="text2">
        Guests cannot book you on these days. Bookings you already have stay as they are.
      </Text>
      <Card>
        <Row
          first
          title="First day"
          right={
            <DateField
              mode="date"
              label="First day"
              value={first}
              text={show(first)}
              onChange={(date) => {
                setFirst(date);
                if (date > last) setLast(date);
              }}
            />
          }
        />
        <Row
          title="Last day"
          right={
            <DateField
              mode="date"
              label="Last day"
              value={last}
              text={show(last)}
              minimum={first}
              onChange={setLast}
            />
          }
        />
      </Card>
      <Input
        label="Reason (optional)"
        hint="Guests see it on your booking page."
        value={reason}
        onChangeText={setReason}
        maxLength={500}
      />
      <ErrorNote error={error} />
      <Button kind="primary" label="Add time away" busy={busy} onPress={() => void save()} />
      <Button kind="plain" label="Go back" disabled={busy} onPress={() => router.back()} />
    </ScrollView>
  );
}
