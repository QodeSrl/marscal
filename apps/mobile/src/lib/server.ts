/** Where people sign in unless they enter the address of their own installation. */
export const CLOUD = "https://app.marscal.io";

/** The origin of what somebody typed, or null when it cannot be a Marscal server. */
export function serverAddress(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const typed = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  const match = /^(https?):\/\/([a-z0-9.-]+|\[[0-9a-f:]+\])(:\d{1,5})?(?:[/?#].*)?$/i.exec(typed);
  if (!match) return null;
  const [, scheme = "", host = "", port = ""] = match;
  const local = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/.test(host);
  // The session would travel in the open. A server on this computer is for development.
  if (scheme.toLowerCase() === "http" && !local) return null;
  if (!local && !host.includes(".") && !host.startsWith("[")) return null;
  return `${scheme}://${host}${port}`.toLowerCase();
}
