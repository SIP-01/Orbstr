import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  renderInstallPageHtml,
  renderWebManifest,
  grokOgHeadTags,
  injectGrokPwaHead,
} from "./grok-pwa-shared.mjs";

const APP_NAME = "ORBSTR";
const INSTALL_TEMPLATE = "<main><h1>Add {{APP_NAME}} to your Home Screen</h1><a href=\"{{APP_URL}}\">Open app</a></main>";

test("custom-domain PWA manifest uses the configured Orbstr name and icon", () => {
  const manifest = JSON.parse(renderWebManifest("orbstr.ai", APP_NAME));

  assert.equal(manifest.name, APP_NAME);
  assert.equal(manifest.short_name, APP_NAME);
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.background_color, "#10110e");
  assert.equal(manifest.theme_color, "#10110e");
  assert.notEqual(manifest.name, "Grok App");
  assert.deepEqual(manifest.icons, [
    { src: "/icon-180.png", sizes: "180x180", type: "image/png" },
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    {
      src: "/icon-512-maskable.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ]);
});

test("Orbstr PWA icon is a real 180 by 180 PNG asset", () => {
  const icon = readFileSync(new URL("../public/icon-180.png", import.meta.url));

  assert.deepEqual(
    [...icon.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
  assert.equal(icon.readUInt32BE(16), 180);
  assert.equal(icon.readUInt32BE(20), 180);
  assert.ok(icon.byteLength > 2_000);
});

test("Orbstr ships matching app icon assets for Android and iOS", () => {
  const expected = [
    ["icon-180.png", 180],
    ["icon-192.png", 192],
    ["icon-512.png", 512],
    ["icon-512-maskable.png", 512],
  ];

  for (const [filename, size] of expected) {
    const icon = readFileSync(new URL(`../public/__grok/${filename}`, import.meta.url));
    assert.deepEqual([...icon.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(icon.readUInt32BE(16), size, `${filename} width`);
    assert.equal(icon.readUInt32BE(20), size, `${filename} height`);
  }
});

test("Orbstr social previews publish complete Open Graph and Twitter metadata", () => {
  const site = JSON.parse(readFileSync(new URL("../src/lib/og/site.json", import.meta.url), "utf8"));
  const tags = grokOgHeadTags({ host: "www.orbstr.ai", site }).join("\\n");

  assert.ok(tags.includes('property="og:type" content="website"'));
  assert.ok(tags.includes('property="og:site_name" content="ORBSTR"'));
  assert.ok(tags.includes('property="og:description" content="Search engine for AI agents and tools. Powered by SIP-01 and Nostr."'));
  assert.ok(tags.includes('property="og:image" content="https://www.orbstr.ai/og.jpg"'));
  assert.ok(tags.includes('property="og:image:alt" content="ORBSTR — Nostr search for agents"'));
  assert.ok(tags.includes('name="twitter:title" content="ORBSTR"'));
  assert.ok(tags.includes('name="twitter:description" content="Search engine for AI agents and tools. Powered by SIP-01 and Nostr."'));
  assert.ok(tags.includes('name="twitter:image" content="https://www.orbstr.ai/og.jpg"'));
  assert.ok(tags.includes('name="twitter:image:alt" content="ORBSTR — Nostr search for agents"'));
  assert.ok(tags.includes('property="og:image:type" content="image/jpeg"'));
});

test("the website header uses the same Orbstr logo and descriptor as the app identity", () => {
  const ui = readFileSync(new URL("../src/components/ui.tsx", import.meta.url), "utf8");
  const favicon = readFileSync(new URL("../public/favicon.svg", import.meta.url), "utf8");

  assert.ok(ui.includes('src="/favicon.svg"'));
  assert.match(ui, /size-9 shrink-0/);
  assert.match(ui, /Nostr search for agents/);
  assert.match(favicon, /#d6a15a/);
  assert.match(favicon, /#8fbf6a/);
});

test("custom-domain iOS install page uses the configured Orbstr name", () => {
  const html = renderInstallPageHtml(INSTALL_TEMPLATE, {
    host: "orbstr.ai",
    url: "/?install=1&platform=ios",
    appName: APP_NAME,
  });

  assert.match(html, /Add ORBSTR to your Home Screen/);
  assert.doesNotMatch(html, /Grok App/);
  assert.doesNotMatch(html, /\{\{APP_NAME\}\}/);
});

test("Orbstr head injection uses its own manifest and removes all Grok runtime chrome", () => {
  const html = injectGrokPwaHead(
    '<!doctype html><html><head><title>ORBSTR</title><script src="https://grok.com/grok-app-builder/extensions.js" defer></script></head><body></body></html>',
    { host: "www.orbstr.ai", appName: APP_NAME, site: { title: APP_NAME } },
  );

  assert.ok(html.includes('rel="manifest" href="/manifest.webmanifest"'));
  assert.ok(html.includes('rel="apple-touch-icon" href="/icon-180.png"'));
  assert.ok(html.includes('name="apple-mobile-web-app-title" content="ORBSTR"'));
  assert.doesNotMatch(html, /grok-app-builder|grok-project-id|grok:app_id/i);
});

test("development and deployed PWA handlers pass the app's configured title", () => {
  const plugin = readFileSync(new URL("./grok-pwa-plugin.mjs", import.meta.url), "utf8");
  const middleware = readFileSync(
    new URL("../server/middleware/grok-pwa.ts", import.meta.url),
    "utf8",
  );

  assert.match(plugin, /snapshotOgIdentity\(root\)\.site\?\.title/);
  assert.match(plugin, /pathOnly === "\/manifest\.webmanifest"/);
  assert.match(middleware, /path === "\/manifest\.webmanifest"/);
  assert.match(middleware, /renderWebManifest\(requestHost\(event\),\s*grokOgIdentity\.site\?\.title\)/);
  assert.match(middleware, /appName:\s*grokOgIdentity\.site\?\.title/);
});
