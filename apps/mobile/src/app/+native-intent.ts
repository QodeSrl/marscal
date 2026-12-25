/** The answer of a sign in belongs to `openAuthSessionAsync`. It is not a screen. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return path.includes("signed-in") ? "/" : path;
}
