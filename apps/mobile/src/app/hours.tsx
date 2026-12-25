import type { Schedule } from "@marscal/contracts";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Switch, View } from "react-native";
import { clock, hoursProblem, type Rule } from "@/lib/format";
import { useAccount } from "@/lib/session";
import { Button, Card, ErrorNote, IconButton, Loading, Text } from "@/ui";
import { DateField } from "@/ui/date-field";
import { space, useColors } from "@/ui/theme";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const WORKDAY = { startMinute: 9 * 60, endMinute: 17 * 60 };

const toDate = (minute: number) => new Date(2000, 0, 1, Math.floor(minute / 60) % 24, minute % 60);
const toMinute = (date: Date) => date.getHours() * 60 + date.getMinutes();

export default function HoursScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, me } = useAccount();
  const router = useRouter();
  const colors = useColors();
  // Read once: a refresh must not replace hours that somebody is changing.
  const [schedule, setSchedule] = useState<Schedule>();
  const [rules, setRules] = useState<Rule[]>([]);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    let current = true;
    api.schedules().then(
      (all) => {
        const found = all.find((s) => s.id === id);
        if (!current) return;
        if (!found) return router.back();
        setSchedule(found);
        setRules(found.rules);
      },
      (err) => current && setError(err),
    );
    return () => {
      current = false;
    };
  }, [api, id, router]);

  const change = (next: Rule[]) => {
    setRules(next);
    setChanged(true);
  };
  const replace = (rule: Rule, next: Partial<Rule>) =>
    change(rules.map((r) => (r === rule ? { ...r, ...next } : r)));

  const problem = hoursProblem(rules);
  const save = async () => {
    if (!schedule) return;
    setBusy(true);
    setError(undefined);
    try {
      const { name, timezone, overrides, isDefault } = schedule;
      await api.updateSchedule(schedule.id, { name, timezone, overrides, isDefault, rules });
      router.back();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  if (!schedule) return error ? <ErrorNote error={error} /> : <Loading />;
  const is24Hour = me.timeFormat === 24;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: space.l, paddingBottom: space.xxl, gap: space.l }}
    >
      <View style={{ gap: space.xs }}>
        <Text type="title">{schedule.name}</Text>
        <Text type="small" tone="muted">
          {`Times in ${schedule.timezone.replace(/_/g, " ")}`}
        </Text>
      </View>
      <Card>
        {DAYS.map((name, i) => {
          const weekday = i + 1;
          const hours = rules.filter((r) => r.weekday === weekday);
          const last = hours.at(-1);
          return (
            <View
              key={name}
              style={{
                gap: space.s,
                padding: space.l,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: colors.border,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
                <Text type="strong" style={{ flex: 1 }}>
                  {name}
                </Text>
                {last && last.endMinute <= 1380 ? (
                  <IconButton
                    name="plus"
                    label={`Add hours on ${name}`}
                    onPress={() => {
                      const startMinute = last.endMinute + 30;
                      const endMinute = Math.min(startMinute + 60, 1435);
                      change([...rules, { weekday, startMinute, endMinute }]);
                    }}
                  />
                ) : null}
                <Switch
                  accessibilityLabel={name}
                  value={hours.length > 0}
                  trackColor={{ true: colors.success }}
                  onValueChange={(on) =>
                    change(
                      on
                        ? [...rules, { weekday, ...WORKDAY }]
                        : rules.filter((r) => r.weekday !== weekday),
                    )
                  }
                />
              </View>
              {hours.map((rule, n) => (
                <View
                  // biome-ignore lint/suspicious/noArrayIndexKey: hours have no identity of their own.
                  key={n}
                  style={{ flexDirection: "row", alignItems: "center", gap: space.s }}
                >
                  <DateField
                    mode="time"
                    label={`${name}, start`}
                    value={toDate(rule.startMinute)}
                    text={clock(rule.startMinute, me.timeFormat)}
                    is24Hour={is24Hour}
                    onChange={(date) => replace(rule, { startMinute: toMinute(date) })}
                  />
                  <Text tone="muted">to</Text>
                  <DateField
                    mode="time"
                    label={`${name}, end`}
                    value={toDate(rule.endMinute)}
                    text={clock(rule.endMinute, me.timeFormat)}
                    is24Hour={is24Hour}
                    // Midnight as an end is the end of the day.
                    onChange={(date) => replace(rule, { endMinute: toMinute(date) || 1440 })}
                  />
                  <View style={{ flex: 1 }} />
                  {hours.length > 1 ? (
                    <IconButton
                      name="close"
                      label={`Remove these hours on ${name}`}
                      onPress={() => change(rules.filter((r) => r !== rule))}
                    />
                  ) : null}
                </View>
              ))}
            </View>
          );
        })}
      </Card>
      {schedule.overrides.length ? (
        <Text type="small" tone="muted">
          Dates with their own hours stay as they are. Change them on the web.
        </Text>
      ) : null}
      <ErrorNote error={error} />
      {problem ? <Text tone="danger">{problem}</Text> : null}
      <Button
        kind="primary"
        label="Save"
        busy={busy}
        disabled={!changed || !!problem}
        onPress={() => void save()}
      />
    </ScrollView>
  );
}
