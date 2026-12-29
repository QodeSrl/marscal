import { NativeTabs } from "expo-router/native-tabs";
import { fonts, useColors } from "@/ui/theme";

export default function TabsLayout() {
  const colors = useColors();
  return (
    <NativeTabs
      tintColor={colors.accent}
      backgroundColor={colors.surface}
      indicatorColor={colors.surface2}
      iconColor={{ default: colors.icon, selected: colors.accent }}
      labelStyle={{
        default: { fontFamily: fonts.strong, color: colors.muted },
        selected: { fontFamily: fonts.strong, color: colors.text },
      }}
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf="calendar" md="calendar_month" />
        <NativeTabs.Trigger.Label>Bookings</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="links">
        <NativeTabs.Trigger.Icon sf="link" md="link" />
        <NativeTabs.Trigger.Label>Links</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="availability">
        <NativeTabs.Trigger.Icon sf="clock" md="schedule" />
        <NativeTabs.Trigger.Label>Availability</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Icon sf="gearshape" md="settings" />
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
