import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { loadPage } from "../helpers/vuePage.mjs";

const root = new URL("../../", import.meta.url);
const zones = new Function((await readFile(new URL("data/zones.ts", root), "utf8")).replace("export default", "return"))();
const defaults = [...zones];
const sent = (page) => page.calls.map((call) => `${call.options?.method ?? "GET"} ${call.url.replace("http://fixture/api/", "")}`);

async function devicePage({ params = {}, devices = [], reply } = {}) {
  const posted = [];
  const page = await loadPage("pages/dashboard/master/device/[[deviceID]].vue", {
    params,
    globals: { zones },
    request: async (url, options) => {
      const custom = await reply?.(url, options);
      if (custom !== undefined) return custom;
      if (options.method === "POST") { posted.push(JSON.parse(options.body)); return { statusCode: 200 }; }
      if (url.endsWith("/api/master")) return { statusCode: 200, data: { devices, branches: [] } };
      if (url.includes("DropDowns")) return { statusCode: 200, data: {} };
      throw Object.assign(new Error("not registered"), { statusCode: 404 });
    },
  });
  const shown = [];
  page.api.popup.value = { update: (text) => shown.push(text) };
  await page.api.loadData();
  return { page, posted, shown };
}

test("a new device opens with its own copy of the default zones", async () => {
  const { page } = await devicePage();
  assert.equal(page.api.loading.value, false);
  assert.equal(page.api.data.value.device.Device_ID, null);
  assert.deepEqual([...page.api.data.value.device.Zones], defaults);
  page.api.data.value.device.Zones[0] = "Renamed";
  assert.equal(zones[0], defaults[0]);
});

test("a new device with an unused ID is saved with its zones", async () => {
  const { page, posted } = await devicePage({ devices: [{ Device_ID: "AA:BB:CC:DD:EE:01" }] });
  page.api.data.value.device.Device_ID = "AA:BB:CC:DD:EE:02";
  await page.api.submitForm();
  assert.equal(posted.length, 1);
  assert.equal(posted[0].device.Device_ID, "AA:BB:CC:DD:EE:02");
  assert.equal(posted[0].device.Zones.length, 16);
  assert.equal(page.api.submitting.value, false);
});

test("a new device without an ID is not sent", async () => {
  const { page, posted, shown } = await devicePage();
  const before = page.calls.length;
  for (const id of [null, "   "]) { page.api.data.value.device.Device_ID = id; await page.api.submitForm(); }
  assert.equal(posted.length, 0);
  assert.equal(page.calls.length, before);
  assert.deepEqual(shown, ["Enter the Device ID.", "Enter the Device ID."]);
});

test("a new device cannot overwrite a registered one, however its ID is written", async () => {
  const { page, posted, shown } = await devicePage({ devices: [{ Device_ID: "aabbccddee01", Branch_Code: "0042" }] });
  page.api.data.value.device.Device_ID = "AA:BB:CC:DD:EE:01";
  await page.api.submitForm();
  assert.equal(posted.length, 0);
  assert.equal(shown[0], "This Device ID is already registered to branch 0042. Open it from Master to change it.");
  assert.equal(page.api.submitting.value, false);
});

test("if the registered list cannot be read, nothing is saved", async () => {
  const { page, posted, shown } = await devicePage({ reply: (url) => {
    if (url.endsWith("/api/master")) throw Object.assign(new Error("down"), { statusCode: 500 });
  } });
  page.api.data.value.device.Device_ID = "AA:BB:CC:DD:EE:02";
  await page.api.submitForm();
  assert.equal(posted.length, 0);
  assert.match(shown[0], /Nothing was saved/);
  assert.equal(page.api.submitting.value, false);
});

test("clicking Submit twice on a new device saves once", async () => {
  const { page, posted } = await devicePage();
  page.api.data.value.device.Device_ID = "AA:BB:CC:DD:EE:02";
  await Promise.all([page.api.submitForm(), page.api.submitForm()]);
  assert.equal(posted.length, 1);
});

test("a device opened by its ID still saves, and asks first if the ID is changed", async () => {
  const same = await devicePage({ params: { deviceID: "aa:bb:cc:dd:ee:07" } });
  await same.page.api.submitForm();
  assert.equal(same.posted.length, 1);
  assert.equal(same.posted[0].device.Device_ID, "AA:BB:CC:DD:EE:07");
  assert.equal(same.posted[0].device.Zones.length, 16);

  const changed = await devicePage({ params: { deviceID: "AA:BB:CC:DD:EE:07" } });
  changed.page.api.data.value.device.Device_ID = "AA:BB:CC:DD:EE:08";
  await changed.page.api.submitForm();
  assert.equal(changed.posted.length, 0);
  assert.equal(changed.page.api.deleteOption.value, true);
});

const socket = { connect() {}, on() {} };
const taskPage = (file, request) => loadPage(file, {
  request,
  globals: {
    useNuxtApp: () => ({ $io: () => socket }),
    onMounted() {}, onUnmounted() {}, toRaw: (value) => value,
    localStorage: { getItem: (key) => key === "user" ? '{"email":"a@test"}' : "fixture" },
  },
});
const loaded = async (url) => url.endsWith("/api/status")
  ? { statusCode: 200, data: [{ CMS_status: "online", ZONE_1: 1, Z1_bp: "0" }] }
  : { statusCode: 200, data: { openGroups: [], recentGroups: [] } };

test("Alerts shows counts after a good load", async () => {
  const page = await taskPage("pages/dashboard/alerts.vue", loaded);
  await page.api.loadData();
  assert.equal(page.api.loadFailed.value, false);
  assert.equal(page.api.data.value.length, 1);
  assert.equal(page.api.zoneGauge.value[0], 1);
});

test("Alerts marks every kind of failed load instead of crashing or showing zeros", async () => {
  const cases = [
    async () => { throw Object.assign(new Error("server"), { statusCode: 500 }); },
    async () => ({ statusCode: 200, data: null }),
    async (url) => url.endsWith("/api/status") ? { statusCode: 200, data: [] } : { statusCode: 200, data: {} },
  ];
  for (const request of cases) {
    const page = await taskPage("pages/dashboard/alerts.vue", request);
    await page.api.loadData();
    assert.equal(page.api.loadFailed.value, true);
    assert.equal(page.api.loading.value, false);
    assert.equal(page.api.data.value.length, 0);
    assert.equal(page.toasts.length, 1);
  }
});

test("an expired session returns Alerts and Backlogs to login", async () => {
  for (const file of ["pages/dashboard/alerts.vue", "pages/dashboard/backlogs.vue"]) {
    const page = await taskPage(file, async () => { throw Object.assign(new Error("expired"), { statusCode: 401 }); });
    await page.api.loadData();
    page.timers.forEach((run) => run());
    assert.deepEqual(page.redirects, ["/"]);
  }
});

test("every file that navigates with router defines it", async () => {
  const offenders = [];
  for (const folder of ["components", "pages", "layouts"]) {
    for (const name of await readdir(new URL(folder, root), { recursive: true })) {
      if (!name.endsWith(".vue")) continue;
      const source = await readFile(new URL(`${folder}/${name.replaceAll("\\", "/")}`, root), "utf8");
      if (/\brouter\.(push|replace|go|back)\b/.test(source) && !/const router = useRouter\(\)/.test(source)) offenders.push(name);
    }
  }
  assert.deepEqual(offenders, []);
});

test("a failed Home chart load shows a message, and an expired session returns to login", async () => {
  for (const [statusCode, redirects] of [[500, []], [401, ["/"]]]) {
    const day = { startOf() { return this; }, subtract() { return this; }, add() { return this; }, toISOString: () => "2026-01-01" };
    const page = await loadPage("components/Chart/Area.vue", {
      globals: { moment: () => day },
      request: async () => { throw Object.assign(new Error("failed"), { statusCode }); },
    });
    await page.api.loadData();
    page.timers.forEach((run) => run());
    assert.equal(page.toasts.length, 1);
    assert.deepEqual(page.redirects, redirects);
  }
});
