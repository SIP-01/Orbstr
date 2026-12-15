import { endpointAllowed } from "./protocol.ts";

/** Extract public WSS relays advertised for a NIP-05 identity. */
export function parseNostrFaceRelayRecord(record: unknown): string[] {
  if (!record || typeof record !== "object" || Array.isArray(record)) return [];
  const value = record as {
    names?: Record<string, unknown>;
    relays?: Record<string, unknown>;
  };
  const pubkey = value.names?._ || value.names?.nostrface || value.names?.indexer;
  if (typeof pubkey !== "string" || !/^[0-9a-f]{64}$/.test(pubkey)) return [];
  const candidates = value.relays?.[pubkey];
  if (!Array.isArray(candidates)) return [];

  const relays = new Set<string>();
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const endpoint = candidate.trim();
    if (!endpointAllowed(endpoint)) continue;
    try {
      const parsed = new URL(endpoint);
      if (parsed.protocol !== "wss:") continue;
      const normalized = parsed.pathname === "/" && !parsed.search && !parsed.hash
        ? parsed.protocol + "//" + parsed.host
        : parsed.toString();
      relays.add(normalized);
    } catch {
      // Ignore malformed relay URLs.
    }
  }
  return [...relays];
}
