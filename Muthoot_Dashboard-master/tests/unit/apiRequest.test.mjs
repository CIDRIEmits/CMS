import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { loadPage } from "../helpers/vuePage.mjs";
import { apiRequest } from "../../utils/apiRequest.mjs";

const root = new URL("../../", import.meta.url);
const ok = async () => ({ statusCode: 200, data: {} });
const refused = (statusCode, statusMessage) => async () => {
  throw Object.assign(new Error("refused"), { statusCode, data: { statusMessage } });
};
const sent = (page) => page.calls.map((call) => `${call.options?.method ?? "GET"} ${call.url.replace("http://fixture/api/", "")}`);
const wait = () => new Promise((resolve) => setImmediate(resolve));

test("app code never uses useFetch, which would skip a repeated request", async () => {
  const files = ["app.vue"];
  for (const folder of ["components", "pages", "layouts", "composables", "plugins", "utils", "store"]) {
    let entries = [];
    try { entries = await readdir(new URL(folder, root), { recursive: true }); } catch (error) { if (error.code !== "ENOENT") throw error; }
    files.push(...entries.filter((name) => /\.(vue|js|mjs|ts)$/.test(name)).map((name) => `${folder}/${name.replaceAll("\\", "/")}`));
  }
  assert.ok(files.length > 50);
  const offenders = [];
  for (const file of files) {
    const source = await readFile(new URL(file, root), "utf8");
    if (/\b(useFetch|useLazyFetch|useAsyncData|useLazyAsyncData)\s*\(/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test("apiRequest sends every call and returns the data or the error", async () => {
  let count = 0;
  const fetcher = async () => ({ count: ++count });
  assert.equal((await apiRequest("x", {}, fetcher)).data.value.count, 1);
  assert.equal((await apiRequest("x", {}, fetcher)).data.value.count, 2);
  const failed = await apiRequest("x", {}, refused(403, "Permission denied"));
  assert.equal(failed.data.value, undefined);
  assert.equal(failed.error.value.statusCode, 403);
});

test("the master list is read again after a delete and drops the deleted item", async () => {
  let devices = [{ Device_ID: "A" }, { Device_ID: "B" }];
  const page = await loadPage("pages/dashboard/master/index.vue", { request: async (url, options) => {
    if (options.method === "DELETE") { devices = devices.filter((d) => !url.endsWith(d.Device_ID)); return { statusCode: 200 }; }
    return { statusCode: 200, data: { devices: [...devices], branches: [] } };
  } });
  await page.api.loadData();
  for (const id of ["A", "B"]) {
    page.api.itemToDelete.value = { type: "device", data: { Device_ID: id } };
    await page.api.handleDeleteConfirm("yes");
  }
  assert.deepEqual(sent(page), ["GET master", "DELETE device/A", "GET master", "DELETE device/B", "GET master"]);
  assert.equal(page.api.devices.value.length, 0);
});

test("switching Registered and Unregistered reads the list every time", async () => {
  const socket = { connect() {}, on() {} };
  const page = await loadPage("pages/dashboard/status/[[macID]].vue", {
    request: async () => ({ statusCode: 200, data: [] }),
    globals: { useNuxtApp: () => ({ $io: () => socket }) },
  });
  await page.api.loadData();
  for (let i = 0; i < 3; i += 1) await page.api.loadData(!page.api.unregisteredToggle.value, true);
  assert.deepEqual(sent(page), ["GET status", "GET status?raw=true", "GET status", "GET status?raw=true"]);
});

test("a role permission can be granted, removed and granted again", async () => {
  const page = await loadPage("components/Users/ModalRole.vue", { props: { editMode: true }, request: ok });
  for (const permissions of [["BypassZone"], [], ["BypassZone"]]) {
    page.api.details.value = { name: "Hub", value: "hub", desc: "Hub", permissions };
    await page.api.handleSubmit();
  }
  assert.deepEqual(sent(page), Array(3).fill("PATCH roles"));
  assert.equal(page.emitted.length, 3);
});

test("saving the same device or branch twice sends both saves", async () => {
  for (const [file, submit, path] of [
    ["pages/dashboard/master/device/[[deviceID]].vue", "trueSubmit", "POST device"],
    ["pages/dashboard/master/branch/[[code]].vue", "submitForm", "POST branch"],
  ]) {
    const page = await loadPage(file, { request: ok, params: { deviceID: "new", code: "new" } });
    if (page.api.proceed) page.api.data.value.branch = new Proxy({}, { get: () => "1", ownKeys: () => [] });
    await wait();
    const before = page.calls.length;
    await page.api[submit]();
    await page.api[submit]();
    assert.deepEqual(sent(page).slice(before), [path, path]);
  }
});

test("a refused device save shows the server's reason", async () => {
  const page = await loadPage("pages/dashboard/master/device/[[deviceID]].vue", { params: { deviceID: "new" }, request: refused(400, "Select a branch") });
  const shown = [];
  page.api.popup.value = { update: (text, color) => shown.push([text, color]) };
  await page.api.trueSubmit();
  assert.deepEqual(shown, [["Error 400 : Select a branch", "red"]]);
});

test("if deleting the old device is refused, the new one is not saved", async () => {
  const page = await loadPage("pages/dashboard/master/device/[[deviceID]].vue", {
    params: { deviceID: "AA:BB" },
    request: async (url, options) => {
      if (options.method === "DELETE") throw Object.assign(new Error("refused"), { statusCode: 403 });
      return { statusCode: 200, data: { device: {}, branch: {}, statusReasons: [], providers: [] } };
    },
  });
  page.api.popup.value = { update() {} };
  await wait();
  const before = page.calls.length;
  await page.api.submitFormFinal("yes");
  await wait();
  assert.deepEqual(sent(page).slice(before), ["DELETE device/AA:BB"]);
  assert.equal(page.api.submitting.value, false);
});

test("logging in again with the same details contacts the server again", async () => {
  let issued = 0;
  const page = await loadPage("pages/index.vue", { request: async () => ({ statusCode: 200, user: { token: `token-${++issued}`, permissions: ["ViewStatus"] } }) });
  page.api.details.value = { username: "a@test", password: "Fixture-1" };
  await page.api.handleSubmit();
  assert.equal(page.stored.token, "token-1");
  await page.api.handleSubmit();
  assert.equal(page.stored.token, "token-2");
  assert.deepEqual(sent(page), ["POST login", "POST login"]);
});

test("saving an earlier name again is sent", async () => {
  const page = await loadPage("pages/dashboard/settings.vue", { request: ok });
  await wait();
  const before = page.calls.length;
  for (const value of ["First", "Second", "First"]) {
    page.api.name.value = value;
    await page.api.submit("Name");
  }
  assert.deepEqual(sent(page).slice(before), Array(3).fill("POST user"));
});

test("deleting a user sends a request every time", async () => {
  const page = await loadPage("components/Users/DeleteModalUser.vue", { props: { selectedUser: { email: "a@test" } }, request: ok });
  await page.api.handleSubmit();
  await page.api.handleSubmit();
  assert.deepEqual(sent(page), ["DELETE users", "DELETE users"]);
});
