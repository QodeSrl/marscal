import { useColorScheme } from "react-native";

/** The colour roles of docs/design-system.md, with the values of apps/web/src/styles.css. */
const light = {
  bg: "#fbfaf9",
  surface: "#ffffff",
  surface2: "#f3f2f1",
  border: "#eae8e7",
  borderStrong: "#d7d6d4",
  text: "#141313",
  text2: "#5a5756",
  muted: "#747170",
  icon: "#747170",
  link: "#0660b7",
  primary: "#141313",
  onPrimary: "#fbfaf9",
  /** The red budget: the current tab and brand moments only. */
  accent: "#d42c50",
  success: "#016c34",
  successSoft: "#d3f1d9",
  warning: "#8f5104",
  warningSoft: "#ffe2ca",
  danger: "#aa0211",
  dangerSoft: "#fee0dc",
};
type Colors = typeof light;

const dark: Colors = {
  bg: "#0c0c0c",
  surface: "#141313",
  surface2: "#1d1b1a",
  border: "#363332",
  borderStrong: "#4d4b4a",
  text: "#fbfaf9",
  text2: "#d7d6d4",
  muted: "#b2b0ae",
  icon: "#b2b0ae",
  link: "#99c6fe",
  primary: "#fbfaf9",
  onPrimary: "#141313",
  accent: "#ee4764",
  success: "#87d09a",
  successSoft: "#17261c",
  warning: "#febb7f",
  warningSoft: "#342514",
  danger: "#fe9e94",
  dangerSoft: "#351818",
};

export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 32 } as const;
export const radius = { control: 10, card: 14, full: 999 } as const;

export const fonts = {
  text: "HostGrotesk_400Regular",
  strong: "HostGrotesk_500Medium",
  display: "SpaceGrotesk_500Medium",
  figure: "SpaceGrotesk_400Regular",
} as const;
