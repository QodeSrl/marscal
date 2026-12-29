import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Platform, Pressable } from "react-native";
import { Text } from "./index";
import { radius, space, useColors } from "./theme";

/** iOS shows its own compact field. Android opens a dialog from a button. */
export function DateField({
  mode,
  value,
  text,
  label,
  onChange,
  minimum,
  is24Hour,
}: {
  mode: "date" | "time";
  value: Date;
  /** What Android shows. */
  text: string;
  label: string;
  onChange: (value: Date) => void;
  minimum?: Date;
  is24Hour?: boolean;
}) {
  const colors = useColors();
  if (Platform.OS === "ios")
    return (
      <DateTimePicker
        accessibilityLabel={label}
        mode={mode}
        display="compact"
        value={value}
        minimumDate={minimum}
        minuteInterval={5}
        locale={is24Hour ? "en_GB" : "en_US"}
        accentColor={colors.accent}
        onValueChange={(_event, date) => onChange(date)}
      />
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${text}`}
      onPress={() =>
        DateTimePickerAndroid.open({
          mode,
          value,
          is24Hour,
          minimumDate: minimum,
          onValueChange: (_event, date) => onChange(date),
        })
      }
      style={({ pressed }) => ({
        minHeight: 40,
        justifyContent: "center",
        paddingHorizontal: space.m,
        borderRadius: radius.control,
        backgroundColor: colors.surface2,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text type="figure">{text}</Text>
    </Pressable>
  );
}
