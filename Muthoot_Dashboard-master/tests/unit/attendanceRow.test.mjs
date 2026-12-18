import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { parse, compileScript } from "@vue/compiler-sfc";
import { createSSRApp } from "vue";
import { renderToString } from "@vue/server-renderer";
import moment from "moment-timezone";

const source = await readFile(new URL("../../components/Reports/Attendance/TableContent.vue", import.meta.url), "utf8");
const { descriptor } = parse(source);

async function renderRow(item) {
  const path = new URL(`./.attendance-row-${process.pid}.mjs`, import.meta.url);
  const script = compileScript(descriptor, { id: "attendance-row", inlineTemplate: true, templateOptions: { ssr: true } });
  try {
    await writeFile(path, script.content);
    const component = (await import(path.href)).default;
    const app = createSSRApp(component, { item: { day: "2026-12-18T00:00:00.000Z", mac_id: "68:09:47:CD:3D:1C", ...item }, branch: "Test branch" });
    // The template uses the auto-imported global `moment`.
    app.config.globalProperties.moment = moment;
    const warnings = [];
    app.config.warnHandler = (message) => warnings.push(message);
    const html = await renderToString(app);
    assert.deepEqual(warnings, []);
    return html;
  } finally {
    await unlink(path).catch(() => {});
  }
}

const text = (html) => html.replace(/<!--.*?-->/g, "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

test("a normal day shows the opening time, closing time and duration", async () => {
  const html = await renderRow({ checkIn: "2026-12-18T09:05:00.000Z", checkOut: "2026-12-18T19:35:00.000Z", duration: 10.5 * 3600000 });
  assert.match(text(html), /9:05 AM/);
  assert.match(text(html), /7:35 PM/);
  assert.match(text(html), /10 hours 30 minutes/);
  assert.doesNotMatch(html, /Possible restart/);
});

test("a possible restart is flagged instead of showing the restart time as the opening", async () => {
  const html = await renderRow({ checkIn: "2026-12-18T07:33:00.000Z", possibleRestart: true });
  assert.match(html, /Possible restart/);
  assert.match(html, /title="Panel restarted around 7:33 AM\. The actual opening time is unknown\."/);
  // The visible cell text must not contain the restart time.
  assert.doesNotMatch(text(html), /7:33 AM/);
});

test("a possible restart never shows a duration, even for an old record that has one", async () => {
  const html = await renderRow({ checkIn: "2026-12-18T07:33:00.000Z", checkOut: "2026-12-18T19:00:00.000Z", duration: 11 * 3600000, possibleRestart: true });
  assert.match(text(html), /7:00 PM/);
  assert.doesNotMatch(text(html), /hours/);
});

test("a flagged day with no recorded time still renders", async () => {
  const html = await renderRow({ possibleRestart: true });
  assert.match(html, /Possible restart/);
  assert.match(html, /title="Panel restarted\. The actual opening time is unknown\."/);
});
