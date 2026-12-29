import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { type ReactNode, useState } from "react";
import {
  type AccessibilityRole,
  ActivityIndicator,
  Image,
  Text as NativeText,
  Pressable,
  type StyleProp,
  Switch,
  type SwitchProps,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
  type ViewStyle,
} from "react-native";
import { ApiError } from "@/lib/api";
import { initials, tint } from "@/lib/format";
import { fonts, radius, space, useColors } from "./theme";

const TYPE = {
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: fonts.display, fontSize: 18, lineHeight: 24 },
  figure: { fontFamily: fonts.figure, fontSize: 17, lineHeight: 24 },
  body: { fontFamily: fonts.text, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: fonts.strong, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: fonts.text, fontSize: 14, lineHeight: 20 },
} as const;

export function Text({
  type = "body",
  tone = "text",
  style,
  ...rest
}: TextProps & {
  type?: keyof typeof TYPE;
  tone?:
    | "text"
    | "text2"
    | "muted"
    | "link"
    | "danger"
    | "success"
    | "warning"
    | "onPrimary"
    | "onAccentSoft";
}) {
  const colors = useColors();
  return (
    <NativeText
      {...(type === "title" || type === "heading" ? { accessibilityRole: "header" as const } : {})}
      {...rest}
      style={[TYPE[type], { color: colors[tone] }, style]}
    />
  );
}

const ICONS = {
  calendar: { ios: "calendar", android: "calendar_month" },
  check: { ios: "checkmark", android: "check" },
  back: { ios: "chevron.left", android: "chevron_left" },
  chevron: { ios: "chevron.right", android: "chevron_right" },
  close: { ios: "xmark", android: "close" },
  copy: { ios: "doc.on.doc", android: "content_copy" },
  share: { ios: "square.and.arrow.up", android: "share" },
  external: { ios: "arrow.up.right", android: "open_in_new" },
  video: { ios: "video", android: "videocam" },
  phone: { ios: "phone", android: "call" },
  pin: { ios: "mappin.and.ellipse", android: "location_on" },
  mail: { ios: "envelope", android: "mail" },
  plus: { ios: "plus", android: "add" },
  bell: { ios: "bell", android: "notifications" },
} satisfies Record<string, SymbolViewProps["name"]>;
export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 20,
  color,
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  const colors = useColors();
  const symbol = ICONS[name];
  return (
    <SymbolView
      name={{ ...symbol, web: symbol.android }}
      size={size}
      tintColor={color ?? colors.icon}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return (
    <View
      style={[
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: radius.card,
          borderCurve: "continuous",
          overflow: "hidden",
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** The person's photo, or initials on a quiet tint without one or while it cannot be shown. */
export function Avatar({
  name,
  image,
  size = 40,
}: {
  name: string;
  /** Its full address. */
  image: string | null;
  size?: number;
}) {
  const colors = useColors();
  const [broken, setBroken] = useState<string>();
  const [ground, letters] = colors.tints[tint(name)];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: ground,
      }}
    >
      {image && image !== broken ? (
        <Image
          source={{ uri: image }}
          onError={() => setBroken(image)}
          style={{ width: size, height: size }}
        />
      ) : (
        <NativeText
          allowFontScaling={false}
          style={{ fontFamily: fonts.strong, fontSize: size * 0.36, color: letters }}
        >
          {initials(name)}
        </NativeText>
      )}
    </View>
  );
}

/** One line of a card. Pressable when it does something. */
export function Row({
  title,
  detail,
  left,
  right,
  onPress,
  first,
  role = "button",
  tone = "text",
}: {
  title: string;
  detail?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  first?: boolean;
  role?: AccessibilityRole;
  tone?: "text" | "danger";
}) {
  const colors = useColors();
  const content = (
    <>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Text type="strong" tone={tone}>
          {title}
        </Text>
        {detail ? (
          <Text type="small" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
      {right}
    </>
  );
  const line: ViewStyle = {
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
    minHeight: 56,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderTopWidth: first ? 0 : 1,
    borderTopColor: colors.border,
  };
  if (!onPress) return <View style={line}>{content}</View>;
  return (
    <Pressable
      accessibilityRole={role}
      onPress={onPress}
      style={({ pressed }) => [line, pressed && { backgroundColor: colors.surface2 }]}
    >
      {content}
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  kind = "secondary",
  icon,
  busy,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "danger" | "plain";
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const look = {
    primary: {
      bg: colors.primary,
      text: "onPrimary",
      color: colors.onPrimary,
      border: colors.primary,
    },
    secondary: {
      bg: colors.surface,
      text: "text",
      color: colors.text,
      border: colors.borderStrong,
    },
    danger: {
      bg: colors.surface,
      text: "danger",
      color: colors.danger,
      border: colors.borderStrong,
    },
    plain: { bg: "transparent", text: "link", color: colors.link, border: "transparent" },
  } as const;
  const { bg, text, color, border } = look[kind];
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: space.s,
          minHeight: 48,
          paddingHorizontal: space.l,
          borderWidth: 1,
          borderColor: border,
          borderRadius: radius.control,
          borderCurve: "continuous",
          backgroundColor: bg,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : icon ? (
        <Icon name={icon} size={18} color={color} />
      ) : null}
      <Text type="strong" tone={text}>
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  name,
  label,
  onPress,
  disabled,
}: {
  name: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 36,
        height: 36,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.3 : pressed ? 0.5 : 1,
      })}
    >
      <Icon name={name} />
    </Pressable>
  );
}

/** A day or a time to pick. Red marks the choice, like on the booking pages. */
export function Choice({
  label,
  text,
  selected,
  disabled,
  onPress,
  style,
}: {
  /** What a screen reader says. */
  label: string;
  text: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 44,
          paddingHorizontal: space.s,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderRadius: radius.control,
          borderCurve: "continuous",
          borderColor: selected ? colors.accent : colors.borderStrong,
          backgroundColor: selected ? colors.accentSoft : colors.surface,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      <Text
        type="figure"
        tone={selected ? "onAccentSoft" : "text"}
        style={{ fontSize: 15, lineHeight: 20, textAlign: "center" }}
      >
        {text}
      </Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        padding: 3,
        borderRadius: radius.control,
        backgroundColor: colors.surface2,
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            hitSlop={4}
            style={{
              flex: 1,
              minHeight: 38,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.control - 3,
              borderWidth: 1,
              borderColor: selected ? colors.border : "transparent",
              backgroundColor: selected ? colors.surface : "transparent",
            }}
          >
            <Text type="small" tone={selected ? "text" : "muted"} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Badge({ label, tone }: { label: string; tone: "warning" | "success" | "muted" }) {
  const colors = useColors();
  const bg = { warning: colors.warningSoft, success: colors.successSoft, muted: colors.surface2 };
  return (
    <View
      style={{
        paddingHorizontal: space.s,
        paddingVertical: 3,
        borderRadius: radius.full,
        backgroundColor: bg[tone],
      }}
    >
      <Text type="small" tone={tone}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Without `value`: the phone keeps the text and tells it to `onChangeText`. Sending it back on each
 * letter loses letters when somebody types faster than a busy phone can follow.
 */
export function Input({
  label,
  hint,
  ...rest
}: Omit<TextInputProps, "value"> & { label: string; hint?: string }) {
  const colors = useColors();
  return (
    <View style={{ gap: space.s }}>
      <Text type="small" tone="text2">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        cursorColor={colors.text}
        {...rest}
        style={[
          TYPE.body,
          {
            minHeight: 48,
            paddingHorizontal: space.m,
            paddingVertical: space.m,
            borderWidth: 1,
            borderColor: colors.borderStrong,
            borderRadius: radius.control,
            backgroundColor: colors.surface,
            color: colors.text,
          },
          rest.multiline && { minHeight: 96, textAlignVertical: "top" },
        ]}
      />
      {hint ? (
        <Text type="small" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** Android draws the knob over the edge of the track, so it needs a colour that shows on both. */
export function Toggle(props: SwitchProps) {
  const colors = useColors();
  return (
    <Switch
      trackColor={{ true: colors.success, false: colors.borderStrong }}
      thumbColor={colors.knob}
      ios_backgroundColor={colors.borderStrong}
      {...props}
    />
  );
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "two_factor_required")
      return "Your organisation requires two-factor. Open Marscal in the browser to add it.";
    if (error.status === 429) return "Too many tries. Wait a few minutes.";
    if (error.status >= 500) return "Something went wrong at Marscal. Try again.";
    return error.message;
  }
  return "Something went wrong. Try again.";
}

export function ErrorNote({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const colors = useColors();
  if (!error) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        gap: space.s,
        padding: space.l,
        borderRadius: radius.card,
        backgroundColor: colors.dangerSoft,
      }}
    >
      <Text tone="danger">{errorText(error)}</Text>
      {onRetry ? <Button label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

export function Loading() {
  const colors = useColors();
  return (
    <View accessibilityLabel="Loading" style={{ padding: space.xxl, alignItems: "center" }}>
      <ActivityIndicator color={colors.muted} />
    </View>
  );
}

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <View style={{ gap: space.s, paddingVertical: space.xxl, alignItems: "center" }}>
      <Text type="heading" style={{ textAlign: "center" }}>
        {title}
      </Text>
      <Text tone="muted" style={{ textAlign: "center", maxWidth: 300 }}>
        {body}
      </Text>
    </View>
  );
}
