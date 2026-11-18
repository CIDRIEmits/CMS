import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test, { after, before } from "node:test";
import { resolve } from "node:path";

const projectRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const nuxtCli = resolve(projectRoot, "node_modules/nuxt/bin/nuxt.mjs");
const baseURL = "http://127.0.0.1:3199";
const safeTestEndpoint = "http://127.0.0.1:5999";
let server;
let serverOutput = "";

before(async () => {
  server = spawn(
    process.execPath,
    [nuxtCli, "dev", "--host", "127.0.0.1", "--port", "3199"],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        API_URL: safeTestEndpoint,
        SOCKET_URL: safeTestEndpoint,
        NUXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  server.stdout.on("data", (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Nuxt dev server exited early:\n${serverOutput}`);
    }
    try {
      const response = await fetch(baseURL);
      if (response.ok) return;
    } catch {
      // Wait until Nuxt is ready to accept the smoke-test request.
    }
    await delay(500);
  }

  server.kill();
  throw new Error(`Nuxt dev server did not start in time:\n${serverOutput}`);
});

after(async () => {
  if (!server || server.exitCode !== null) return;
  server.kill();
  await Promise.race([once(server, "exit"), delay(5_000)]);
});

test("Nuxt serves the frontend shell from the local test server", async () => {
  const response = await fetch(baseURL);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /__nuxt/);
  assert.match(html, /\/_nuxt\//);
});
