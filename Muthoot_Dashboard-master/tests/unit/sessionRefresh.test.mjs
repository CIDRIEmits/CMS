import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = (await readFile(new URL("../../plugins/socket.io.client.ts", import.meta.url), "utf8"))
  .replace(/^import .*;\s*$/m, "").replace("export default ", "");
const current = { statusCode: 200, accessVersion: "v1", data: { name: "User", role: "operator", access: { allHubs: false, hubs: [] }, permissions: ["ViewStatus"] } };

async function setup({ token = "valid-token", fetchSession = async () => current } = {}) {
  const storage = new Map([["user", "old-user"], ["permissions", "old-permissions"]]);
  if (token) storage.set("token", token);
  const state = { value: false };
  const sockets = [];
  const cleanups = [];
  const timers = new Map();
  const requests = [];
  const navigation = [];
  let plugin;
  vm.runInNewContext(source, {
    defineNuxtPlugin: (fn) => { plugin = fn; },
    useRuntimeConfig: () => ({ public: { api: "http://fixture", socketUrl: "http://fixture" } }),
    useState: () => state,
    createError: (options) => Object.assign(new Error(options.statusMessage), options),
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) },
    window: { location: { reload: () => navigation.push("reload"), replace: (path) => navigation.push(path) } },
    $fetch: (...args) => { requests.push(args); return fetchSession(...args, storage); },
    onBeforeUnmount: (fn) => cleanups.push(fn),
    setTimeout: (fn) => { const id = timers.size + 1; timers.set(id, fn); return id; },
    clearTimeout: (id) => timers.delete(id),
    io: () => {
      const handlers = new Map();
      const socket = {
        connects: 0, disconnects: 0,
        on(event, handler) { handlers.set(event, handler); },
        connect() { this.connects++; },
        disconnect() { this.disconnects++; handlers.get("disconnect")?.("io client disconnect"); },
        emit(event, value) { handlers.get(event)?.(value); },
      };
      sockets.push(socket);
      return socket;
    },
  });
  let result, error;
  try { result = await plugin(); } catch (caught) { error = caught; }
  return { result, error, storage, state, sockets, cleanups, timers, requests, navigation };
}

test("startup refreshes the current user/permissions while preserving the exact login token", async () => {
  const app = await setup();
  assert.equal(app.requests[0][0], "http://fixture/api/session");
  assert.equal(app.requests[0][1].headers.authorization, "valid-token");
  assert.equal(app.requests[0][1].cache, "no-store");
  assert.equal(app.storage.get("token"), "valid-token");
  assert.equal(app.storage.get("permissions"), "ViewStatus,");
  assert.equal(JSON.parse(app.storage.get("user")).role, "operator");
  assert.deepEqual(app.navigation, []);
});

test("accessChanged clears cached account data, pauses every socket and reloads once without logging out", async () => {
  const app = await setup();
  const a = app.result.provide.io("valid-token");
  const b = app.result.provide.io("valid-token");
  a.emit("accessChanged");
  b.emit("accessChanged");
  assert.equal(app.state.value, true);
  assert.equal(app.storage.get("token"), "valid-token");
  assert.equal(app.storage.has("user"), false);
  assert.equal(app.storage.has("permissions"), false);
  assert.deepEqual(app.navigation, ["reload"]);
  assert.equal(a.disconnects, 1);
  assert.equal(b.disconnects, 1);
  assert.equal(a.connects + b.connects, 0);
});

test("reconnecting with a changed access version refreshes stale pages, unchanged versions do nothing", async () => {
  const app = await setup();
  const socket = app.result.provide.io("valid-token");
  socket.emit("accessVersion", "v1");
  assert.deepEqual(app.navigation, []);
  socket.emit("accessVersion", "v2");
  assert.deepEqual(app.navigation, ["reload"]);
  assert.equal(app.storage.get("token"), "valid-token");
});

test("invalid authentication clears credentials and returns to login", async () => {
  const app = await setup();
  const socket = app.result.provide.io("valid-token");
  socket.emit("sessionInvalid");
  assert.equal(app.storage.has("token"), false);
  assert.deepEqual(app.navigation, ["/"]);
  const expired = await setup({ fetchSession: async () => { throw { statusCode: 401 }; } });
  assert.equal(expired.storage.has("token"), false);
  assert.deepEqual(expired.navigation, ["/"]);
});

test("network/503 failures block stale account data without discarding a valid login", async () => {
  for (const failure of [{ statusCode: 503 }, new Error("Network unavailable"), { response: { status: 403 } }]) {
    const app = await setup({ fetchSession: async () => { throw failure; } });
    assert.equal(app.error.statusCode, failure.response?.status === 403 ? 403 : 503);
    assert.equal(app.storage.get("token"), "valid-token");
    assert.equal(app.storage.has("permissions"), false);
    assert.deepEqual(app.navigation, []);
  }
});

test("temporary socket authorization failures retry; unmount cancels retry and late logout events", async () => {
  const app = await setup();
  const socket = app.result.provide.io("valid-token");
  socket.emit("connect_error", { data: { statusCode: 503 } });
  assert.equal(app.timers.size, 1);
  assert.deepEqual(app.navigation, []);
  [...app.timers.values()][0]();
  assert.equal(socket.connects, 1);
  app.cleanups[0]();
  assert.equal(app.timers.size, 0);
  socket.emit("accessChanged");
  socket.emit("sessionInvalid");
  assert.equal(app.storage.get("token"), "valid-token");
  assert.deepEqual(app.navigation, []);
});

test("late events from a previous login cannot clear a different account's token", async () => {
  const app = await setup();
  const socket = app.result.provide.io("valid-token");
  app.storage.set("token", "different-token");
  socket.emit("sessionInvalid");
  assert.equal(app.storage.get("token"), "different-token");
  assert.deepEqual(app.navigation, []);
});

test("an unauthenticated startup does not request session data", async () => {
  const app = await setup({ token: null });
  assert.equal(app.requests.length, 0);
  assert.deepEqual(app.navigation, []);
});

test("a pending session response cannot restore a logout or overwrite a different account", async () => {
  for (const nextToken of [null, "other-account"]) {
    const app = await setup({ fetchSession: async (_url, _options, storage) => {
      if (nextToken) storage.set("token", nextToken);
      else storage.delete("token");
      return current;
    } });
    assert.equal(app.storage.get("token") ?? null, nextToken);
    assert.deepEqual(app.navigation, ["reload"]);
    assert.equal(app.state.value, true);
    assert.equal(app.storage.get("user"), "old-user");
  }
});
