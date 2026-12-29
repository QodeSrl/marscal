import type { Booking } from "@marscal/contracts";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { byDay, guests, place, time } from "@/lib/format";
import { pushAllowed } from "@/lib/push";
import { useAccount, useSession } from "@/lib/session";
import { useLoad } from "@/lib/use-load";
import { Button, Card, Empty, ErrorNote, Loading, Segmented, Text } from "@/ui";
import { Section, TabScreen } from "@/ui/screen";
import { space, useColors } from "@/ui/theme";

type Scope = "upcoming" | "pending" | "past";

const NOTHING: Record<Scope, [title: string, body: string]> = {
  upcoming: ["Nothing booked", "New bookings appear here. Share a link to get one."],
  pending: ["Nothing to confirm", "Requests for events that need your confirmation appear here."],
  past: ["No past bookings", "Bookings move here when they end."],
};

function BookingRow({ booking, first }: { booking: Booking; first: boolean }) {
  const { me } = useAccount();
  const router = useRouter();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/booking/[uid]", params: { uid: booking.uid } })}
      style={({ pressed }) => ({
        flexDirection: "row",
        gap: space.m,
        padding: space.l,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: colors.border,
        backgroundColor: pressed ? colors.surface2 : undefined,
      })}
    >
      <View style={{ width: me.timeFormat === 12 ? 78 : 52 }}>
        <Text type="figure">{time(booking.startAt, me)}</Text>
        <Text type="small" tone="muted">
          {time(booking.endAt, me)}
        </Text>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text type="strong" numberOfLines={2}>
          {booking.eventTypeTitle ?? booking.title}
        </Text>
        <Text type="small" tone="muted" numberOfLines={1}>
          {`${guests(booking)} · ${place(booking)}`}
        </Text>
        {booking.proposal?.status === "open" ? (
          <Text type="small" tone="muted">
            New time proposed
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Asks only here, where the reason is clear, and only while the phone can still ask. */
function NotificationOffer() {
  const { saved, push, canPush, setPush } = useSession();
  const [offer, setOffer] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (saved?.push) return;
    void pushAllowed().then(({ granted, canAsk }) => setOffer(!granted && canAsk));
  }, [saved?.push]);
  if (!canPush || !offer || push !== "off") return null;
  return (
    <Card style={{ padding: space.l, gap: space.m }}>
      <Text type="heading">Know about bookings at once</Text>
      <Text tone="text2">
        Get a notification when somebody books, moves or cancels. It shows the event and its time,
        never who the guest is.
      </Text>
      <Button
        label="Turn on notifications"
        icon="bell"
        busy={busy}
        onPress={() => {
          setBusy(true);
          void setPush(true)
            .catch(() => undefined)
            .finally(() => {
              setBusy(false);
              setOffer(false);
            });
        }}
      />
    </Card>
  );
}

function List({ scope }: { scope: Scope }) {
  const { api, me } = useAccount();
  const load = useCallback(() => api.bookings(scope), [api, scope]);
  const { data, error, reload } = useLoad(load);
  if (!data) return error ? <ErrorNote error={error} onRetry={() => void reload()} /> : <Loading />;
  const [title, body] = NOTHING[scope];
  return (
    <>
      <ErrorNote error={error} onRetry={() => void reload()} />
      {data.length === 0 ? <Empty title={title} body={body} /> : null}
      {byDay(data, me).map((section) => (
        <Section key={section.title} title={section.title}>
          <Card>
            {section.data.map((booking, i) => (
              <BookingRow key={booking.uid} booking={booking} first={i === 0} />
            ))}
          </Card>
        </Section>
      ))}
    </>
  );
}

export default function BookingsScreen() {
  const { api } = useAccount();
  const [scope, setScope] = useState<Scope>("upcoming");
  const [turn, setTurn] = useState(0);
  const pending = useLoad(useCallback(() => api.bookings("pending"), [api]));
  const waiting = pending.data?.length ?? 0;
  return (
    <TabScreen
      title="Bookings"
      refreshing={pending.refreshing}
      onRefresh={() => {
        setTurn(turn + 1);
        void pending.refresh();
      }}
    >
      <NotificationOffer />
      <Segmented
        value={scope}
        onChange={setScope}
        options={[
          { value: "upcoming", label: "Upcoming" },
          { value: "pending", label: waiting ? `Unconfirmed (${waiting})` : "Unconfirmed" },
          { value: "past", label: "Past" },
        ]}
      />
      <List key={`${scope}-${turn}`} scope={scope} />
    </TabScreen>
  );
}
