import type { OutOfOffice } from "@marscal/contracts";
import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Alert } from "react-native";
import { awayDays, weeklyHours } from "@/lib/format";
import { useAccount } from "@/lib/session";
import { useLoad } from "@/lib/use-load";
import { Badge, Card, ErrorNote, Icon, IconButton, Loading, Row, Text } from "@/ui";
import { Section, TabScreen } from "@/ui/screen";
import { space } from "@/ui/theme";

export default function AvailabilityScreen() {
  const { api, me } = useAccount();
  const router = useRouter();
  const [failed, setFailed] = useState<unknown>();
  const { data, setData, error, refreshing, refresh, reload } = useLoad(
    useCallback(async () => {
      const [schedules, away] = await Promise.all([api.schedules(), api.timeAway()]);
      return { schedules, away };
    }, [api]),
  );

  const remove = (entry: OutOfOffice) =>
    Alert.alert("Delete this time away?", `${awayDays(entry, me)}. Guests can book it again.`, [
      { text: "Keep", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setFailed(undefined);
          api
            .deleteTimeAway(entry.id)
            .then(
              () => setData((d) => d && { ...d, away: d.away.filter((a) => a.id !== entry.id) }),
              setFailed,
            );
        },
      },
    ]);

  const away = data?.away.filter((a) => Date.parse(a.end) > Date.now()) ?? [];
  return (
    <TabScreen title="Availability" refreshing={refreshing} onRefresh={() => void refresh()}>
      <ErrorNote error={error} onRetry={() => void reload()} />
      <ErrorNote error={failed} />
      {!data && !error ? <Loading /> : null}
      {data ? (
        <>
          <Section title="Weekly hours">
            <Card>
              {data.schedules.map((schedule, i) => (
                <Row
                  key={schedule.id}
                  first={i === 0}
                  title={schedule.name}
                  detail={weeklyHours(schedule.rules, me.timeFormat)}
                  onPress={() => router.push({ pathname: "/hours", params: { id: schedule.id } })}
                  right={
                    <>
                      {schedule.isDefault && data.schedules.length > 1 ? (
                        <Badge label="Default" tone="muted" />
                      ) : null}
                      <Icon name="chevron" size={16} />
                    </>
                  }
                />
              ))}
            </Card>
          </Section>
          <Section
            title="Time away"
            action={
              <IconButton
                name="plus"
                label="Add time away"
                onPress={() => router.push("/time-away")}
              />
            }
          >
            {away.length ? (
              <Card>
                {away.map((entry, i) => (
                  <Row
                    key={entry.id}
                    first={i === 0}
                    title={awayDays(entry, me)}
                    detail={entry.reason || undefined}
                    right={
                      <IconButton
                        name="close"
                        label={`Delete ${awayDays(entry, me)}`}
                        onPress={() => remove(entry)}
                      />
                    }
                  />
                ))}
              </Card>
            ) : (
              <Card style={{ padding: space.l }}>
                <Text tone="muted">
                  Nothing planned. Guests cannot book you while you are away.
                </Text>
              </Card>
            )}
          </Section>
        </>
      ) : null}
    </TabScreen>
  );
}
