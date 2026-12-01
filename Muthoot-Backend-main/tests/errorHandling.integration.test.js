import assert from "node:assert/strict";
import test, { mock, after, beforeEach } from "node:test";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import speakeasy from "speakeasy";
import { apiErrorHandler, asyncHandler, runBackground } from "../utils/errorHandling.js";

// All repository/broker operations are synthetic. Do not import production connectors.
process.env.JWT_SALT = "error-tests-only";
process.env.ACCESS_CONTROL_MODE = "enforce";
process.env.DEVELOPMENT = "false";
const id = "AA:BB:CC:DD:EE:01";
const user = { email: "fixture@example.invalid", name: "Fixture", role: "admin", password: bcrypt.hashSync("fixture-password", 4), hasSetPassword: true, mfa: false };
const roles = [{ name: "Super Admin", value: "admin", permissions: 1n }];
let fault;
let processed;
let taskWrites;
let cronRuns;
let notices;
let emitted;
const errors = [];
const errorMock = mock.method(console, "error", (...args) => { errors.push(args); });
mock.method(console, "log", () => {});
const fail = label => {
  if (fault === label) throw Object.assign(new Error("Synthetic failure; private detail must stay out of API responses"), { name: "MongoNetworkError" });
};
const cursor = items => ({ sort() { return this; }, limit() { return this; }, toArray: async () => { fail("log-read"); return items; } });
const oldState = () => ({ mac_id: id, Date_time: "2026-01-01T00:00:00.000Z", CMS_status: "online", ZONE_1: 0 });
const database = {
  auth: {
    findOne: async () => { fail("auth"); return { ...user }; },
    updateOne: async () => { fail("account-write"); return { modifiedCount: 1 }; },
  },
  roles: { findOne: async () => roles[0] },
  devices: { findOne: async () => { fail("device-read"); return { Device_ID: id, Branch_Code: "1", Current_Status: "Active" }; } },
  branches: { findOne: async () => { fail("branch-read"); return { Code: "1", Hub: "Kerala", Vertical: "MFIN" }; } },
  buffer: {
    findOne: async () => { fail("buffer-read"); return oldState(); },
    updateOne: async () => { fail("buffer-write"); processed++; },
    find: () => ({ toArray: async () => { cronRuns++; fail("cron-read"); return fault === "offline-notification" ? [oldState()] : []; } }),
  },
  logs: { find: () => cursor([]), insertOne: async () => { fail("log-write"); } },
  notification: { insertOne: async () => { notices++; fail("notification"); fail("offline-notification"); } },
  counters: { findOneAndUpdate: async () => ({ value: { seq: 1 } }) },
  tasks: { findOne: async () => null, insertOne: async () => { taskWrites++; fail("task-write"); } },
  stats: { findOne: async () => null, updateOne: async () => {} },
  adminLogs: { insertOne: async () => { fail("audit-write"); } },
};
mock.module(new URL("../services/mongodb.service.js", import.meta.url).href, { namedExports: { database, roles } });
mock.module(new URL("../services/scopedEvents.service.js", import.meta.url).href, { namedExports: {
  emitScoped: async () => { emitted++; },
  invalidateAccessDuringWrite: (_req, _res, next) => next(),
} });
mock.module(new URL("../models/backend.js", import.meta.url).href, { namedExports: { io: {} } });
mock.module(new URL("../services/mqtt.service.js", import.meta.url).href, { namedExports: { mqttClient: { publish() {} } } });
mock.module(new URL("../services/mqttDiagnostics.service.js", import.meta.url).href, { namedExports: { recordMqttIngress: async () => {} } });
const { mqttOnMessage } = await import("../models/mqtt.client.js");
const { offlineCronJob } = await import("../utils/cron.js");
const { logger } = await import("../models/logger.js");
const { notify } = await import("../utils/utils.js");
const { authenticate } = await import("../models/authentication.js");
const app = express();
app.use(express.json());
for (const name of ["login", "loginMFA", "changeMode", "users"]) {
  app.use(`/api/${name}`, (await import(`../routes/${name}.js`)).default);
}
app.get("/unexpected", asyncHandler(async () => { throw new Error("Synthetic private detail"); }));
app.use(apiErrorHandler);
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}`;
const authToken = jwt.sign({ user: user.email, role: user.role }, process.env.JWT_SALT, { expiresIn: "5m" });
async function request(path, body) {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", authorization: authToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}
const message = () => Buffer.from(JSON.stringify({ mac_id: id, Date_time: "2026-11-27T12:00:00", CMS_status: "online", ZONE_1: 1 }));
beforeEach(() => { fault = undefined; processed = 0; taskWrites = 0; cronRuns = 0; notices = 0; emitted = 0; errors.length = 0; user.mfa = false; });
after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); errorMock.mock.restore(); });

test("invalid login fields return 400, and a valid login still works afterwards", async () => {
  for (const body of [{}, { username: user.email }, { username: user.email, password: {} }, { username: [], password: "x" }, { username: "", password: "x" }, null]) {
    assert.equal((await request("/api/login", body)).status, 400);
  }
  assert.equal((await authenticate(user.email, undefined)).statusCode, 400);
  const result = await request("/api/login", { username: user.email, password: "fixture-password" });
  assert.equal(result.status, 200);
  assert.equal(jwt.verify(result.body.user.token, process.env.JWT_SALT).user, user.email);
  assert.equal((await request("/api/login", { username: user.email, password: "wrong" })).status, 401);
});

test("MFA login validates fields and preserves successful authenticator login", async () => {
  user.mfa = "JBSWY3DPEHPK3PXP";
  for (const token of [undefined, {}, "abc123", "123"]) {
    assert.equal((await request("/api/loginMFA", { username: user.email, password: "fixture-password", token })).status, 400);
  }
  const token = speakeasy.totp({ secret: user.mfa, encoding: "base32" });
  assert.equal((await request("/api/loginMFA", { username: user.email, token })).status, 400);
  assert.equal((await request("/api/loginMFA", { username: user.email, password: "fixture-password", token })).status, 200);
});

test("database and unexpected HTTP errors respond safely and subsequent requests succeed", async () => {
  fault = "auth";
  const failure = await request("/api/login", { username: user.email, password: "fixture-password" });
  assert.equal(failure.status, 503);
  assert.equal(JSON.stringify(failure.body).includes("private detail"), false);
  fault = undefined;
  assert.deepEqual(await request("/unexpected"), { status: 500, body: { statusCode: 500, statusMessage: "Internal Server Error" } });
  assert.equal((await request("/api/login", { username: user.email, password: "fixture-password" })).status, 200);
});

test("malformed JSON returns a controlled response and does not break later requests", async () => {
  const response = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).statusCode, 400);
  assert.equal((await request("/api/login", { username: user.email, password: "fixture-password" })).status, 200);
});

test("failed MQTT lookups, buffer writes and alarm tasks are caught; the next message can succeed", async () => {
  for (fault of ["device-read", "branch-read", "buffer-read", "buffer-write", "task-write"]) {
    const before = errors.length;
    await assert.doesNotReject(mqttOnMessage("synthetic", message()));
    assert(errors.slice(before).some(args => args[0] === "MQTT message processing failed"), fault);
  }
  fault = undefined;
  processed = 0;
  await mqttOnMessage("synthetic", message());
  assert.equal(processed, 1);
  assert(taskWrites > 0);
});

test("malformed MQTT payloads are reported without writing invalid state", async () => {
  for (const text of ["{", "null", "[]", "42", '{"mac_id":{}}', '{"mac_id":" "}']) {
    await assert.doesNotReject(mqttOnMessage("synthetic", Buffer.from(text)));
  }
  assert.equal(processed, 0);
  await mqttOnMessage("synthetic", message());
  assert.equal(processed, 1);
});

test("event-log and notification persistence failures are reported without rejected background promises", async () => {
  for (fault of ["log-read", "log-write"]) {
    await assert.doesNotReject(logger.log("info", "Synthetic", { deviceState: { mac_id: id }, key: "CMS_status", type: "alert" }));
  }
  fault = "notification";
  await assert.doesNotReject(notify({}, database, { title: "Synthetic", link: `/dashboard/status/${id}` }));
  assert(errors.some(args => args[0] === "Notification storage/delivery failed"));
  fault = undefined;
  await notify({}, database, { title: "Synthetic", link: `/dashboard/status/${id}` });
  assert.equal(notices, 2);
});

test("best-effort audit failures do not turn a completed command into an unhandled rejection", async () => {
  fault = "audit-write";
  assert.equal((await request(`/api/changeMode/${id}/D`)).status, 200);
  await delay(0);
  assert(errors.some(args => args[0] === "Admin audit log write failed"));
});

test("an awaited account-write failure reaches the HTTP error boundary", async () => {
  fault = "account-write";
  const response = await fetch(base + "/api/users", { method: "PATCH", headers: { "content-type": "application/json", authorization: authToken }, body: JSON.stringify({ email: user.email, name: "Updated" }) });
  assert.equal(response.status, 503);
  fault = undefined;
  assert.equal((await request("/api/login", { username: user.email, password: "fixture-password" })).status, 200);
});

test("a failed offline-check tick is reported and the following tick can run", async () => {
  fault = "cron-read";
  await assert.doesNotReject(runBackground("Offline check failed", offlineCronJob));
  assert(errors.some(args => args[0] === "Offline check failed"));
  fault = "offline-notification";
  await assert.doesNotReject(runBackground("Offline check failed", offlineCronJob));
  fault = undefined;
  await runBackground("Offline check failed", offlineCronJob);
  assert.equal(cronRuns, 3);
});

test("background callbacks also catch synchronous throws", async () => {
  await assert.doesNotReject(runBackground("Synthetic callback failed", () => { throw new Error("Synthetic"); }));
  assert(errors.some(args => args[0] === "Synthetic callback failed"));
});
