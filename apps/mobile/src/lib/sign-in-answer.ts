/** The code in the address that opens the app, only if it answers the sign in with this state. */
export function signInAnswer(url: string, state: string): string | null {
  const query = /^io\.marscal\.app:\/\/signed-in\/?\?([^#]*)/.exec(url)?.[1];
  if (!query) return null;
  const params = new Map(
    query.split("&").map((pair) => {
      const [key = "", value = ""] = pair.split("=");
      return [key, value] as const;
    }),
  );
  const code = params.get("code") ?? "";
  // Both are base64url, so nothing needs decoding.
  return params.get("state") === state && /^[\w-]{20,100}$/.test(code) ? code : null;
}
