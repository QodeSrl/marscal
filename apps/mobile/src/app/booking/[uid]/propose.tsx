import type { Booking } from "@marscal/contracts";
import { useLocalSearchParams, useRouter } from "expo-router";
import { DateTime } from "luxon";
import { useCallback, useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { ApiError } from "@/lib/api";
import { moment, theirTime, time } from "@/lib/format";
import {
  booker,
  byDate,
  MAX_TIMES,
  monthOf,
  monthRange,
  moveMonth,
  stillOpen,
  toggleTime,
} from "@/lib/proposal";
import { useAccount } from "@/lib/session";
import { useLoad } from "@/lib/use-load";
import { Button, Card, Choice, ErrorNote, IconButton, Input, Loading, Row, Text } from "@/ui";
import { Section } from "@/ui/screen";
import { space } from "@/ui/theme";

const date = (iso: string, format: string) =>
  DateTime.fromISO(iso, { zone: "utc" }).setLocale("en").toFormat(format);

const DAY_WIDTH = 56;

/** The host's own open times: a month, its days, and up to three times. */
function Picker({ booking }: { booking: Booking }) {
  const { api, me } = useAccount();
  const router = useRouter();
  const { uid } = booking;
  const current = monthOf(new Date().toISOString(), me);
  const [month, setMonth] = useState(() => monthOf(booking.startAt, me));
  const [picked, setPicked] = useState<string>();
  const [starts, setStarts] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>();
  const strip = useRef<ScrollViewInstance>(null);
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const { slots } = await api.proposalSlots(uid, monthRange(month, me));
      // A chosen time that somebody booked meanwhile is not a choice any more.
      setStarts((chosen) => stillOpen(chosen, month, slots, me));
      return { month, days: byDate(slots, me) };
    }, [api, uid, month, me]),
  );

  const guest = booker(booking);
  const name = guest?.name ?? "The guest";
  // While another month loads, the days of the one before are not an answer.
  const days = data?.month === month ? data.days : undefined;
  const dates = [...(days?.keys() ?? [])];
  // Until the host picks a day: the one of the meeting, or the next with open times.
  const meeting = DateTime.fromISO(booking.startAt, { zone: me.timezone }).toISODate() ?? "";
  const day = picked && days?.has(picked) ? picked : (dates.find((d) => d >= meeting) ?? dates[0]);
  const go = (by: number) => {
    setPicked(undefined);
    setMonth(moveMonth(month, by));
  };

  const send = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      const text = message.trim();
      await api.proposeTimes(uid, { starts, ...(text ? { message: text } : {}) });
      router.back();
    } catch (err) {
      setFailed(err);
      setBusy(false);
      // Somebody booked one of them: read the calendar again.
      if (err instanceof ApiError && err.code === "slot_unavailable") await reload();
    }
  };

  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: space.l, paddingBottom: space.xxl, gap: space.l }}
    >
      <Text tone="text2">
        {`${name} can accept one, pick another time or decline. ${
          booking.status === "pending"
            ? "A time they accept is confirmed right away."
            : `The meeting stays on ${moment(booking.startAt, me)} until then.`
        }`}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text type="heading" style={{ flex: 1 }}>
          {date(month, "LLLL yyyy")}
        </Text>
        <IconButton
          name="back"
          label="Previous month"
          disabled={month <= current}
          onPress={() => go(-1)}
        />
        <IconButton name="chevron" label="Next month" onPress={() => go(1)} />
      </View>
      {days && day ? (
        <>
          <ScrollView
            // Another month starts again, at its own day.
            key={month}
            ref={strip}
            horizontal
            onContentSizeChange={() =>
              strip.current?.scrollTo({
                // One day before it stays in sight.
                x: Math.max(0, dates.indexOf(day) - 1) * (DAY_WIDTH + space.s),
                animated: false,
              })
            }
            showsHorizontalScrollIndicator={false}
            // To the edges of the screen, so it is clear that there is more.
            style={{ marginHorizontal: -space.l }}
            contentContainerStyle={{ paddingHorizontal: space.l, gap: space.s }}
          >
            {dates.map((d) => (
              <Choice
                key={d}
                label={date(d, "cccc d LLLL")}
                text={date(d, "ccc\nd")}
                selected={d === day}
                onPress={() => setPicked(d)}
                style={{ width: DAY_WIDTH, minHeight: 60 }}
              />
            ))}
          </ScrollView>
          <Text type="strong">{date(day, "cccc d LLLL")}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", margin: -space.xs }}>
            {days.get(day)?.map((start) => {
              const selected = starts.includes(start);
              return (
                <View key={start} style={{ width: "33.33%", padding: space.xs }}>
                  <Choice
                    label={moment(start, me)}
                    text={time(start, me)}
                    selected={selected}
                    disabled={!selected && starts.length >= MAX_TIMES}
                    onPress={() => setStarts(toggleTime(starts, start))}
                  />
                </View>
              );
            })}
          </View>
        </>
      ) : error ? (
        <ErrorNote error={error} onRetry={() => void reload()} />
      ) : days ? (
        <Text tone="muted">No open times this month.</Text>
      ) : (
        <Loading />
      )}
      <Section title={`Times to propose (${starts.length} of ${MAX_TIMES})`}>
        {starts.length ? (
          <Card>
            {starts.map((start, i) => (
              <Row
                key={start}
                first={i === 0}
                title={moment(start, me)}
                detail={(guest && theirTime(start, guest, me)) ?? undefined}
                right={
                  <IconButton
                    name="close"
                    label={`Remove ${moment(start, me)}`}
                    onPress={() => setStarts(toggleTime(starts, start))}
                  />
                }
              />
            ))}
          </Card>
        ) : null}
        <Text type="small" tone="muted">
          {starts.length
            ? `These times are not held for ${name}. Without an answer the offer ends before the meeting.`
            : `Pick up to ${MAX_TIMES} times.`}
        </Text>
      </Section>
      <Input
        label="Message for the guest (optional)"
        onChangeText={setMessage}
        maxLength={1000}
        multiline
      />
      <ErrorNote error={failed} />
      <Button
        kind="primary"
        label="Send times"
        busy={busy}
        disabled={!starts.length}
        onPress={() => void send()}
      />
      <Button kind="plain" label="Go back" disabled={busy} onPress={() => router.back()} />
    </ScrollView>
  );
}

export default function ProposeScreen() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { api } = useAccount();
  const { data, error, reload } = useLoad(useCallback(() => api.booking(uid), [api, uid]));
  if (data) return <Picker booking={data} />;
  return (
    <View style={{ padding: space.l }}>
      {error ? <ErrorNote error={error} onRetry={() => void reload()} /> : <Loading />}
    </View>
  );
}
