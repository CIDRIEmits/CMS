import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { parse, compileScript } from "@vue/compiler-sfc";
import { loadPage } from "../helpers/vuePage.mjs";
import { deviceRequest, failureMessage } from "../../utils/deviceAction.mjs";

const ok = async () => ({ statusCode: 200, data: { code: "1234" } });
const refused = (statusCode) => async () => { throw Object.assign(new Error("refused"), { statusCode }); };
const paths = (page) => page.calls.map((call) => call.url.replace("http://fixture/api/", ""));
const panel = { mac_id: "AA:BB", Z1_bp: "0", Z2_bp: "1" };

const mode = (options) => loadPage("components/Status/Mode.vue", { props: { macID: "AA:BB", status: true }, request: ok, ...options });
const table = (options) => loadPage("components/Status/Table.vue", { props: { data: panel }, request: ok, ...options });
const modal = (options) => loadPage("components/Status/Modal.vue", { props: { item: "AA:BB" }, request: ok, ...options });

test("every mode click is sent, including repeats of an earlier one", async () => {
  const page = await mode();
  for (let i = 0; i < 5; i += 1) await page.api.changeMode();
  assert.deepEqual(paths(page), ["N", "D", "N", "D", "N"].map((value) => `changeMode/AA:BB/${value}`));
  assert.equal(page.api.statusRef.value, false);
  assert.deepEqual(page.useFetchCalls, []);
});

test("a refused mode change leaves the button as it was and says why", async () => {
  const page = await mode({ request: refused(403) });
  await page.api.changeMode();
  assert.equal(page.api.statusRef.value, true);
  assert.equal(page.api.busy.value, false);
  assert.deepEqual(page.toasts.map((toast) => [toast.color, toast.text]), [["red", "Your account does not have permission for this action."]]);
});

test("a second click while a mode change is in progress is ignored", async () => {
  let release;
  const page = await mode({ request: () => new Promise((resolve) => { release = resolve; }) });
  const first = page.api.changeMode();
  await page.api.changeMode();
  assert.equal(page.calls.length, 1);
  assert.equal(page.api.statusRef.value, true);
  release({ statusCode: 200 });
  await first;
  assert.equal(page.api.statusRef.value, false);
});

test("without the permission, mode change sends nothing", async () => {
  const page = await mode({ permissions: "ViewStatus,ViewStatusDetailed," });
  await page.api.changeMode();
  assert.equal(page.calls.length, 0);
});

test("zones can be bypassed and restored any number of times", async () => {
  const page = await table();
  assert.equal(page.api.bypassed.value[1], false);
  assert.equal(page.api.bypassed.value[2], true);
  for (const value of [true, false, true, false]) {
    await page.api.bypassToggle(1, value);
    assert.equal(page.api.bypassed.value[1], value);
  }
  assert.deepEqual(paths(page), ["T", "F", "T", "F"].map((value) => `bypassZone/AA:BB/1/${value}`));
  assert.deepEqual(page.useFetchCalls, []);
});

test("a refused bypass does not show the zone as bypassed", async () => {
  const page = await table({ request: refused(403) });
  await page.api.bypassToggle(1, true);
  assert.equal(page.api.bypassed.value[1], false);
  assert.equal(page.api.busy.value[1], false);
  assert.equal(page.toasts[0].title, "Command not sent");
});

test("an account without bypass permission cannot send a bypass", async () => {
  const page = await table({ permissions: "ViewStatus,ChangeMode," });
  await page.api.bypassToggle(1, true);
  assert.equal(page.calls.length, 0);
  assert.equal(page.api.canBypass, false);
});

test("reverse and reset alarm are sent on every click", async () => {
  const page = await modal();
  for (let i = 0; i < 3; i += 1) await page.api.reverseAlarm();
  for (let i = 0; i < 3; i += 1) await page.api.resetAlarm();
  assert.deepEqual(paths(page), [...Array(3).fill("reverseAlarm/AA:BB"), ...Array(3).fill("resetAlarm/AA:BB")]);
  assert.equal(page.toasts.length, 6);
  assert.deepEqual(page.useFetchCalls, []);
});

test("a reverse alarm still waiting does not block a reset", async () => {
  let release;
  const page = await modal({ request: (url) => url.includes("reverse") ? new Promise((resolve) => { release = resolve; }) : ok() });
  const reverse = page.api.reverseAlarm();
  await page.api.resetAlarm();
  assert.deepEqual(paths(page), ["reverseAlarm/AA:BB", "resetAlarm/AA:BB"]);
  release({ statusCode: 200 });
  await reverse;
});

test("view code, password and check ask the server each time and recover from errors", async () => {
  const page = await modal();
  for (const action of ["getAccessCode", "getPassword", "getCheck"]) { await page.api[action](); await page.api[action](); }
  assert.deepEqual(paths(page), ["accessCode", "accessCode", "password", "password", "lastChecked", "lastChecked"].map((name) => `${name}/AA:BB`));
  assert.equal(page.api.accessCode.value, "1234");

  const failing = await modal({ request: refused(404) });
  await failing.api.getAccessCode();
  assert.equal(failing.api.loadingAccess.value, false);
  assert.equal(failing.api.showAccess.value, false);
  assert.equal(failing.toasts.length, 1);
});

test("an account without alarm permissions cannot send alarm commands", async () => {
  const page = await modal({ permissions: "ViewStatus,ViewStatusDetailed,ChangeMode," });
  for (const action of ["reverseAlarm", "resetAlarm", "getAccessCode", "getPassword"]) await page.api[action]();
  assert.equal(page.calls.length, 0);
});

test("a panel request is never cached or silently retried", async () => {
  let options;
  await deviceRequest(async (url, value) => { options = value; return { statusCode: 200 }; }, "http://fixture/x", "token");
  assert.equal(options.retry, 0);
  assert.equal(options.cache, "no-store");
  assert.equal(options.headers.authorization, "token");
  assert.equal(failureMessage({ response: { status: 401 } }), "Your session has expired. Please sign in again.");
  assert.equal(failureMessage(new Error("offline")), "The request could not be completed. Please try again.");
  const rejected = await deviceRequest(async () => ({ statusCode: 500, statusMessage: "Something went wrong." }), "x", "t");
  assert.deepEqual(rejected, { ok: false, message: "Something went wrong." });
});

test("the bypass toggle shows only what its parent passes in", async () => {
  const source = await readFile(new URL("../../components/Common/Toggle.vue", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\bref\(/);
  const events = [];
  const script = compileScript(parse(source).descriptor, { id: "toggle" }).content.replace("export default", "const component =");
  for (const [props, expected] of [[{ enabled: false }, [true]], [{ enabled: true }, [false]], [{ enabled: false, isDisabled: true }, []]]) {
    events.length = 0;
    const api = vm.runInNewContext(script + "\ncomponent.setup(__props, { expose() {}, emit: __emit })", { __props: props, __emit: (name, value) => events.push(value) });
    api.toggle();
    assert.deepEqual(events, expected);
  }
});
