/**
 * The answer of a sign in belongs to `openAuthSessionAsync`. It is not a screen, so an open app
 * stays where it is. An app that the system closed meanwhile starts from the beginning.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  if (!path.includes("signed-in")) return path;
  return initial ? "/" : null;
}
