import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "@/lib/api";
import { CLOUD, serverAddress } from "@/lib/server";
import { useSession } from "@/lib/session";
import { Button, ErrorNote, Input, Text } from "@/ui";
import { LogoSymbol, Wordmark } from "@/ui/logo";
import { space, useColors } from "@/ui/theme";

export default function SignInScreen() {
  const { signIn } = useSession();
  const colors = useColors();
  const [own, setOwn] = useState(false);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();

  const start = async () => {
    const server = own ? serverAddress(address) : CLOUD;
    if (!server) {
      setError(new ApiError(0, "address", "Enter an address such as cal.example.org."));
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await signIn(server);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1, padding: space.xl }}
      >
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.xl }}>
          <LogoSymbol size={88} />
          <Wordmark width={190} />
          <Text tone="text2" style={{ textAlign: "center", maxWidth: 300 }}>
            Your bookings, availability and booking links, on your phone.
          </Text>
        </View>
        <View style={{ gap: space.m }}>
          <ErrorNote error={error} />
          {own ? (
            <Input
              label="Address of your Marscal"
              placeholder="cal.example.org"
              value={address}
              onChangeText={setAddress}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              keyboardType="url"
              returnKeyType="go"
              onSubmitEditing={() => void start()}
            />
          ) : null}
          <Button kind="primary" label="Sign in" busy={busy} onPress={() => void start()} />
          <Button
            kind="plain"
            label={own ? "Use marscal.io" : "Use your own server"}
            disabled={busy}
            onPress={() => {
              setOwn(!own);
              setError(undefined);
            }}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
