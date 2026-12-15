import assert from "node:assert/strict";
import test from "node:test";
import { parseNostrFaceRelayRecord } from "./relayDiscovery.ts";

const NOSTRFACE_PUBKEY = "abab7fb1838a7aa61cedb1398107651aba219b79c5835eb0c70b58a676d46742";

test("discovers and normalizes only public WSS relays from the NostrFace NIP-05 identity", () => {
  const relays = parseNostrFaceRelayRecord({
    names: {
      _: NOSTRFACE_PUBKEY,
      indexer: NOSTRFACE_PUBKEY,
      nostrface: NOSTRFACE_PUBKEY,
    },
    relays: {
      [NOSTRFACE_PUBKEY]: [
        "wss://relay.nostrface.co/",
        "wss://relay2.nostrface.co",
        "wss://relay.nostrface.co/",
        "ws://nostrfacer765mwwdv5rktad4zxdbs33x3d2bbnxpkd4juk4f6v5ityd.onion/relay",
        "wss://localhost",
        "wss://127.0.0.1",
        "https://nostrface.co",
        "wss://user:pass@relay.nostrface.co",
      ],
    },
  });

  assert.deepEqual(relays, [
    "wss://relay.nostrface.co",
    "wss://relay2.nostrface.co",
  ]);
});

test("rejects malformed or unbound NIP-05 relay records", () => {
  assert.deepEqual(parseNostrFaceRelayRecord(null), []);
  assert.deepEqual(parseNostrFaceRelayRecord({ names: {}, relays: {} }), []);
  assert.deepEqual(parseNostrFaceRelayRecord({
    names: { _: "not-a-pubkey" },
    relays: { "not-a-pubkey": ["wss://relay.nostrface.co"] },
  }), []);
  assert.deepEqual(parseNostrFaceRelayRecord({
    names: { _: NOSTRFACE_PUBKEY },
    relays: { [NOSTRFACE_PUBKEY]: ["ws://relay.nostrface.co", "https://relay.nostrface.co"] },
  }), []);
});
