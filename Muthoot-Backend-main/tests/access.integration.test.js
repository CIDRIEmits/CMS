import assert from "node:assert/strict";
import test, { mock, after } from "node:test";
import { once } from "node:events";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import jwt from "jsonwebtoken";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PermissionField } from "../utils/constants.js";

// Real Express and Socket.IO transports; all database and broker calls use synthetic fixtures.
process.env.JWT_SALT = "access-tests-only";
process.env.ACCESS_CONTROL_MODE = "enforce";
const F = PermissionField.Flags;
const ids = ["AA:AA:AA:AA:AA:01", "AA:AA:AA:AA:AA:02", "AA:AA:AA:AA:AA:03", "AA:AA:AA:AA:AA:04"];
const hubs = ["KOCHI", "BANGALORE"];
const verticals = ["MFIN", "Nidhi", "MVAFL"];
const scoped = { allHubs: false, hubs: [{ hub: "KOCHI", allVerticals: false, verticals: ["MFIN", "Nidhi"] }, { hub: "BANGALORE", allVerticals: false, verticals: ["MVAFL"] }] };
const roleRows = [
  { value: "operator", name: "Operator", permissions: String(PermissionField.All & ~F.Administrator) },
  { value: "admin", name: "Admin", permissions: "1" },
  { value: "history", name: "History only", permissions: String(F.ViewHistory) },
];
const now = Date.now();
const rows = {
  auth: [
    { email: "a@test", name: "A", role: "operator", access: scoped },
    { email: "b@test", name: "B", role: "operator", access: { allHubs: false, hubs: [{ hub: "BANGALORE", allVerticals: true, verticals: [] }] } },
    { email: "admin@test", name: "Super Admin", role: "admin" },
    { email: "unassigned@test", name: "None", role: "operator" },
    { email: "history@test", name: "History", role: "history", access: scoped },
  ],
  roles: roleRows,
  branches: [
    { Code: "1", Hub: "KOCHI", Vertical: "MFIN", Branch_Name: "K1" },
    { Code: "2", Hub: "KOCHI", Vertical: "Nidhi", Branch_Name: "K2" },
    { Code: "3", Hub: "BANGALORE", Vertical: "MVAFL", Branch_Name: "B1" },
    { Code: "4", Hub: "BANGALORE", Vertical: "MFIN", Branch_Name: "B2" },
  ],
  devices: ids.map((Device_ID, i) => ({ Device_ID, Branch_Code: String(i + 1), Current_Status: "Active" })),
  buffer: ids.map((mac_id) => ({ mac_id, CMS_status: "online", Date_time: new Date(now).toISOString() })),
  tasks: ids.map((_, i) => ({ branchCode: String(i + 1), slNo: i + 1, status: "open", tasks: [{ slNo: i + 1, time: now, assigneeEmail: "a@test", assignee: "A", status: "inprogress" }] })),
  notification: ids.map((mac_id) => ({ title: "Device update", link: `/dashboard/status/${mac_id}` })),
  stats: [{ name: "offlineChart", data: [{ day: new Date(), devices: ids }] }],
  staticDB: [{ type: "branchDropDown", hubs, verticals, regions: [], zones: [] }],
  logs: ids.map((mac_id) => ({ mac_id, timestamp: new Date(), message: "Synthetic report" })),
  attendance: ids.map((mac_id) => ({ mac_id, day: new Date().toISOString().slice(0, 10) + "T00:00:00.000Z", checkIn: "09:00", duration: 0 })),
  adminLogs: [],
};
const pipelines = [];
const writes = [];
const publishes = [];
const captureDir = await mkdtemp(join(tmpdir(), "cms-access-fixtures-"));
const captureFile = join(captureDir, "capture.ndjson");
await writeFile(captureFile, ids.map((mac_id) => JSON.stringify({ mac_id, received_at: new Date().toISOString(), topic: "synthetic" })).join("\n"));
after(async () => { await unlink(captureFile); await rmdir(captureDir); });
function values(object, path) {
  if (!path.length) return [object];
  if (Array.isArray(object)) return object.flatMap((v) => values(v, path));
  return values(object?.[path[0]], path.slice(1));
}
function matches(object, query) {
  return Object.entries(query).every(([key, condition]) => {
    if (key === "$or") return condition.some((q) => matches(object, q));
    const actual = values(object, key.split(".")).flat();
    if (condition && typeof condition === "object" && !(condition instanceof Date)) {
      return Object.entries(condition).every(([op, expected]) => {
        if (op === "$in") return actual.some((a) => expected.includes(a));
        if (op === "$gte") return actual.some((a) => a >= expected);
        if (op === "$lte") return actual.some((a) => a <= expected);
        if (op === "$regex") return actual.some((a) => typeof a === "string" && expected.test(a));
        if (op === "$lt") return actual.some((a) => a < expected);
        if (op === "$eq") return actual.some((a) => a === expected);
        throw new Error(`Unsupported fixture matcher: ${op}`);
      });
    }
    return actual.includes(condition);
  });
}
function cursor(items) {
  return { sort() { return this; }, limit() { return this; }, toArray: async () => structuredClone(items) };
}
const database = Object.fromEntries(Object.keys(rows).map((name) => [name, {
  find: (query = {}) => cursor(rows[name].filter((r) => matches(r, query))),
  findOne: async (query) => structuredClone(rows[name].find((r) => matches(r, query)) ?? null),
  countDocuments: async (query) => rows[name].filter((r) => matches(r, query)).length,
  updateOne: async (query, update) => {
    writes.push({ name, query, update });
    const record = rows[name].find((r) => matches(r, query));
    if (record) Object.assign(record, update.$set);
    return { modifiedCount: record ? 1 : 0 };
  },
  insertOne: async (record) => { rows[name].push(structuredClone(record)); return { insertedId: "fixture-id" }; },
  aggregate: (pipeline) => {
    pipelines.push({ name, pipeline });
    let result = structuredClone(rows[name]);
    for (const stage of pipeline) {
      if (stage.$match) result = result.filter((r) => matches(r, stage.$match));
      else if (stage.$skip) result = result.slice(stage.$skip);
      else if (stage.$limit) result = result.slice(0, stage.$limit);
      else if (stage.$lookup) {
        const l = stage.$lookup;
        result = result.map((r) => ({ ...r, [l.as]: structuredClone(rows[l.from].filter((f) => values(r, l.localField.split(".")).includes(f[l.foreignField]))) }));
      } else if (stage.$unwind) {
        const field = stage.$unwind.path.slice(1);
        result = result.flatMap((r) => r[field]?.length ? r[field].map((v) => ({ ...r, [field]: v })) : [{ ...r, [field]: {} }]);
      } else if (stage.$addFields?.convertedDay) result = result.map((r) => ({ ...r, convertedDay: new Date(r.day) }));
      else if (stage.$group) result = [{ TotalCheckIn: result.filter((r) => r.checkIn).length, TotalCheckOut: result.filter((r) => r.checkOut).length }];
    }
    return cursor(result);
  },
} ]));

mock.module(new URL("../services/mongodb.service.js", import.meta.url).href, { namedExports: { database, roles: roleRows.map((r) => ({ ...r, permissions: BigInt(r.permissions) })) } });
mock.module(new URL("../services/mqtt.service.js", import.meta.url).href, { namedExports: { mqttClient: { publish: (...args) => publishes.push(args) } } });
mock.module(new URL("../services/mqttDiagnostics.service.js", import.meta.url).href, { namedExports: { mqttCaptureFilePath: () => captureFile } });
const { app, http, io } = await import("../models/backend.js");
const express = (await import("express")).default;
app.use(express.json());
for (const name of ["status", "master", "tasks", "backlogs", "reports", "notifications", "offlineChart", "changeMode", "bypassZone", "device", "branch", "users", "roles", "register", "mqttDiagnostics", "accessCode", "password", "lastChecked", "resetAlarm", "reverseAlarm"]) {
  app.use(`/api/${name}`, (await import(`../routes/${name}.js`)).default);
}
const { socketMiddleware } = await import("../middlewares/socket.io.js");
const { emitScoped } = await import("../services/scopedEvents.service.js");
io.use(socketMiddleware);
http.listen(0, "127.0.0.1");
await once(http, "listening");
const base = `http://127.0.0.1:${http.address().port}`;
const requireFrontend = createRequire(new URL("../../Muthoot_Dashboard-master/package.json", import.meta.url));
const { io: clientIO } = requireFrontend("socket.io-client");
const clients = [];
after(async () => { clients.forEach((c) => c.close()); await new Promise((resolve) => io.close(resolve)); });
const token = (user) => jwt.sign({ user, role: "admin" }, process.env.JWT_SALT, { expiresIn: "1h" });
async function request(path, user = "a@test", options = {}) {
  const response = await fetch(base + path, { ...options, headers: { authorization: token(user), "content-type": "application/json", ...options.headers } });
  const text = await response.text();
  return { status: response.status, body: response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : text };
}
async function connect(user) {
  const client = clientIO(base, { auth: { token: token(user) }, transports: ["websocket"], reconnection: false });
  clients.push(client);
  await Promise.race([once(client, "connect"), delay(2000).then(() => { throw new Error("Socket connect timed out"); })]);
  return client;
}

test("real HTTP status requests expose only paired grants and ignore forged role claims", async () => {
  assert.deepEqual((await request("/api/status")).body.data.map((r) => r.mac_id), ids.slice(0, 3));
  assert.equal((await request(`/api/status/${ids[3]}`)).status, 404);
  assert.equal((await request(`/api/device/${ids[3]}`)).status, 404);
  assert.equal((await request("/api/status", "unassigned@test")).body.data.length, 0);
  assert.equal((await request("/api/status", "admin@test")).body.data.length, 4);
  assert.equal((await request("/api/users/access-options", "admin@test")).status, 200);
  assert.equal((await request("/api/status", "history@test")).status, 403);
  assert.equal((await request("/api/status", "deleted@test")).status, 401);
  assert.equal((await request("/api/status", "a@test", { headers: { authorization: "invalid-token" } })).status, 401);
});

test("tasks, notification history, master records and charts share the same scope", async () => {
  assert.equal((await request("/api/tasks")).body.data.recentGroups.length, 3);
  assert.equal((await request("/api/notifications")).body.data.length, 3);
  const master = (await request("/api/master")).body.data;
  assert.equal(master.devices.length, 3);
  assert.equal(master.branches.length, 3);
  assert.equal((await request("/api/offlineChart")).body.data.at(-1).count, 3);
  assert.equal((await request("/api/branch/4")).status, 404);
});

test("direct commands and task mutations outside the grant cannot reach the broker or database", async () => {
  const before = writes.length;
  const brokerBefore = publishes.length;
  assert.equal((await request(`/api/changeMode/${ids[3]}/D`)).status, 404);
  assert.equal((await request(`/api/bypassZone/${ids[3]}/1/T`)).status, 404);
  for (const endpoint of ["accessCode", "password", "lastChecked", "resetAlarm", "reverseAlarm"]) {
    assert.equal((await request(`/api/${endpoint}/${ids[3]}`)).status, 404, endpoint);
  }
  assert.equal((await request("/api/tasks/claim/4", "a@test", { method: "POST", body: '{"note":"test"}' })).status, 404);
  assert.equal(writes.length, before);
  assert.equal(publishes.length, brokerBefore);
  assert.equal((await request(`/api/changeMode/${ids[0]}/D`)).status, 200);
  assert.equal(publishes.length, brokerBefore + 1);
});

test("diagnostics, raw status and branch dropdowns cannot reveal devices in another pair", async () => {
  for (const path of ["/api/mqttDiagnostics", "/api/mqttDiagnostics/latest"]) {
    assert.equal((await request(path)).body.data.length, 3);
    assert.equal((await request(path, "unassigned@test")).body.data.length, 0);
    assert.equal((await request(path + `?macID=${ids[3]}`)).body.data.some((r) => r.mac_id === ids[3]), false);
  }
  assert.equal((await request("/api/status?raw=true")).body.data.length, 0);
  const restricted = (await request("/api/branch/config/getDropDowns", "b@test")).body.data;
  assert.deepEqual(restricted.hubs, ["BANGALORE"]);
  assert.deepEqual(restricted.verticals.sort(), ["MFIN", "MVAFL"].sort());
});

test("attendance filters the saved day and joined branch code without widening access", async () => {
  const day = rows.attendance[0].day;
  const query = new URLSearchParams({ "filter[BranchCode][]": "1", "filter[timestamp][]": day });
  query.append("filter[timestamp][]", day);
  const filtered = await request(`/api/reports/attendance?${query}`);
  assert.equal(filtered.status, 200);
  assert.deepEqual(filtered.body.data.map((row) => row.mac_id), [ids[0]]);
  const tomorrow = new Date(new Date(day).getTime() + 86400000).toISOString();
  const empty = await request(`/api/reports/attendance?filter[timestamp][]=${encodeURIComponent(tomorrow)}`);
  assert.equal(empty.status, 200);
  assert.equal(empty.body.data.length, 0);
  const forbidden = await request("/api/reports/attendance?filter[BranchCode][]=4");
  assert.equal(forbidden.body.data.length, 0);
});

test("every report/export scopes before pagination/counting, and exports require authentication", async () => {
  for (const path of ["/history", "/history/exportData", "/attendance", "/attendance/counters", "/attendance/download"]) {
    const result = await request("/api/reports" + path);
    assert.equal(result.status, 200, path);
    const pipeline = pipelines.at(-1).pipeline;
    assert.deepEqual(pipeline[0].$match.mac_id.$in.includes(ids[3]), false, path);
  }
  assert.equal((await fetch(base + "/api/reports/history/exportData")).status, 401);
  assert.equal((await fetch(base + "/api/reports/attendance/download")).status, 401);
  assert.equal((await request("/api/reports/history", "unassigned@test")).body.data.length, 0);
});

test("a scoped account cannot assign access, edit roles, or change global categories", async () => {
  assert.equal((await request("/api/users/access-options")).status, 403);
  assert.equal((await request("/api/users", "a@test", { method: "PATCH", body: JSON.stringify({ email: "a@test", role: "admin", access: { allHubs: true, hubs: [] } }) })).status, 403);
  assert.equal((await request("/api/roles", "a@test", { method: "POST", body: JSON.stringify({ name: "Admin", desc: "Admin", permissions: ["Administrator"] }) })).status, 403);
  assert.equal((await request("/api/branch/config/updateDropDowns", "a@test", { method: "POST", body: JSON.stringify({ type: "del", dropType: "hubs", updateVal: "KOCHI" }) })).status, 403);
  assert.equal((await request("/api/branch/config/updateDropDowns", "admin@test", { method: "POST", body: JSON.stringify({ type: "del", dropType: "hubs", updateVal: "KOCHI" }) })).status, 409);
});

test("access saves reject invalid grants, preserve omitted grants, and protect the current administrator", async () => {
  const unknown = await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "a@test", access: { allHubs: false, hubs: [{ hub: "Unknown", allVerticals: true, verticals: [] }] } }) });
  assert.equal(unknown.status, 400);
  const updated = await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "a@test", name: "Updated A", role: "operator" }) });
  assert.equal(updated.status, 200);
  assert.deepEqual(rows.auth.find((u) => u.email === "a@test").access, scoped);
  assert.equal((await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "admin@test", access: { allHubs: false, hubs: [] } }) })).status, 409);
  const created = await request("/api/register", "admin@test", { method: "POST", body: JSON.stringify({ email: "new@test", name: "New", role: "operator", password: "FixtureOnly9" }) });
  assert.equal(created.status, 200);
  assert.deepEqual(created.body.data.access, { allHubs: false, hubs: [] });
  const account = rows.auth.find((u) => u.email === "new@test");
  account.access = { allHubs: "true", hubs: [] };
  const listing = await request("/api/users", "admin@test");
  assert.deepEqual(listing.body.data.find((u) => u.email === "new@test").access, { allHubs: false, hubs: [] });
  assert.equal((await request("/api/status", "new@test")).body.data.length, 0);
});

test("preparation mode is explicit, while missing mode enforces denial", async () => {
  process.env.ACCESS_CONTROL_MODE = "prepare";
  try { assert.equal((await request("/api/status", "unassigned@test")).body.data.length, 4); }
  finally { delete process.env.ACCESS_CONTROL_MODE; }
  assert.equal((await request("/api/status", "unassigned@test")).body.data.length, 0);
});

test("ambiguous duplicate registry identities do not grant restricted access", async () => {
  rows.devices.push({ Device_ID: ids[0].replaceAll(":", ""), Branch_Code: "4" });
  try { assert.equal((await request(`/api/status/${ids[0]}`)).status, 404); }
  finally { rows.devices.pop(); }
  rows.branches.push({ Code: "1", Hub: "BANGALORE", Vertical: "MFIN" });
  try { assert.equal((await request(`/api/status/${ids[0]}`)).status, 404); }
  finally { rows.branches.pop(); }
});

test("API authorization fails closed when the user lookup is unavailable", async () => {
  const lookup = database.auth.findOne;
  database.auth.findOne = async () => { throw new Error("Fixture database outage"); };
  try { assert.equal((await request("/api/status")).status, 503); }
  finally { database.auth.findOne = lookup; }
});

test("real sockets receive allowed events once, omit other pairs, and check role permissions", async () => {
  const a = await connect("a@test");
  const b = await connect("b@test");
  const admin = await connect("admin@test");
  const history = await connect("history@test");
  const got = new Map([[a, []], [b, []], [admin, []], [history, []]]);
  for (const client of got.keys()) client.on("data", (data) => got.get(client).push(data.mac_id));
  for (const id of ids) await emitScoped("data", { mac_id: id });
  await delay(80);
  assert.deepEqual(got.get(a), ids.slice(0, 3));
  assert.deepEqual(got.get(b), ids.slice(2));
  assert.deepEqual(got.get(admin), ids);
  assert.deepEqual(got.get(history), []);
  for (const event of ["notification", "taskAdd", "taskClaim", "taskClose"]) {
    const seen = [];
    a.on(event, () => seen.push(event));
    await emitScoped(event, event === "notification" ? { link: `/dashboard/status/${ids[3]}` } : { branchCode: "4" });
    await delay(20);
    assert.deepEqual(seen, []);
  }
});

test("branch reassignment uses the registry, ignoring stale ownership in an MQTT payload", async () => {
  const a = await connect("a@test");
  const seen = [];
  a.on("data", (data) => seen.push(data));
  const branch = rows.branches[0];
  branch.Hub = "BANGALORE";
  try {
    assert.equal((await request(`/api/status/${ids[0]}`)).status, 404);
    await emitScoped("data", { mac_id: ids[0], branch: { Hub: "KOCHI", Vertical: "MFIN" } });
    await delay(40);
    assert.deepEqual(seen, []);
  } finally { branch.Hub = "KOCHI"; }
});

test("assignment changes disconnect old sockets and old tokens use the new scope on reconnect", async () => {
  const a = await connect("a@test");
  const disconnected = once(a, "disconnect");
  let notified = false;
  a.once("accessChanged", () => { notified = true; });
  const result = await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "a@test", access: { allHubs: false, hubs: [] } }) });
  assert.equal(result.status, 200);
  await Promise.race([disconnected, delay(2000).then(() => { throw new Error("Old socket was not revoked"); })]);
  assert.equal(notified, true);
  assert.equal((await request("/api/status")).body.data.length, 0);
  const fresh = await connect("a@test");
  const seen = [];
  fresh.on("data", (data) => seen.push(data));
  await emitScoped("data", { mac_id: ids[0] });
  await delay(40);
  assert.deepEqual(seen, []);
});
