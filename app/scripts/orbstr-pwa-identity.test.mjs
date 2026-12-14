import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  renderInstallPageHtml,
  renderWebManifest,
} from "./grok-pwa-shared.mjs";

const APP_NAME = "ORBSTR";
const INSTALL_TEMPLATE = "<main><h1>Add {{APP_NAME}} to your Home Screen</h1><a href=\"{{APP_URL}}\">Open app</a></main>";

test("custom-domain PWA manifest uses the configured Orbstr name and icon", () => {
  const manifest = JSON.parse(renderWebManifest("orbstr.ai", APP_NAME));

  assert.equal(manifest.name, APP_NAME);
  assert.equal(manifest.short_name, APP_NAME);
  assert.equal(manifest.start_url, "/");
  assert.notEqual(manifest.name, "Grok App");
  assert.deepEqual(manifest.icons, [
    {
      src: "/__grok/icon-180.png",
      sizes: "180x180",
      type: "image/png",
    },
  ]);
});

test("Orbstr PWA icon is a real 180 by 180 PNG asset", () => {
  const icon = readFileSync(new URL("../public/__grok/icon-180.png", import.meta.url));

  assert.deepEqual(
    [...icon.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
  assert.equal(icon.readUInt32BE(16), 180);
  assert.equal(icon.readUInt32BE(20), 180);
  assert.ok(icon.byteLength > 5_000);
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

test("development and deployed PWA handlers pass the app's configured title", () => {
  const plugin = readFileSync(new URL("./grok-pwa-plugin.mjs", import.meta.url), "utf8");
  const middleware = readFileSync(
    new URL("../server/middleware/grok-pwa.ts", import.meta.url),
    "utf8",
  );

  assert.match(plugin, /snapshotOgIdentity\(root\)\.site\?\.title/);
  assert.match(middleware, /renderWebManifest\(requestHost\(event\),\s*grokOgIdentity\.site\?\.title\)/);
  assert.match(middleware, /appName:\s*grokOgIdentity\.site\?\.title/);
});
