import assert from "node:assert/strict";
import test from "node:test";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createNostrModelMagnet, mergeLatestModelHealth, mergeNostrModelCatalogues, parseNostrModelEvent, parseNostrModelHealthEvent } from "./models.ts";
import { MODEL_RELAYS, writableRelays } from "./store.ts";

function signedModelEvent(overrides: {
  tags?: string[][];
  content?: string;
} = {}) {
  const secretKey = generateSecretKey();
  return finalizeEvent({
    kind: 2003,
    created_at: 1_800_000_000,
    content: overrides.content ?? "An open model published through NostrFace.",
    tags: overrides.tags ?? [
      ["title", "Example Qwen Model"],
      ["d", "example/qwen-7b"],
      ["x", "a".repeat(40)],
      ["i", `btmh:1220${"b".repeat(64)}`],
      ["type", "model"],
      ["license", "apache-2.0"],
      ["architecture", "qwen"],
      ["quantization", "Q4_K_M"],
      ["params", "7B"],
      ["format", "gguf"],
      ["size", "1024"],
      ["file", "model.gguf", "1024"],
      ["sha256", "model.gguf", "c".repeat(64)],
      ["tracker", "udp://tracker.example.com:6969/announce"],
      ["webseed", "https://cdn.example.com/models/",],
      ["webseed", "https://huggingface.co/example/qwen/resolve/abc123/", "flat"],
      ["category", "openface"],
    ],
  }, secretKey);
}

test("keeps generic NIP-35 torrent listings out of the model and dataset catalogue", () => {
  const genericTorrent = signedModelEvent({
    tags: [
      ["title", "Community archive torrent"],
      ["d", "community/archive"],
      ["x", "d".repeat(40)],
      ["tracker", "udp://tracker.example.com:6969/announce"],
      ["file", "archive.tar", "4096"],
    ],
  });
  assert.equal(parseNostrModelEvent(genericTorrent, 1_800_000_100), null);
});

test("parses a signed NIP-35 model event and preserves archive metadata", () => {
  const parsed = parseNostrModelEvent(signedModelEvent(), 1_800_000_100);
  assert.ok(parsed);
  assert.equal(parsed.title, "Example Qwen Model");
  assert.equal(parsed.modelId, "example/qwen-7b");
  assert.equal(parsed.type, "model");
  assert.equal(parsed.source, "openface");
  assert.equal(parsed.infoHashV2, "b".repeat(64));
  assert.equal(parsed.files[0]?.sha256, "c".repeat(64));
  assert.equal(parsed.quantization, "Q4_K_M");
  assert.equal(parsed.totalSize, 1024);
});

test("supports legacy NIP-35 title tags and PirateFace dataset imports", () => {
  const event = signedModelEvent({
    tags: [
      ["t", "Dataset One"],
      ["d", "community/dataset-one"],
      ["x", "d".repeat(40)],
      ["type", "dataset"],
      ["category", "pirateface"],
      ["file", "data.parquet", "4096"],
    ],
  });
  const parsed = parseNostrModelEvent(event, 1_800_000_100);
  assert.ok(parsed);
  assert.equal(parsed.title, "Dataset One");
  assert.equal(parsed.type, "dataset");
  assert.equal(parsed.source, "pirateface");
  assert.equal(parsed.files[0]?.name, "data.parquet");
});

test("rejects tampered signatures, missing hashes and malformed file checksums", () => {
  const valid = signedModelEvent();
  assert.equal(parseNostrModelEvent({ ...valid, content: "tampered" }, 1_800_000_100), null);
  assert.equal(
    parseNostrModelEvent(signedModelEvent({ tags: [["title", "Bad"], ["d", "bad/model"], ["x", "not-a-hash"]] }), 1_800_000_100),
    null,
  );
  assert.equal(
    parseNostrModelEvent(signedModelEvent({
      tags: [
        ["title", "Bad checksum"],
        ["d", "bad/checksum"],
        ["x", "e".repeat(40)],
        ["file", "model.gguf", "12"],
        ["sha256", "model.gguf", "not-a-checksum"],
      ],
    }), 1_800_000_100),
    null,
  );
});

test("rejects expired, malformed or ambiguous model events", () => {
  const valid = signedModelEvent();
  const expired = finalizeEvent({
    kind: 2003,
    created_at: 1_700_000_000,
    content: "expired",
    tags: [["title", "Expired"], ["d", "expired/model"], ["x", "f".repeat(40)], ["expiration", "1700000001"]],
  }, generateSecretKey());
  assert.equal(parseNostrModelEvent(expired, 1_800_000_000), null);
  assert.equal(parseNostrModelEvent({ ...valid, tags: [...valid.tags, ["d", "other/model"]] }, 1_800_000_100), null);
});

test("builds a dual-hash magnet and omits flat web seeds from BEP-19 ws parameters", () => {
  const parsed = parseNostrModelEvent(signedModelEvent(), 1_800_000_100);
  assert.ok(parsed);
  const magnet = createNostrModelMagnet(parsed);
  assert.match(magnet, /xt=urn:btih:/);
  assert.match(magnet, /xt=urn:btmh:1220/);
  assert.match(magnet, /dn=example%2Fqwen-7b/);
  assert.match(magnet, /tr=udp%3A/);
  assert.match(magnet, /ws=https%3A%2F%2Fcdn.example.com/);
  assert.doesNotMatch(magnet, /huggingface/);
});

test("filters local and IP-literal tracker/web-seed destinations", () => {
  const event = signedModelEvent({
    tags: [
      ["title", "Safe Link Filtering"],
      ["d", "example/safe-links"],
      ["x", "e".repeat(40)],
      ["type", "model"],
      ["tracker", "udp://127.0.0.1:6969/announce"],
      ["tracker", "udp://[::1]:6969/announce"],
      ["webseed", "https://localhost/files/"],
      ["webseed", "https://192.168.1.10/files/"],
      ["webseed", "https://cdn.example.com/files/"],
    ],
  });
  const parsed = parseNostrModelEvent(event, 1_800_000_100);
  assert.ok(parsed);
  assert.deepEqual(parsed.trackers, []);
  assert.deepEqual(parsed.webSeeds, [{ url: "https://cdn.example.com/files/", flat: false }]);
});

test("NostrFace model relays are query-only and never receive Orbstr publications", () => {
  const writePool = writableRelays(["wss://relay.nostrface.co", "wss://relay2.nostrface.co", "wss://relay.example.com"]);
  assert.deepEqual(writePool, ["wss://relay.example.com"]);
  assert.equal(MODEL_RELAYS.length, 2);
});


function signedOpenFaceEvent(overrides: { tags?: string[][]; createdAt?: number } = {}) {
  const secretKey = generateSecretKey();
  return finalizeEvent({
    kind: 2003,
    created_at: overrides.createdAt ?? 1_800_000_000,
    content: "OpenFace native archive announcement",
    tags: overrides.tags ?? [
      ["title", "OpenFace Qwen Archive"],
      ["d", "model:Example/Qwen-7B::0123456789abcdef"],
      ["openface_repo", "model", "Example/Qwen-7B", "", "0123456789abcdef"],
      ["btmh", "1220" + "b".repeat(64)],
      ["size", "1024"],
      ["t", "openface"],
      ["t", "openface:model:example/qwen-7b"],
      ["t", "model"],
      ["t", "gguf"],
      ["file", "model.gguf", "1024", "", "c".repeat(64)],
      ["webseed", "https://openface.co/ws/model/Example/Qwen-7B/0123456789abcdef/"],
      ["webseed", "https://huggingface.co/Example/Qwen-7B/resolve/0123456789abcdef/"],
    ],
  }, secretKey);
}

function signedScrapeEvent(options: {
  createdAt?: number;
  seeders?: number;
  infoHashV1?: string;
  source?: string;
  infoHashV2?: string;
} = {}) {
  const secretKey = generateSecretKey();
  return finalizeEvent({
    kind: 2005,
    created_at: options.createdAt ?? 1_800_000_000,
    content: "",
    tags: [
      ["source", options.source ?? "tracker-scrape"],
      ["x", options.infoHashV1 ?? "a".repeat(40)],
      ["i", "btmh:1220" + (options.infoHashV2 ?? "b".repeat(64))],
      ["t", "example/qwen-7b"],
      ["seeders", String(options.seeders ?? 12)],
      ["leechers", "3"],
      ["completed", "40"],
      ["tracker", "udp://tracker.example.com:6969/announce"],
    ],
  }, secretKey);
}

test("parses OpenFace native kind-2003 events, including v2-only hashes and inline file SHA-256", () => {
  const parsed = parseNostrModelEvent(signedOpenFaceEvent(), 1_800_000_100);
  assert.ok(parsed);
  assert.equal(parsed.source, "openface");
  assert.equal(parsed.type, "model");
  assert.equal(parsed.modelId, "Example/Qwen-7B");
  assert.equal(parsed.revision, "0123456789abcdef");
  assert.equal(parsed.infoHashV1, undefined);
  assert.equal(parsed.infoHashV2, "b".repeat(64));
  assert.equal(parsed.files[0]?.sha256, "c".repeat(64));
  assert.deepEqual(parsed.formats, ["gguf"]);
  assert.equal(parsed.webSeeds.find((seed) => seed.url.includes("huggingface.co"))?.flat, true);
  assert.match(createNostrModelMagnet(parsed), /xt=urn:btmh:1220/);
  assert.doesNotMatch(createNostrModelMagnet(parsed), /xt=urn:btih/);
  assert.doesNotMatch(createNostrModelMagnet(parsed), /huggingface/);
});

test("rejects OpenFace records whose repository identity conflicts with the d tag", () => {
  const event = signedOpenFaceEvent({
    tags: [
      ["title", "Mismatched OpenFace record"],
      ["d", "model:Another/Repo::0123456789abcdef"],
      ["openface_repo", "model", "Example/Qwen-7B", "", "0123456789abcdef"],
      ["btmh", "1220" + "b".repeat(64)],
    ],
  });
  assert.equal(parseNostrModelEvent(event, 1_800_000_100), null);
});

test("parses signed kind-2005 tracker scrape reports and keeps them distinct from seed-status events", () => {
  const parsed = parseNostrModelHealthEvent(signedScrapeEvent(), 1_800_000_100);
  assert.ok(parsed);
  assert.equal(parsed.source, "tracker-scrape");
  assert.equal(parsed.seeders, 12);
  assert.equal(parsed.leechers, 3);
  assert.equal(parsed.completed, 40);
  assert.equal(parsed.infoHashV2, "b".repeat(64));
  assert.equal(
    parseNostrModelHealthEvent(signedScrapeEvent({ source: "seed-status" }), 1_800_000_100),
    null,
  );
  assert.equal(
    parseNostrModelHealthEvent(signedScrapeEvent({ createdAt: 1_800_000_100 + 24 * 60 * 60 + 1 }), 1_800_000_100),
    null,
  );
});

test("attaches only the newest matching scrape report and does not trust a mismatched model ID", () => {
  const model = parseNostrModelEvent(signedModelEvent(), 1_800_000_100);
  assert.ok(model);
  const oldReport = signedScrapeEvent({ createdAt: 1_800_000_010, seeders: 4 });
  const newReport = signedScrapeEvent({ createdAt: 1_800_000_090, seeders: 23 });
  const [updated] = mergeLatestModelHealth([model], [oldReport, newReport], 1_800_000_100);
  assert.equal(updated?.health?.seeders, 23);
  assert.equal(updated?.health?.createdAt, 1_800_000_090);

  const unrelated = signedScrapeEvent({ infoHashV1: "d".repeat(40), infoHashV2: "b".repeat(64), seeders: 99 });
  const [unchanged] = mergeLatestModelHealth([model], [unrelated], 1_800_000_100);
  assert.equal(unchanged?.health, undefined);
});


test("matches v2-only OpenFace models against dual-hash scrape reports", () => {
  const model = parseNostrModelEvent(signedOpenFaceEvent(), 1_800_000_100);
  assert.ok(model);
  assert.equal(model.infoHashV1, undefined);
  const report = signedScrapeEvent({
    infoHashV1: "a".repeat(40),
    infoHashV2: "b".repeat(64),
    seeders: 17,
  });
  const [updated] = mergeLatestModelHealth([model], [report], 1_800_000_100);
  assert.equal(updated?.health?.seeders, 17);
});

test("keeps a newer carried scrape report when a partial relay response returns an older one", () => {
  const model = parseNostrModelEvent(signedModelEvent(), 1_800_000_100);
  assert.ok(model);
  const newer = signedScrapeEvent({ createdAt: 1_800_000_090, seeders: 23 });
  const older = signedScrapeEvent({ createdAt: 1_800_000_010, seeders: 4 });
  const [withNewer] = mergeLatestModelHealth([model], [newer], 1_800_000_100);
  const [afterPartialRefresh] = mergeLatestModelHealth([withNewer!], [older], 1_800_000_100);
  assert.equal(afterPartialRefresh?.health?.seeders, 23);
  assert.equal(afterPartialRefresh?.health?.createdAt, 1_800_000_090);
});

test("preserves old catalogue entries during partial source-relay failures while preferring newer copies", () => {
  const oldEntry = parseNostrModelEvent(signedOpenFaceEvent({ createdAt: 1_799_999_900 }), 1_800_000_100);
  const updatedEntry = parseNostrModelEvent(signedOpenFaceEvent({ createdAt: 1_800_000_000 }), 1_800_000_100);
  assert.ok(oldEntry);
  assert.ok(updatedEntry);
  const preserved = mergeNostrModelCatalogues([], [oldEntry]);
  assert.equal(preserved.length, 1);
  const merged = mergeNostrModelCatalogues([updatedEntry], [oldEntry]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.createdAt, 1_800_000_000);
});

test("includes the exact torrent payload size in generated magnet links", () => {
  const model = parseNostrModelEvent(signedModelEvent(), 1_800_000_100);
  assert.ok(model);
  assert.match(createNostrModelMagnet(model), /xl=1024/);
});
