import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { parse, compileScript } from "@vue/compiler-sfc";
import { createSSRApp } from "vue";
import { renderToString } from "@vue/server-renderer";

const source = await readFile(new URL("../../components/Reports/TableContent.vue", import.meta.url), "utf8");
const { descriptor } = parse(source);

async function renderRow(message) {
  const path = new URL(`./.report-row-${process.pid}.mjs`, import.meta.url);
  const script = compileScript(descriptor, {
    id: "report-row",
    inlineTemplate: true,
    templateOptions: { ssr: true },
  });
  try {
    await writeFile(path, script.content.replace("~/utils/reportMessage.mjs", "../../utils/reportMessage.mjs"));
    const component = (await import(path.href)).default;
    const app = createSSRApp(component, {
      item: { timestamp: "2026-12-01T06:00:00Z", mac_id: "00:4B:12:EF:1E:3C", level: "info", message, duration: 60000 },
      branch: "Test branch",
    });
    const warnings = [];
    app.config.warnHandler = (message) => warnings.push(message);
    const html = await renderToString(app);
    assert.deepEqual(warnings, []);
    return html;
  } finally {
    await unlink(path).catch(() => {});
  }
}

test("the actual report row renders its imported formatter and emphasis", async () => {
  const html = await renderRow("bG:Device online bR:Alarm");
  assert.match(html, /Test branch/);
  assert.match(html, /00:4B:12:EF:1E:3C/);
  assert.match(html, /class="font-bold text-m-green">Device:/);
  assert.match(html, /class="font-bold text-m-red">Alarm/);
  assert.ok(html.replace(/<[^>]*>/g, "").includes("Device: online Alarm"));
  assert.match(html, /1 minute/);
});

test("the actual report row escapes HTML and accepts a missing message", async () => {
  const html = await renderRow("Device <img src=x onerror=alert(1)>");
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img\b/);
  assert.match(await renderRow(undefined), /Test branch/);
});
