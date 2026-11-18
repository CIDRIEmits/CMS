import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const output = new URL("../../.output/public/", import.meta.url);

test("generated PWA keeps its manifest and runtime cache rules", async () => {
  const [manifestText, worker, html] = await Promise.all([
    readFile(new URL("manifest.webmanifest", output), "utf8"),
    readFile(new URL("sw.js", output), "utf8"),
    readFile(new URL("index.html", output), "utf8"),
  ]);
  const manifest = JSON.parse(manifestText);

  assert.equal(manifest.name, "nuxt-app");
  assert.equal(manifest.start_url, "/?standalone=true");
  assert.deepEqual(manifest.icons, [
    {
      src: "/icon.png",
      type: "image/png",
      sizes: "67x67",
      purpose: "any",
    },
  ]);
  assert.match(html, /rel="manifest"/);
  assert.match(worker, /skipWaiting/);
  assert.match(worker, /cacheName:`pages`/);
  assert.match(worker, /cacheName:`assets`/);
  assert.match(worker, /cacheName:`images`/);
  assert.match(worker, /maxEntries:50/);
  assert.doesNotMatch(worker, /api\//i);

  if (process.env.API_URL) assert.ok(html.includes(process.env.API_URL));
  if (process.env.SOCKET_URL) assert.ok(html.includes(process.env.SOCKET_URL));
});
