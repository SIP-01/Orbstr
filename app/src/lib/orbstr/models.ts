import { isVerifiedAndUnexpiredNostrEvent, type AnnouncementEvent } from "./dvm.ts";

export const NIP35_MODEL_KIND = 2003;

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

export interface NostrModel {
  eventId: string;
  pubkey: string;
  createdAt: number;
  title: string;
  modelId: string;
  type: ModelType;
  infoHashV1: string;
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
}

const HEX40 = /^[0-9a-f]{40}$/i;
const HEX64 = /^[0-9a-f]{64}$/i;
const MAX_TAGS = 2_000;
const MAX_FILES = 500;
const MAX_TEXT = 2_000;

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

function optionalText(tags: string[][], name: string, maxLength = 200): string | undefined | null {
  const value = oneTag(tags, name);
  if (value === null) return null;
  if (value === undefined) return undefined;
  return value.length <= maxLength ? value : null;
}

function sourceFromCategories(categories: string[]): ModelSource {
  const openface = categories.some((value) => value.toLowerCase() === "openface");
  const pirateface = categories.some((value) => value.toLowerCase() === "pirateface");
  if (openface && pirateface) return "mixed";
  if (openface) return "openface";
  if (pirateface) return "pirateface";
  return "nostr";
}

/**
 * Parse a NIP-35 kind-2003 event after cryptographic verification.
 *
 * The source category is publisher-supplied provenance, not proof that an
 * external archive independently endorsed the listing. Web seeds and trackers
 * are retained only as user-clickable magnet metadata; Orbstr never fetches
 * them automatically.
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
  const legacyTitleTag = oneTag(event.tags, "t");
  if (titleTag === null || legacyTitleTag === null) return null;
  const title = titleTag ?? legacyTitleTag;
  const modelId = oneTag(event.tags, "d");
  const infoHashV1 = oneTag(event.tags, "x");
  if (!title || !modelId || !infoHashV1 || title.length > 160 || modelId.length > 200 || !HEX40.test(infoHashV1)) {
    return null;
  }

  // Generic NIP-35 torrents are not model catalogue entries. Require the
  // publisher to explicitly declare the specialization before admission.
  const typeValue = oneTag(event.tags, "type");
  if (typeValue !== "model" && typeValue !== "dataset") return null;
  const type: ModelType = typeValue;

  const v2Tags = tagValues(event.tags, "i");
  let infoHashV2: string | undefined;
  if (v2Tags.length > 1) return null;
  if (v2Tags.length === 1) {
    const value = v2Tags[0]?.[1]?.toLowerCase() ?? "";
    if (!value.startsWith("btmh:1220") || !HEX64.test(value.slice(9))) return null;
    infoHashV2 = value.slice(9);
  }

  const metadataNames = ["revision", "upstream", "license", "architecture", "quantization", "params"] as const;
  const metadata: Record<(typeof metadataNames)[number], string | undefined> = {
    revision: undefined,
    upstream: undefined,
    license: undefined,
    architecture: undefined,
    quantization: undefined,
    params: undefined,
  };
  for (const name of metadataNames) {
    const value = optionalText(event.tags, name, 500);
    if (value === null) return null;
    metadata[name] = value;
  }
  if (metadata.upstream && !safeHttpUrl(metadata.upstream)) return null;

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
    if (tag.length !== 3 || !tag[1] || !HEX64.test(tag[2] ?? "") || shaByName.has(tag[1])) return null;
    shaByName.set(tag[1], tag[2].toLowerCase());
  }

  const files: NostrModelFile[] = [];
  const fileNames = new Set<string>();
  for (const tag of tagValues(event.tags, "file")) {
    if (tag.length < 3 || tag.length > 4 || !tag[1] || tag[1].length > 1_024 || fileNames.has(tag[1])) return null;
    if (!/^\d+$/.test(tag[2] ?? "")) return null;
    const size = Number(tag[2]);
    if (!Number.isSafeInteger(size) || size < 0) return null;
    const piecesRoot = tag[3]?.toLowerCase();
    if (piecesRoot !== undefined && !HEX64.test(piecesRoot)) return null;
    const file: NostrModelFile = { name: tag[1], size };
    const sha256 = shaByName.get(tag[1]);
    if (sha256) file.sha256 = sha256;
    if (piecesRoot) file.piecesRoot = piecesRoot;
    files.push(file);
    fileNames.add(tag[1]);
    if (files.length > MAX_FILES) return null;
  }
  if ([...shaByName.keys()].some((name) => !fileNames.has(name))) return null;
  if (totalSize === 0 && files.length > 0) {
    totalSize = files.reduce((sum, file) => sum + file.size, 0);
    if (!Number.isSafeInteger(totalSize)) return null;
  }

  const formats = [...new Set(tagValues(event.tags, "format").map((tag) => tag[1]?.toLowerCase()).filter((value): value is string => Boolean(value && /^[a-z0-9.+_-]{1,32}$/.test(value))))].slice(0, 32);
  const categories = [...new Set(tagValues(event.tags, "category").map((tag) => tag[1]?.trim().toLowerCase()).filter((value): value is string => Boolean(value && value.length <= 64)))].slice(0, 32);
  const trackers = [...new Set(tagValues(event.tags, "tracker").map((tag) => tag[1]).filter((value): value is string => Boolean(value && safeTracker(value))))].slice(0, 24);

  const webSeeds: NostrModelWebSeed[] = [];
  for (const tag of tagValues(event.tags, "webseed")) {
    if (tag.length < 2 || tag.length > 3 || !tag[1] || !safeHttpUrl(tag[1])) continue;
    if (tag[2] !== undefined && tag[2] !== "flat") continue;
    if (!webSeeds.some((seed) => seed.url === tag[1])) webSeeds.push({ url: tag[1], flat: tag[2] === "flat" });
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
    infoHashV1: infoHashV1.toLowerCase(),
    infoHashV2,
    revision: metadata.revision,
    upstream: metadata.upstream,
    formats,
    totalSize,
    trackers,
    webSeeds,
    license: metadata.license,
    architecture: metadata.architecture,
    quantization: metadata.quantization,
    params: metadata.params,
    files,
    categories,
    description: event.content,
    source: sourceFromCategories(categories),
  };
}

export function createNostrModelMagnet(model: NostrModel): string {
  const parts: string[] = [];
  if (model.infoHashV1) parts.push(`xt=urn:btih:${model.infoHashV1}`);
  if (model.infoHashV2) parts.push(`xt=urn:btmh:1220${model.infoHashV2}`);
  if (model.modelId) parts.push(`dn=${encodeURIComponent(model.modelId)}`);
  for (const tracker of model.trackers) parts.push(`tr=${encodeURIComponent(tracker)}`);
  for (const seed of model.webSeeds) {
    if (!seed.flat) parts.push(`ws=${encodeURIComponent(seed.url)}`);
  }
  if (model.totalSize > 0) parts.push(`xl=${model.totalSize}`);
  if (parts.length === 0) throw new Error("Cannot build a magnet without a torrent infohash.");
  return `magnet:?${parts.join("&")}`;
}
