import type { EventType } from "@marscal/contracts";
import * as Clipboard from "expo-clipboard";
import { useCallback, useEffect, useState } from "react";
import { Platform, Share, View } from "react-native";
import { duration } from "@/lib/format";
import { useAccount } from "@/lib/session";
import { useLoad } from "@/lib/use-load";
import { Badge, Card, Empty, ErrorNote, IconButton, Loading, Row } from "@/ui";
import { Section, TabScreen } from "@/ui/screen";
import { space } from "@/ui/theme";

function Actions({ title, url }: { title: string; url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <View style={{ flexDirection: "row", gap: space.xs }}>
      <IconButton
        name={copied ? "check" : "copy"}
        label={copied ? "Link copied" : `Copy the link of ${title}`}
        onPress={() => void Clipboard.setStringAsync(url).then(() => setCopied(true))}
      />
      <IconButton
        name="share"
        label={`Share ${title}`}
        // Android shares text only.
        onPress={() => void Share.share(Platform.OS === "ios" ? { url } : { message: url, title })}
      />
    </View>
  );
}

function EventCard({ events }: { events: EventType[] }) {
  const { server } = useAccount();
  return (
    <Card>
      {events.map((event, i) => (
        <Row
          key={event.id}
          first={i === 0}
          title={event.title}
          detail={duration(event.durationMinutes)}
          right={
            <>
              {event.hidden ? <Badge label="Hidden" tone="muted" /> : null}
              <Actions title={event.title} url={server + event.bookingPath} />
            </>
          }
        />
      ))}
    </Card>
  );
}

export default function LinksScreen() {
  const { api, me, server } = useAccount();
  const { data, error, refreshing, refresh, reload } = useLoad(
    useCallback(() => api.eventTypes(), [api]),
  );
  const own = data?.filter((e) => !e.teamId) ?? [];
  const page = `${me.organisationSlug ? `/${me.organisationSlug}` : ""}/${me.username}`;
  return (
    <TabScreen title="Links" refreshing={refreshing} onRefresh={() => void refresh()}>
      <Card>
        <Row
          first
          title="Your booking page"
          detail={server.replace(/^https?:\/\//, "") + page}
          right={<Actions title="your booking page" url={server + page} />}
        />
      </Card>
      <ErrorNote error={error} onRetry={() => void reload()} />
      {!data && !error ? <Loading /> : null}
      {data?.length === 0 ? (
        <Empty title="No event types yet" body="Create one in Marscal on the web." />
      ) : null}
      {own.length ? (
        <Section title="Your events">
          <EventCard events={own} />
        </Section>
      ) : null}
      {me.teams.map((team) => {
        const events = data?.filter((e) => e.teamId === team.id) ?? [];
        return events.length ? (
          <Section key={team.id} title={team.name}>
            <EventCard events={events} />
          </Section>
        ) : null;
      })}
    </TabScreen>
  );
}
