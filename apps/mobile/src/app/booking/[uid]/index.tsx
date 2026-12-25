import type { Booking } from "@marscal/contracts";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, RefreshControl, ScrollView, View } from "react-native";
import { answer, day, guests, joinLabel, joinLink, place, timeRange, webLink } from "@/lib/format";
import { useAccount } from "@/lib/session";
import { useLoad } from "@/lib/use-load";
import { Badge, Button, Card, ErrorNote, IconButton, Loading, Row, Text } from "@/ui";
import { Section } from "@/ui/screen";
import { space, useColors } from "@/ui/theme";

const STATUS = {
  pending: ["Waiting for you", "warning"],
  accepted: ["Confirmed", "success"],
  cancelled: ["Cancelled", "muted"],
  rejected: ["Declined", "muted"],
} as const;

type Guest = Booking["attendees"][number];

function GuestCard({ guest, booking }: { guest: Guest; booking: Booking }) {
  const phone = typeof guest.responses.phone === "string" ? guest.responses.phone : "";
  const number = phone.replace(/[^\d+]/g, "");
  const labels = new Map(booking.questions.map((q) => [q.id, q.label]));
  const answers = Object.entries(guest.responses).filter(([, value]) => answer(value));
  return (
    <Card>
      <Row
        first
        title={guest.name}
        detail={guest.cancelled ? `${guest.email}\nCancelled` : guest.email}
        right={
          <View style={{ flexDirection: "row", gap: space.xs }}>
            {number ? (
              <IconButton
                name="phone"
                label={`Call ${guest.name}`}
                onPress={() => void Linking.openURL(`tel:${number}`)}
              />
            ) : null}
            <IconButton
              name="mail"
              label={`Write to ${guest.name}`}
              onPress={() => void Linking.openURL(`mailto:${encodeURIComponent(guest.email)}`)}
            />
          </View>
        }
      />
      {guest.notes ? <Row title="Notes" detail={guest.notes} /> : null}
      {answers.map(([id, value]) => (
        <Row
          key={id}
          title={labels.get(id) ?? (id === "phone" ? "Phone" : id)}
          detail={answer(value)}
        />
      ))}
    </Card>
  );
}

export default function BookingScreen() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { api, me } = useAccount();
  const router = useRouter();
  const colors = useColors();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>();
  const { data, error, refreshing, refresh, reload } = useLoad(
    useCallback(() => api.booking(uid), [api, uid]),
  );

  if (!data)
    return (
      <View style={{ padding: space.l }}>
        {error ? <ErrorNote error={error} onRetry={() => void reload()} /> : <Loading />}
      </View>
    );

  const approve = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      await api.bookingAction(uid, "confirm");
      await reload();
    } catch (err) {
      setFailed(err);
    } finally {
      setBusy(false);
    }
  };
  const close = (action: "cancel" | "reject" | "request-reschedule") =>
    router.push({ pathname: "/booking/[uid]/close", params: { uid, action } });

  const [status, tone] = STATUS[data.status];
  const open = Date.parse(data.endAt) > Date.now();
  const join = joinLink(data);
  const address = data.location.kind === "in_person" ? data.location.value : "";
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: space.l, paddingBottom: space.xxl, gap: space.l }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void refresh()}
          tintColor={colors.muted}
        />
      }
    >
      <ErrorNote error={error ?? failed} />
      <View style={{ gap: space.s, alignItems: "flex-start" }}>
        <Badge label={status} tone={tone} />
        <Text type="title">{data.eventTypeTitle ?? data.title}</Text>
        <Text type="figure" tone="text2">
          {`${day(data.startAt, me)}\n${timeRange(data, me)}`}
        </Text>
      </View>
      {join ? (
        <Button
          kind="primary"
          icon="video"
          label={joinLabel(data)}
          onPress={() => void Linking.openURL(join)}
        />
      ) : null}
      {data.status === "pending" && open ? (
        <View style={{ flexDirection: "row", gap: space.m }}>
          <Button
            kind="primary"
            label="Approve"
            busy={busy}
            onPress={() => void approve()}
            style={{ flex: 1 }}
          />
          <Button
            label="Decline"
            disabled={busy}
            onPress={() => close("reject")}
            style={{ flex: 1 }}
          />
        </View>
      ) : null}
      <Card>
        <Row
          first
          title={place(data)}
          detail={address || (webLink(data.location.value) ?? undefined)}
          right={
            address ? (
              <IconButton
                name="pin"
                label="Open in Maps"
                onPress={() =>
                  void Linking.openURL(`https://maps.apple.com/?q=${encodeURIComponent(address)}`)
                }
              />
            ) : undefined
          }
        />
        {data.hosts.length > 1 ? (
          <Row title="Hosts" detail={data.hosts.map((h) => h.user.name).join(", ")} />
        ) : null}
        {data.cancellationReason ? <Row title="Reason" detail={data.cancellationReason} /> : null}
      </Card>
      <Section title={data.attendees.length === 1 ? "Guest" : "Guests"}>
        <View style={{ gap: space.m }}>
          {data.attendees.map((guest) => (
            <GuestCard key={guest.id} guest={guest} booking={data} />
          ))}
        </View>
      </Section>
      {data.status === "accepted" && open ? (
        <View style={{ gap: space.m }}>
          <Button label="Ask for another time" onPress={() => close("request-reschedule")} />
          <Button kind="danger" label="Cancel booking" onPress={() => close("cancel")} />
          <Text type="small" tone="muted" style={{ textAlign: "center" }}>
            {`Both send an email to ${guests(data)}.`}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
