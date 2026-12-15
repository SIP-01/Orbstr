import { assertRelayAcceptance, buildCapabilityEvent, endpointAllowed, parseCapabilityEvent, WEB_INDEX_KIND, HANDLER_KIND, CAPABILITY_KIND, type CapabilityInput } from "./protocol";
import { parseAnnouncedAgent, DVM_KIND_LIST, jobKinds, isVerifiedAndUnexpiredNostrEvent, type AnnouncementEvent } from "./dvm";
import { mergeLatestModelHealth, mergeNostrModelCatalogues, NIP35_HEALTH_KIND, NIP35_MODEL_KIND, parseNostrModelEvent, type NostrModel } from "./models";
import { currentLive, currentRelays, DIRECTORY_RELAYS, MODEL_RELAYS, setLive, setScanning, upsertLocal, writableRelays, type HandlerHit, type ObservationHit, type RelayNote } from "./store";

export interface SignedEvent {
  id: string;
  sig: string;
  kind: number;
  content: string;
  tags: string[][];
  created_at: number;
  pubkey: string;
}

export interface DraftEvent {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
}

type EventSigner = (draft: DraftEvent) => Promise<SignedEvent>;

let eventSigner: EventSigner | null = null;

export function setEventSigner(signer: EventSigner | null) {
  eventSigner = signer;
}

async function poolLib() {
  const { SimplePool } = await import("nostr-tools/pool");
  return SimplePool;
}

async function publishEvent(event: DraftEvent) {
  const signer = eventSigner;
  if (!signer) throw new Error("Log in with Nostr before publishing.");
  const relays = writableRelays(currentRelays());
  const SimplePool = await poolLib();
  const signed = await signer(event);
  const pool = new SimplePool();
  const notes: RelayNote[] = [];
  await Promise.all(
    relays.map(async (url) => {
      try {
        await Promise.race([
          Promise.any(pool.publish([url], signed)),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), 7000)),
        ]);
        notes.push({ url, state: "ok", detail: "accepted" });
      } catch (error) {
        notes.push({ url, state: "fail", detail: error instanceof Error ? error.message : "rejected" });
      }
    }),
  );
  pool.destroy();
  assertRelayAcceptance(notes);
  return { signed, pubkey: signed.pubkey, notes };
}

export async function publishCapability(input: CapabilityInput) {
  if (!eventSigner) return { error: "Log in with Nostr first. Publishing does not create a new key.", notes: [] as RelayNote[], pubkey: "" };
  const draft = buildCapabilityEvent(input);
  if (!draft) return { error: "Check the id, name, summary, role, and endpoint." as string, notes: [] as RelayNote[], pubkey: "" };
  try {
    const { signed, pubkey, notes } = await publishEvent(draft);
    const parsed = parseCapabilityEvent(signed, "local");
    if (parsed) upsertLocal({ ...parsed, pubkey, source: "local" });
    return { error: null as string | null, notes, pubkey, id: input.id };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not sign.", notes: [] as RelayNote[], pubkey: "" };
  }
}

const SEARCH_RELAYS = new Set(["wss://relay.nostr.band", "wss://relay.ditto.pub", "wss://relay.noswhere.com"]);

const OPENFACE_NIP05_URL = "https://openface.co/.well-known/nostr.json?name=archive";
const NOSTRFACE_NIP05_URL = "https://nostrface.co/.well-known/nostr.json?name=_";
const SOURCE_RELAY_CACHE_MS = 15 * 60 * 1000;
let openFaceRelayCache: { expiresAt: number; relays: string[] } = { expiresAt: 0, relays: [] };
let nostrFaceRelayCache: { expiresAt: number; relays: string[] } = {
  expiresAt: 0,
  relays: [...MODEL_RELAYS],
};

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

/**
 * Discover OpenFace's operator-configured relays through its public NIP-05 record.
 * This avoids guessing relay hosts and keeps the browser in read-only discovery mode.
 */
async function discoverOpenFaceRelays(): Promise<string[]> {
  if (Date.now() < openFaceRelayCache.expiresAt) return openFaceRelayCache.relays;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(OPENFACE_NIP05_URL, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("OpenFace NIP-05 discovery returned HTTP " + response.status);

    const record = await response.json() as {
      names?: Record<string, string>;
      relays?: Record<string, string[]>;
    };
    const pubkey = record.names?.archive || record.names?._;
    const candidates = pubkey ? record.relays?.[pubkey] : undefined;
    const relays = Array.isArray(candidates)
      ? [...new Set(candidates
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter((value) => value.startsWith("wss://") && endpointAllowed(value))
        .map((value) => {
          const parsed = new URL(value);
          return parsed.pathname === "/" && !parsed.search && !parsed.hash ? parsed.protocol + "//" + parsed.host : parsed.toString();
        }))]
      : [];

    openFaceRelayCache = { expiresAt: Date.now() + SOURCE_RELAY_CACHE_MS, relays };
    return relays;
  } catch {
    // Keep the last known relay set through a temporary NIP-05 outage.
    // Retry soon, but continue querying the last known read-only relays.
    const lastKnownRelays = openFaceRelayCache.relays;
    openFaceRelayCache = { expiresAt: Date.now() + 60_000, relays: lastKnownRelays };
    return lastKnownRelays;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Discover NostrFace's public relay set through its root NIP-05 record.
 * The bundled MODEL_RELAYS remain a last-known fallback if DNS/NIP-05 is down.
 */
async function discoverNostrFaceRelays(): Promise<string[]> {
  if (Date.now() < nostrFaceRelayCache.expiresAt) return nostrFaceRelayCache.relays;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(NOSTRFACE_NIP05_URL, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("NostrFace NIP-05 discovery returned HTTP " + response.status);

    const record = await response.json() as unknown;
    const relays = parseNostrFaceRelayRecord(record);
    if (relays.length === 0) throw new Error("NostrFace NIP-05 record contained no usable public WSS relays");

    nostrFaceRelayCache = { expiresAt: Date.now() + SOURCE_RELAY_CACHE_MS, relays };
    return relays;
  } catch {
    // Preserve the last successful NIP-05 set through a temporary outage.
    // On first use, the previous hardcoded public relays remain the fallback.
    const lastKnownRelays = nostrFaceRelayCache.relays.length > 0
      ? nostrFaceRelayCache.relays
      : [...MODEL_RELAYS];
    nostrFaceRelayCache = { expiresAt: Date.now() + 60_000, relays: lastKnownRelays };
    return lastKnownRelays;
  } finally {
    clearTimeout(timeout);
  }
}

interface RelayEventQueryResult {
  events: AnnouncementEvent[];
  complete: boolean;
  error?: string;
}

/** Query a relay and distinguish a real Nostr EOSE from a client-side timeout. */
function queryRelayEvents(
  url: string,
  filter: { kinds: number[]; limit: number },
  timeoutMs: number,
): Promise<RelayEventQueryResult> {
  return new Promise((resolve) => {
    const events: AnnouncementEvent[] = [];
    const subscriptionId = "orbstr-" + filter.kinds.join("-") + "-" + crypto.randomUUID();
    let socket: WebSocket | null = null;
    let finished = false;
    const finish = (complete: boolean, error?: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      try {
        if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) socket.close();
      } catch {
        // The socket may already have closed.
      }
      resolve({ events, complete, ...(error ? { error } : {}) });
    };
    const timeout = setTimeout(() => finish(false, "relay query timed out before EOSE"), timeoutMs);
    try {
      socket = new WebSocket(url);
      socket.addEventListener("open", () => {
        try {
          socket?.send(JSON.stringify(["REQ", subscriptionId, filter]));
        } catch {
          finish(false, "could not send relay query");
        }
      });
      socket.addEventListener("message", (message) => {
        try {
          const frame = JSON.parse(String(message.data)) as unknown[];
          if (!Array.isArray(frame) || frame[1] !== subscriptionId) return;
          if (frame[0] === "EVENT") {
            const event = frame[2] as AnnouncementEvent | undefined;
            if (event && typeof event === "object" && typeof event.kind === "number" &&
              typeof event.content === "string" && Array.isArray(event.tags) &&
              typeof event.created_at === "number" && typeof event.pubkey === "string") events.push(event);
          } else if (frame[0] === "EOSE") {
            finish(true);
          } else if (frame[0] === "CLOSED") {
            finish(false, typeof frame[2] === "string" ? frame[2] : "relay closed the query");
          }
        } catch {
          // Ignore malformed frames.
        }
      });
      socket.addEventListener("error", () => finish(false, "relay WebSocket error"));
      socket.addEventListener("close", () => {
        if (!finished) finish(false, "relay closed before EOSE");
      });
    } catch (error) {
      finish(false, error instanceof Error ? error.message : "could not open relay WebSocket");
    }
  });
}

export interface ScanResult {
  capabilities: number;
  models: number;
  handlers: number;
  observations: number;
}

let inflight: Promise<ScanResult> | null = null;

export function scanRelays(): Promise<ScanResult> {
  if (inflight) return inflight;
  inflight = runScan().catch((error) => {
    const previous = currentLive();
    const detail = error instanceof Error ? error.message : "unavailable";
    setLive({
      ...previous,
      notes: currentRelays().map((url) => ({ url, state: "fail", detail })),
      scanning: false,
      scannedAt: Date.now(),
    });
    return {
      capabilities: previous.capabilities.length,
      models: previous.models.length,
      handlers: previous.handlers.length,
      observations: previous.observations.length,
    };
  }).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function runScan(): Promise<ScanResult> {
  const configuredRelays = currentRelays();
  const [openFaceRelays, nostrFaceRelays] = await Promise.all([
    discoverOpenFaceRelays(),
    discoverNostrFaceRelays(),
  ]);
  const relays = [...new Set([...configuredRelays, ...nostrFaceRelays, ...openFaceRelays])];
  // NostrFace operates the tracker-scrape feed; OpenFace supplies model announcements.
  const scrapeRelays = new Set(nostrFaceRelays);
  const modelSourceRelays = new Set([...MODEL_RELAYS, ...nostrFaceRelays, ...openFaceRelays]);
  const previousLive = currentLive();

  // Keep the last good catalogue visible while a refresh is in flight.
  setScanning(true);
  const SimplePool = await poolLib();
  const pool = new SimplePool();
  try {
    const settled = await Promise.all(
      relays.map(async (url) => {
        const isModelSource = modelSourceRelays.has(url);
        const [modelResult, scrapeResult] = isModelSource
          ? await Promise.all([
              queryRelayEvents(url, { kinds: [NIP35_MODEL_KIND], limit: 5_000 }, 25_000),
              scrapeRelays.has(url)
                ? queryRelayEvents(url, { kinds: [NIP35_HEALTH_KIND], limit: 5_000 }, 10_000)
                : Promise.resolve({ events: [], complete: true } satisfies RelayEventQueryResult),
            ])
          : [
              { events: [], complete: true } satisfies RelayEventQueryResult,
              { events: [], complete: true } satisfies RelayEventQueryResult,
            ];

        const sourceEvents = [...modelResult.events, ...scrapeResult.events];
        if (isModelSource && !modelResult.complete) {
          return {
            note: { url, state: "fail" as const, detail: modelResult.error || "model feed incomplete (no EOSE)" },
            events: sourceEvents,
            modelQuerySucceeded: false,
          };
        }

        if (!isModelSource) {
          try {
            await pool.ensureRelay(url, { connectionTimeout: 5000 });
          } catch (error) {
            const detail = error instanceof Error ? error.message : "unreachable";
            return {
              note: { url, state: "fail" as const, detail },
              events: [],
              modelQuerySucceeded: true,
            };
          }
        }

        const filters: Array<{ kinds: number[]; limit: number; search?: string; "#k"?: string[] }> = [
          { kinds: [CAPABILITY_KIND], limit: 40 },
          { kinds: [WEB_INDEX_KIND], limit: 12 },
          { kinds: [16919], limit: 12 },
        ];
        if (DIRECTORY_RELAYS.includes(url)) {
          filters.push({ kinds: [HANDLER_KIND], "#k": DVM_KIND_LIST, limit: 40 });
        }
        if (SEARCH_RELAYS.has(url)) {
          filters.push({ kinds: [HANDLER_KIND], search: "DVM", limit: 20 });
        }
        const events: AnnouncementEvent[] = [...sourceEvents];
        let failed = 0;
        await Promise.all(
          filters.map(async (filter) => {
            try {
              const batch = await pool.querySync([url], filter, { maxWait: 6000 });
              events.push(...batch as AnnouncementEvent[]);
            } catch {
              failed += 1;
            }
          }),
        );
        const sourceComplete = modelResult.complete && scrapeResult.complete;
        const note: RelayNote =
          failed === filters.length || (isModelSource && !sourceComplete)
            ? {
                url,
                state: "fail",
                detail: isModelSource && !sourceComplete
                  ? "model feed complete; scrape feed partial (" + scrapeResult.events.length + " reports)"
                  : "no reply",
              }
            : { url, state: "ok", detail: events.length > 0 ? events.length + " events" : "connected" };
        return { note, events, modelQuerySucceeded: modelResult.complete };
      }),
    );

    const seen = new Set<string>();
    const capabilities = [];
    const modelsById = new Map<string, NostrModel>();
    const healthEvents: AnnouncementEvent[] = [];
    const handlers: HandlerHit[] = [];
    const observations: ObservationHit[] = [];
    const crawlerKeys = new Set<string>();

    for (const { events } of settled) {
      for (const event of events) {
        const dedupe = event.id || event.pubkey + ":" + event.kind + ":" + event.created_at;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);

        if (event.kind === NIP35_HEALTH_KIND) {
          healthEvents.push(event);
          continue;
        }

        if (event.kind === NIP35_MODEL_KIND) {
          const model = parseNostrModelEvent(event);
          if (model) {
            // Dedupe the same archive announced by both OpenFace and NostrFace,
            // while retaining distinct revisions that have different infohashes.
            const archiveHash = model.infoHashV2 || model.infoHashV1 || model.revision || model.eventId;
            const key = model.type + ":" + model.modelId + ":" + archiveHash;
            const current = modelsById.get(key);
            if (!current || model.createdAt > current.createdAt) modelsById.set(key, model);
          }
          continue;
        }
        if (!isVerifiedAndUnexpiredNostrEvent(event)) continue;

        if (event.kind === CAPABILITY_KIND) {
          const parsed = parseCapabilityEvent(event, "relay");
          if (parsed) capabilities.push(parsed);
          continue;
        }
        if (event.kind === 16919 && /^[0-9a-f]{64}$/.test(event.pubkey)) {
          crawlerKeys.add(event.pubkey);
          continue;
        }
        if (event.kind === HANDLER_KIND) {
          const agent = parseAnnouncedAgent(event);
          if (agent) {
            capabilities.push(agent);
            continue;
          }
          if (jobKinds(event.tags).length > 0) continue;
          let name = "Nostr app";
          let about = "";
          try {
            const parsedContent = JSON.parse(event.content) as { name?: string; display_name?: string; about?: string };
            name = parsedContent.display_name || parsedContent.name || name;
            about = parsedContent.about || "";
          } catch {
            about = event.content.slice(0, 180);
          }
          handlers.push({
            pubkey: event.pubkey,
            id: event.tags.find((tag) => tag[0] === "d")?.[1] || event.pubkey.slice(0, 8),
            name,
            about: about.slice(0, 220),
            kinds: event.tags.filter((tag) => tag[0] === "k").map((tag) => tag[1]),
            web: event.tags.find((tag) => tag[0] === "web")?.[1],
          });
          continue;
        }
        if (event.kind === WEB_INDEX_KIND) {
          let title = "";
          let summary = "";
          try {
            const parsedContent = JSON.parse(event.content) as { title?: string; description?: string };
            title = parsedContent.title || "";
            summary = parsedContent.description || "";
          } catch {
            continue;
          }
          const pageUrl = event.tags.find((tag) => tag[0] === "u")?.[1];
          const d = event.tags.find((tag) => tag[0] === "d")?.[1];
          if (title && pageUrl && d) {
            observations.push({ pubkey: event.pubkey, d, title, url: pageUrl, summary: summary.slice(0, 180) });
          }
        }
      }
    }

    const previousModelsByKey = new Map(previousLive.models.map((model) => {
      const hash = model.infoHashV2 || model.infoHashV1 || model.revision || model.eventId;
      return [model.type + ":" + model.modelId + ":" + hash, model] as const;
    }));
    const modelsWithPreviousHealth = [...modelsById.entries()].map(([key, model]) => {
      const previous = previousModelsByKey.get(key);
      return previous?.health ? { ...model, health: previous.health } : model;
    });
    const modelSourceQueryFailed = settled.some((item) =>
      modelSourceRelays.has(item.note.url) && !item.modelQuerySucceeded,
    );
    // Merge partial relay results with the last known catalogue; a timeout
    // from one source is not proof that its older listings were removed.
    const modelCandidates = modelSourceQueryFailed && previousLive.models.length > 0
      ? mergeNostrModelCatalogues(modelsWithPreviousHealth, previousLive.models)
      : modelsWithPreviousHealth;
    const models = mergeLatestModelHealth(modelCandidates, healthEvents);
    setLive({
      capabilities,
      models,
      handlers: handlers.slice(0, 12),
      observations: observations.slice(0, 24),
      notes: settled.map((item) => item.note),
      scanning: false,
      scannedAt: Date.now(),
      crawlers: crawlerKeys.size,
    });
    return { capabilities: capabilities.length, models: models.length, handlers: handlers.length, observations: observations.length };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unavailable";
    const previous = currentLive();
    setLive({
      ...previous,
      notes: relays.map((url) => ({ url, state: "fail", detail })),
      scanning: false,
      scannedAt: Date.now(),
    });
    return {
      capabilities: previous.capabilities.length,
      models: previous.models.length,
      handlers: previous.handlers.length,
      observations: previous.observations.length,
    };
  } finally {
    pool.destroy();
  }
}
