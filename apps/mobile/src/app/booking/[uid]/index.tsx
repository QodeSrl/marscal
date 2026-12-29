import type { Booking } from "@marscal/contracts";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, RefreshControl, ScrollView, View } from "react-native";
import {
  answer,
  day,
  guests,
  isRescheduled,
  joinLabel,
  joinLink,
  moment,
  place,
  status,
  timeRange,
  webLink,
} from "@/lib/format";
import { booker, canPropose } from "@/lib/proposal";
import { useAccount } from "@/lib/session";
import { useLoad } from "@/lib/use-load";
import { Avatar, Badge, Button, Card, ErrorNote, IconButton, Loading, Row, Text } from "@/ui";
import { Section } from "@/ui/screen";
import { space, useColors } from "@/ui/theme";

type Guest = Booking["attendees"][number];

function GuestCard({ guest, booking }: { guest: Guest; booking: Booking }) {
  const phone = typeof guest.responses.phone === "string" ? guest.responses.phone : "";
  const number = phone.replace(/[^\d+]/g, "");
  const labels = new Map(booking.questions.map((q) => [q.id, q.label]));
  const answers = Object.entries(guest.responses).filter(([, value]) => answer(value));
  const about = [
    guest.email,
    guest.cancelled ? "Cancelled" : "",
    guest.addedBy === "host" ? "Added by a host" : guest.addedBy ? "Added by the guest" : "",
  ];
  return (
    <Card>
      <Row
        first
        title={guest.name}
        detail={about.filter(Boolean).join("\n")}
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

/** The times on offer, or how the guest answered the last ones. */
function ProposalCard({
  booking,
  busy,
  onWithdraw,
}: {
  booking: Booking;
  busy: boolean;
  onWithdraw: () => void;
}) {
  const { me } = useAccount();
  const { proposal } = booking;
  if (!proposal) return null;
  const name = booker(booking)?.name ?? "The guest";
  const kept =
    booking.status === "pending"
      ? "The request still waits for you."
      : "The meeting stays at this time.";
  return (
    <Card style={{ padding: space.l, gap: space.s }}>
      {proposal.status === "open" ? (
        <>
          <Text type="strong">{`Waiting for ${name} to choose a time`}</Text>
          <Text type="figure">{proposal.starts.map((s) => moment(s, me)).join("\n")}</Text>
          <Text type="small" tone="muted">
            {`The offer ends ${moment(proposal.expiresAt, me)}.`}
          </Text>
          <Button label="Withdraw" busy={busy} onPress={onWithdraw} />
        </>
      ) : (
        <>
          <Text type="strong">
            {proposal.status === "declined"
              ? `${name} declined the new times`
              : `${name} did not answer about the new times`}
          </Text>
          {proposal.reply ? <Text>{proposal.reply}</Text> : null}
          <Text type="small" tone="muted">
            {kept}
          </Text>
        </>
      )}
    </Card>
  );
}

export default function BookingScreen() {
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { api, me, server } = useAccount();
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

  const act = async (change: () => Promise<void>) => {
    setBusy(true);
    setFailed(undefined);
    try {
      await change();
      await reload();
    } catch (err) {
      setFailed(err);
    } finally {
      setBusy(false);
    }
  };
  const close = (action: "cancel" | "reject" | "request-reschedule") =>
    router.push({ pathname: "/booking/[uid]/close", params: { uid, action } });

  const [label, tone] = status(data);
  const open = Date.parse(data.endAt) > Date.now();
  const active = data.status === "pending" || data.status === "accepted";
  const propose = canPropose(data) ? (
    <Button
      label="Propose new times"
      disabled={busy}
      onPress={() => router.push({ pathname: "/booking/[uid]/propose", params: { uid } })}
    />
  ) : null;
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
        <Badge label={label} tone={tone} />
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
      {data.status === "pending" ? (
        <View style={{ gap: space.m }}>
          {open ? null : (
            <Text tone="text2">
              This request was never confirmed and its time has passed. Reject it so the guest hears
              back.
            </Text>
          )}
          <View style={{ flexDirection: "row", gap: space.m }}>
            {open ? (
              <Button
                kind="primary"
                label="Accept"
                busy={busy}
                onPress={() => void act(() => api.bookingAction(uid, "confirm"))}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              label="Reject"
              disabled={busy}
              onPress={() => close("reject")}
              style={{ flex: 1 }}
            />
          </View>
          {propose}
        </View>
      ) : null}
      {active && open ? (
        <ProposalCard
          booking={data}
          busy={busy}
          onWithdraw={() => void act(() => api.withdrawTimes(uid))}
        />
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
        {isRescheduled(data) ? (
          <Row title="The guest moved this booking to a new time" />
        ) : data.cancellationReason ? (
          <Row title="Reason" detail={data.cancellationReason} />
        ) : null}
      </Card>
      <Section title={data.attendees.length === 1 ? "Guest" : "Guests"}>
        <View style={{ gap: space.m }}>
          {data.attendees.map((guest) => (
            <GuestCard key={guest.id} guest={guest} booking={data} />
          ))}
        </View>
      </Section>
      {data.hosts.length > 1 ? (
        <Section title="Hosts">
          <Card>
            {data.hosts.map(({ user }, i) => (
              <Row
                key={user.id}
                first={i === 0}
                title={user.name}
                left={
                  <Avatar name={user.name} image={user.image && server + user.image} size={32} />
                }
              />
            ))}
          </Card>
        </Section>
      ) : null}
      {data.status === "accepted" && open ? (
        <View style={{ gap: space.m }}>
          {propose}
          <Button
            label="Ask the guest to pick a time"
            disabled={busy}
            onPress={() => close("request-reschedule")}
          />
          <Button
            kind="danger"
            label="Cancel booking"
            disabled={busy}
            onPress={() => close("cancel")}
          />
          <Text type="small" tone="muted" style={{ textAlign: "center" }}>
            {`Each of these sends an email to ${guests(data)}.`}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
