import assert from "node:assert/strict";
import test from "node:test";
import { finalizeEvent, generateSecretKey } from "nostr-tools/pure";
import { createNostrModelMagnet, parseNostrModelEvent } from "./models.ts";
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
