import { isVerifiedAndUnexpiredNostrEvent, type AnnouncementEvent } from "./dvm.ts";

export const NIP35_MODEL_KIND = 2003;
export const NIP35_HEALTH_KIND = 2005;

export type ModelType = "model" | "dataset";
export type ModelSource = "openface" | "pirateface" | "mixed" | "nostr";

export interface NostrModelFile {
  name: string;
  size: number;
  sha256?: string;
  piecesRoot?: string;
}

export interface NostrModelWebSeed {
  url: string;
  flat: boolean;
}

export interface NostrModelHealth {
  eventId: string;
  pubkey: string;
  createdAt: number;
  infoHashV1?: string;
  infoHashV2?: string;
  modelId?: string;
  seeders: number;
  leechers?: number;
  completed?: number;
  trackers: string[];
  source: "tracker-scrape";
}

export interface NostrModel {
  eventId: string;
  pubkey: string;
  createdAt: number;
  title: string;
  modelId: string;
  type: ModelType;
  infoHashV1?: string;
  infoHashV2?: string;
  revision?: string;
  upstream?: string;
  formats: string[];
  totalSize: number;
  trackers: string[];
  webSeeds: NostrModelWebSeed[];
  license?: string;
  architecture?: string;
  quantization?: string;
  params?: string;
  files: NostrModelFile[];
  categories: string[];
  description: string;
  source: ModelSource;
  health?: NostrModelHealth;
}

const HEX40 = /^[0-9a-f]{40}$/i;
const HEX64 = /^[0-9a-f]{64}$/i;
const MAX_TAGS = 2_000;
const MAX_FILES = 500;
const MAX_TEXT = 16_384;

function tagValues(tags: string[][], name: string): string[][] {
  return tags.filter((tag) => tag[0] === name);
}

/** Return undefined when optional and absent, null when duplicated or malformed. */
function oneTag(tags: string[][], name: string): string | undefined | null {
  const values = tagValues(tags, name);
  if (values.length > 1) return null;
  if (values.length === 0) return undefined;
  const value = values[0]?.[1];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function safeExternalHost(hostname: string): boolean {
  let host = hostname.toLowerCase();
  if (host.endsWith(".")) host = host.slice(0, -1);
  if (!host || host.includes(":") || host.startsWith("[") || host.length > 253) return false;

  // Reject all IPv4 literals rather than trying to maintain an incomplete
  // list of private/reserved ranges. Model endpoints are domain names only.
  const ipv4Parts = host.split(".");
  if (
    ipv4Parts.length === 4 &&
    ipv4Parts.every((part) =>
      part.length > 0 &&
      part.length <= 3 &&
      [...part].every((character) => character >= "0" && character <= "9"),
    )
  ) return false;

  if (!host.includes(".")) return false;
  const labels = host.split(".");
  const validLabel = (label: string) =>
    label.length > 0 &&
    label.length <= 63 &&
    !label.startsWith("-") &&
    !label.endsWith("-") &&
    [...label].every((character) =>
      (character >= "a" && character <= "z") ||
      (character >= "0" && character <= "9") ||
      character === "-",
    );
  if (labels.some((label) => !validLabel(label))) return false;

  const reserved = new Set(["localhost", "local", "internal", "lan", "test", "example", "invalid"]);
  const tld = labels.at(-1) ?? "";
  if (reserved.has(tld) || host.endsWith(".home.arpa") || host.endsWith(".onion")) return false;
  if (host === "metadata" || host === "metadata.google.internal") return false;
  return true;
}

function safeHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return false;
    return safeExternalHost(url.hostname);
  } catch {
    return false;
  }
}

function safeTracker(value: string): boolean {
  try {
    const url = new URL(value);
    if (!["udp:", "http:", "https:"].includes(url.protocol) || url.username || url.password) return false;
    return safeExternalHost(url.hostname);
  } catch {
    return false;
  }
}

function isKnownFlatWebSeed(value: string): boolean {
  try {
    const url = new URL(value);
    return url.hostname === "huggingface.co" && /\/resolve\/[^/]+\/?$/.test(url.pathname);
  } catch {
    return false;
  }
}

function optionalText(tags: string[][], name: string, maxLength = 200): string | undefined | null {
  const value = oneTag(tags, name);
  if (value === null) return null;
  if (value === undefined) return undefined;
  return value.length <= maxLength ? value : null;
}

function sourceFromCategories(categories: string[], openFaceNative = false): ModelSource {
  const openface = openFaceNative || categories.some((value) => value.toLowerCase() === "openface");
  const pirateface = categories.some((value) => value.toLowerCase() === "pirateface");
  if (openface && pirateface) return "mixed";
  if (openface) return "openface";
  if (pirateface) return "pirateface";
  return "nostr";
}

function parseV2Hash(tags: string[][]): string | undefined | null {
  const btmh = oneTag(tags, "btmh");
  const iTag = oneTag(tags, "i");
  if (btmh === null || iTag === null) return null;

  let fromBtmh: string | undefined;
  let fromI: string | undefined;
  if (btmh !== undefined) {
    const match = /^1220([0-9a-f]{64})$/i.exec(btmh);
    if (!match) return null;
    fromBtmh = match[1]!.toLowerCase();
  }
  if (iTag !== undefined) {
    const match = /^btmh:1220([0-9a-f]{64})$/i.exec(iTag);
    if (!match) return null;
    fromI = match[1]!.toLowerCase();
  }
  if (fromBtmh && fromI && fromBtmh !== fromI) return null;
  return fromBtmh ?? fromI;
}

/**
 * Parse a NIP-35 kind-2003 event after cryptographic verification.
 *
 * Supports both NostrFace's interoperable NIP-35 tags and OpenFace's native
 * openface_repo / btmh / five-cell file tags. Publisher-provided source
 * labels and hashes remain claims; they are not independent endorsements.
 */
export function parseNostrModelEvent(
  event: AnnouncementEvent,
  nowSeconds = Math.floor(Date.now() / 1000),
): NostrModel | null {
  if (
    !event ||
    event.kind !== NIP35_MODEL_KIND ||
    !Array.isArray(event.tags) ||
    event.tags.length > MAX_TAGS ||
    event.tags.some((tag) => !Array.isArray(tag) || tag.some((part) => typeof part !== "string")) ||
    !isVerifiedAndUnexpiredNostrEvent(event, nowSeconds)
  ) return null;

  const titleTag = oneTag(event.tags, "title");
  if (titleTag === null) return null;
  const legacyTitleTags = tagValues(event.tags, "t");
  const legacyTitle = legacyTitleTags[0]?.[1]?.trim();
  const title = titleTag ?? legacyTitle;
  if (!title || title.length > 160) return null;

  const dTag = oneTag(event.tags, "d");
  if (!dTag || dTag.length > 300) return null;

  const openFaceRepoTags = tagValues(event.tags, "openface_repo");
  if (openFaceRepoTags.length > 1) return null;
  const openFaceRepo = openFaceRepoTags[0];
  let openFaceType: ModelType | undefined;
  let openFaceRepoId: string | undefined;
  let openFaceSubset: string | undefined;
  let openFaceRevision: string | undefined;
  if (openFaceRepo) {
    if (
      openFaceRepo.length !== 5 ||
      (openFaceRepo[1] !== "model" && openFaceRepo[1] !== "dataset") ||
      !openFaceRepo[2] ||
      openFaceRepo[2]!.length > 200 ||
      typeof openFaceRepo[3] !== "string" ||
      typeof openFaceRepo[4] !== "string"
    ) return null;
    openFaceType = openFaceRepo[1] as ModelType;
    openFaceRepoId = openFaceRepo[2]!;
    openFaceSubset = openFaceRepo[3]!;
    openFaceRevision = openFaceRepo[4]!;
    const expectedD = [openFaceType, openFaceRepoId, openFaceSubset, openFaceRevision].join(":");
    if (dTag !== expectedD) return null;
  }

  const typeTag = oneTag(event.tags, "type");
  if (typeTag === null) return null;
  const typeValue = typeTag ?? openFaceType;
  if (typeValue !== "model" && typeValue !== "dataset") return null;
  if (openFaceType && typeValue !== openFaceType) return null;
  const type: ModelType = typeValue;
  const modelId = openFaceRepoId ?? dTag;
  if (!modelId || modelId.length > 200) return null;

  const infoHashV1Tag = oneTag(event.tags, "x");
  if (infoHashV1Tag === null) return null;
  if (infoHashV1Tag !== undefined && !HEX40.test(infoHashV1Tag)) return null;
  const infoHashV2 = parseV2Hash(event.tags);
  if (infoHashV2 === null) return null;
  const infoHashV1 = infoHashV1Tag?.toLowerCase();
  if (!infoHashV1 && !infoHashV2) return null;

  const revisionTag = optionalText(event.tags, "revision", 500);
  const upstreamTag = optionalText(event.tags, "upstream", 500);
  const license = optionalText(event.tags, "license", 200);
  const architecture = optionalText(event.tags, "architecture", 200);
  const quantization = optionalText(event.tags, "quantization", 200);
  const params = optionalText(event.tags, "params", 100);
  if ([revisionTag, upstreamTag, license, architecture, quantization, params].some((value) => value === null)) {
    return null;
  }
  if (openFaceRevision && revisionTag && openFaceRevision !== revisionTag) return null;
  const revision = revisionTag ?? (openFaceRevision || undefined);
  const upstream = upstreamTag ?? undefined;
  if (upstream && !safeHttpUrl(upstream)) return null;

  const sizeValue = oneTag(event.tags, "size");
  if (sizeValue === null) return null;
  let totalSize = 0;
  if (sizeValue !== undefined) {
    if (!/^\d+$/.test(sizeValue)) return null;
    totalSize = Number(sizeValue);
    if (!Number.isSafeInteger(totalSize) || totalSize < 0) return null;
  }

  const shaByName = new Map<string, string>();
  for (const tag of tagValues(event.tags, "sha256")) {
    if (tag.length !== 3 || !tag[1] || !HEX64.test(tag[2] ?? "") || shaByName.has(tag[1]!)) return null;
    shaByName.set(tag[1]!, tag[2]!.toLowerCase());
  }

  const files: NostrModelFile[] = [];
  const fileNames = new Set<string>();
  for (const tag of tagValues(event.tags, "file")) {
    if (tag.length < 3 || tag.length > 5 || !tag[1] || tag[1]!.length > 1_024 || fileNames.has(tag[1]!)) return null;
    if (!/^\d+$/.test(tag[2] ?? "")) return null;
    const size = Number(tag[2]);
    if (!Number.isSafeInteger(size) || size < 0) return null;

    const piecesRoot = tag[3]?.trim().toLowerCase() || undefined;
    const inlineSha256 = tag[4]?.trim().toLowerCase() || undefined;
    if (piecesRoot && !HEX64.test(piecesRoot)) return null;
    if (inlineSha256 && !HEX64.test(inlineSha256)) return null;

    const separateSha256 = shaByName.get(tag[1]!);
    if (inlineSha256 && separateSha256 && inlineSha256 !== separateSha256) return null;
    const file: NostrModelFile = { name: tag[1]!, size };
    const sha256 = inlineSha256 ?? separateSha256;
    if (sha256) file.sha256 = sha256;
    if (piecesRoot) file.piecesRoot = piecesRoot;
    files.push(file);
    fileNames.add(tag[1]!);
    if (files.length > MAX_FILES) return null;
  }
  if ([...shaByName.keys()].some((name) => !fileNames.has(name))) return null;
  if (totalSize === 0 && files.length > 0) {
    totalSize = files.reduce((sum, file) => sum + file.size, 0);
    if (!Number.isSafeInteger(totalSize)) return null;
  }

  const topicTags = legacyTitleTags
    .map((tag) => tag[1]?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value))
    .filter((value, index) => titleTag !== undefined || index > 0);
  const categoryTags = tagValues(event.tags, "category")
    .map((tag) => tag[1]?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value && value.length <= 64));
  const categories = [...new Set([...categoryTags, ...topicTags.filter((value) => value.length <= 64)])].slice(0, 64);

  const formats = [
    ...tagValues(event.tags, "format").map((tag) => tag[1]?.toLowerCase()),
    ...topicTags.filter((value) => ["gguf", "safetensors", "parquet", "multimodal", "onnx", "ggml"].includes(value)),
  ].filter((value): value is string => Boolean(value && /^[a-z0-9.+_-]{1,32}$/.test(value)));
  const uniqueFormats = [...new Set(formats)].slice(0, 32);
  const trackers = [...new Set(tagValues(event.tags, "tracker").map((tag) => tag[1]).filter((value): value is string => Boolean(value && safeTracker(value))))].slice(0, 24);

  const webSeeds: NostrModelWebSeed[] = [];
  for (const tag of tagValues(event.tags, "webseed")) {
    if (tag.length < 2 || tag.length > 3 || !tag[1] || !safeHttpUrl(tag[1])) continue;
    if (tag[2] !== undefined && tag[2] !== "flat") continue;
    if (!webSeeds.some((seed) => seed.url === tag[1])) webSeeds.push({ url: tag[1]!, flat: tag[2] === "flat" || isKnownFlatWebSeed(tag[1]!) });
    if (webSeeds.length >= 24) break;
  }

  if (typeof event.content !== "string" || event.content.length > MAX_TEXT) return null;

  return {
    eventId: event.id!,
    pubkey: event.pubkey,
    createdAt: event.created_at,
    title,
    modelId,
    type,
    infoHashV1,
    infoHashV2,
    revision,
    upstream,
    formats: uniqueFormats,
    totalSize,
    trackers,
    webSeeds,
    license: license ?? undefined,
    architecture: architecture ?? undefined,
    quantization: quantization ?? undefined,
    params: params ?? undefined,
    files,
    categories,
    description: event.content.slice(0, 2_000),
    source: sourceFromCategories(categories, Boolean(openFaceRepo)),
  };
}

/** Parse signed NostrFace kind-2005 tracker-scrape reports. */
export function parseNostrModelHealthEvent(
  event: AnnouncementEvent,
  nowSeconds = Math.floor(Date.now() / 1000),
): NostrModelHealth | null {
  if (
    !event ||
    event.kind !== NIP35_HEALTH_KIND ||
    !Array.isArray(event.tags) ||
    event.tags.length > MAX_TAGS ||
    event.tags.some((tag) => !Array.isArray(tag) || tag.some((part) => typeof part !== "string")) ||
    !isVerifiedAndUnexpiredNostrEvent(event, nowSeconds)
  ) return null;

  if (oneTag(event.tags, "source") !== "tracker-scrape") return null;
  if (event.created_at > nowSeconds + 24 * 60 * 60) return null;

  const infoHashV1Tag = oneTag(event.tags, "x");
  if (infoHashV1Tag === null || (infoHashV1Tag !== undefined && !HEX40.test(infoHashV1Tag))) return null;
  const infoHashV2 = parseV2Hash(event.tags);
  if (infoHashV2 === null) return null;
  const infoHashV1 = infoHashV1Tag?.toLowerCase();
  const modelIdTag = oneTag(event.tags, "t");
  if (!infoHashV1 && !infoHashV2 && !modelIdTag) return null;

  const readCount = (name: string, required: boolean): number | undefined | null => {
    const value = oneTag(event.tags, name);
    if (value === null) return null;
    if (value === undefined) return required ? null : undefined;
    if (!/^\d+$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  };
  const seeders = readCount("seeders", true);
  const leechers = readCount("leechers", false);
  const completed = readCount("completed", false);
  if (seeders === null || seeders === undefined || leechers === null || completed === null) return null;

  const trackers = [...new Set(tagValues(event.tags, "tracker").map((tag) => tag[1]).filter((value): value is string => Boolean(value && safeTracker(value))))].slice(0, 24);
  return {
    eventId: event.id!,
    pubkey: event.pubkey,
    createdAt: event.created_at,
    infoHashV1,
    infoHashV2,
    modelId: modelIdTag ?? undefined,
    seeders,
    leechers,
    completed,
    trackers,
    source: "tracker-scrape",
  };
}

/** Attach only the newest signed scrape report matching each model's torrent hash. */
export function mergeLatestModelHealth(
  models: NostrModel[],
  healthEvents: AnnouncementEvent[],
  nowSeconds = Math.floor(Date.now() / 1000),
): NostrModel[] {
  const health = healthEvents
    .map((event) => parseNostrModelHealthEvent(event, nowSeconds))
    .filter((item): item is NostrModelHealth => item !== null);

  return models.map((model) => {
    const matching = health
      .filter((item) => {
        const comparableV1 = Boolean(item.infoHashV1 && model.infoHashV1);
        const comparableV2 = Boolean(item.infoHashV2 && model.infoHashV2);
        if (!comparableV1 && !comparableV2) {
          return !item.infoHashV1 && !item.infoHashV2 && !model.infoHashV1 && !model.infoHashV2
            && item.modelId === model.modelId;
        }
        if (comparableV1 && item.infoHashV1 !== model.infoHashV1) return false;
        if (comparableV2 && item.infoHashV2 !== model.infoHashV2) return false;
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt);
    const newest = matching[0];
    if (model.health && (!newest || model.health.createdAt > newest.createdAt)) return model;
    return newest ? { ...model, health: newest } : model;
  });
}

/** Preserve known listings when one or more source-relay kind-2003 queries are partial. */
export function mergeNostrModelCatalogues(
  currentModels: NostrModel[],
  previousModels: NostrModel[],
): NostrModel[] {
  const keyOf = (model: NostrModel) => {
    const hash = model.infoHashV2 || model.infoHashV1 || model.revision || model.eventId;
    return model.type + ":" + model.modelId + ":" + hash;
  };
  const merged = new Map<string, NostrModel>();
  for (const model of previousModels) merged.set(keyOf(model), model);
  for (const model of currentModels) {
    const key = keyOf(model);
    const previous = merged.get(key);
    if (!previous || model.createdAt >= previous.createdAt) merged.set(key, model);
  }
  return [...merged.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function createNostrModelMagnet(model: NostrModel): string {
  const parts: string[] = [];
  if (model.infoHashV1) parts.push("xt=urn:btih:" + model.infoHashV1);
  if (model.infoHashV2) parts.push("xt=urn:btmh:1220" + model.infoHashV2);
  if (model.modelId) parts.push("dn=" + encodeURIComponent(model.modelId));
  if (model.totalSize > 0) parts.push("xl=" + model.totalSize);
  for (const tracker of model.trackers) parts.push("tr=" + encodeURIComponent(tracker));
  for (const seed of model.webSeeds) {
    if (!seed.flat) parts.push("ws=" + encodeURIComponent(seed.url));
  }
  if (parts.length === 0) throw new Error("Cannot build a magnet without a torrent infohash.");
  return "magnet:?" + parts.join("&");
}
