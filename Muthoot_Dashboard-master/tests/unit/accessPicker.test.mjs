import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile, unlink } from "node:fs/promises";
import { parse, compileScript } from "@vue/compiler-sfc";
import { createSSRApp } from "vue";
import { renderToString } from "@vue/server-renderer";

const source = await readFile(new URL("../../components/Users/AccessPicker.vue", import.meta.url), "utf8");
const { descriptor } = parse(source);
async function compiled(inlineTemplate, run) {
  const path = new URL(`./.access-picker-${process.pid}-${inlineTemplate}.mjs`, import.meta.url);
  const script = compileScript(descriptor, { id: "access-picker", inlineTemplate, templateOptions: { ssr: inlineTemplate } });
  try {
    await writeFile(path, script.content);
    await run((await import(path.href)).default);
  } finally { await unlink(path).catch(() => {}); }
}

test("the actual access editor updates verticals only within the chosen hub", async () => {
  await compiled(false, async (component) => {
    const initial = { allHubs: false, hubs: [
      { hub: "KOCHI", allVerticals: false, verticals: ["MFIN", "Nidhi"] },
      { hub: "BANGALORE", allVerticals: false, verticals: ["MVAFL"] },
    ] };
    const props = { modelValue: initial, hubs: ["KOCHI", "BANGALORE", "DELHI"], verticals: ["MFIN", "Nidhi", "MVAFL"] };
    const api = component.setup(props, { expose() {}, emit(event, value) { assert.equal(event, "update:modelValue"); props.modelValue = value; } });
    api.setVertical(1, "Nidhi", true);
    assert.deepEqual(props.modelValue.hubs[0].verticals, ["MFIN", "Nidhi"]);
    assert.deepEqual(props.modelValue.hubs[1].verticals, ["MVAFL", "Nidhi"]);
    assert.deepEqual(initial.hubs[1].verticals, ["MVAFL"]);
    api.setAllVerticals(1, true);
    assert.equal(props.modelValue.hubs[1].allVerticals, true);
    assert.deepEqual(props.modelValue.hubs[1].verticals, []);
    api.removeHub(0);
    assert.equal(props.modelValue.hubs[0].hub, "BANGALORE");
    api.setAll(true);
    assert.deepEqual(props.modelValue, { allHubs: true, hubs: [] });
    api.setAll(false);
    assert.deepEqual(props.modelValue, { allHubs: false, hubs: [] });
  });
});

test("the rendered editor identifies unrestricted and unassigned access explicitly", async () => {
  await compiled(true, async (component) => {
    const html = await renderToString(createSSRApp(component, { modelValue: { allHubs: false, hubs: [] }, hubs: ["KOCHI"], verticals: ["MFIN"] }));
    assert.match(html, /No hubs assigned/);
    assert.match(html, /All hubs and verticals/);
    assert.match(html, /aria-label="Hub to add"/);
    const all = await renderToString(createSSRApp(component, { modelValue: { allHubs: true, hubs: [] } }));
    assert.doesNotMatch(all, /No hubs assigned/);
    assert.match(all, /checked/);
  });
});
