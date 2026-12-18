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
// The few aggregation expressions the report pipelines use in $addFields.
function evaluate(expression, doc, item) {
  const run = (e) => evaluate(e, doc, item);
  if (typeof expression === "string") {
    if (expression.startsWith("$$this.")) return item?.[expression.slice(7)];
    if (expression.startsWith("$")) return expression.slice(1).split(".").reduce((value, key) => value?.[key], doc);
    return expression;
  }
  if (Array.isArray(expression)) return expression.map(run);
  if (!expression || typeof expression !== "object") return expression;
  const [operator, args] = Object.entries(expression)[0] ?? [];
  if (!operator?.startsWith("$")) return Object.fromEntries(Object.entries(expression).map(([k, v]) => [k, run(v)]));
  if (operator === "$ifNull") return args.map(run).find((v) => v !== undefined && v !== null);
  if (operator === "$replaceAll") return run(args.input).split(args.find).join(args.replacement);
  if (operator === "$toLower") return String(run(args) ?? "").toLowerCase();
  if (operator === "$arrayElemAt") return run(args[0])?.[args[1]];
  if (operator === "$filter") return run(args.input).filter((entry) => evaluate(args.cond, doc, entry));
  if (operator === "$eq") return run(args[0]) === run(args[1]);
  if (operator === "$cond") return run(args[0]) ? run(args[1]) : run(args[2]);
  throw new Error(`Unsupported fixture expression: ${operator}`);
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
  updateMany: async (query, update) => {
    const records = rows[name].filter((r) => matches(r, query));
    for (const record of records) Object.assign(record, update.$set);
    return { modifiedCount: records.length };
  },
  deleteOne: async (query) => {
    const index = rows[name].findIndex((r) => matches(r, query));
    if (index !== -1) rows[name].splice(index, 1);
    return { deletedCount: index === -1 ? 0 : 1 };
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
        result = result.map((r) => ({ ...r, [l.as]: structuredClone(rows[l.from].filter((f) => values(r, l.localField.split(".")).flat().includes(f[l.foreignField]))) }));
      } else if (stage.$unwind) {
        const field = stage.$unwind.path.slice(1);
        result = result.flatMap((r) => r[field]?.length ? r[field].map((v) => ({ ...r, [field]: v })) : [{ ...r, [field]: {} }]);
      } else if (stage.$addFields?.convertedDay) result = result.map((r) => ({ ...r, convertedDay: new Date(r.day) }));
      else if (stage.$addFields) result = result.map((r) => ({ ...r, ...Object.fromEntries(Object.entries(stage.$addFields).map(([k, v]) => [k, evaluate(v, r)])) }));
      else if (stage.$project) result = result.map((r) => Object.fromEntries(Object.entries(stage.$project)
        .map(([k, v]) => [k, v === 1 ? r[k] : evaluate(v, r)]).concat([["_id", r._id]]).filter(([, v]) => v !== undefined)));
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
for (const name of ["session", "status", "master", "tasks", "backlogs", "reports", "notifications", "offlineChart", "changeMode", "bypassZone", "device", "branch", "users", "roles", "register", "mqttDiagnostics", "accessCode", "password", "lastChecked", "resetAlarm", "reverseAlarm"]) {
  app.use(`/api/${name}`, (await import(`../routes/${name}.js`)).default);
}
const { socketMiddleware } = await import("../middlewares/socket.io.js");
const { emitScoped, invalidateAccessDuringWrite, accessChanging } = await import("../services/scopedEvents.service.js");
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
async function connect(user, tokenValue = token(user)) {
  const client = clientIO(base, { auth: { token: tokenValue }, transports: ["websocket"], reconnection: false });
  client.accessVersions = [];
  client.on("accessVersion", (version) => client.accessVersions.push(version));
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

// Registry records written the older ways, with report rows in the standard form.
async function withOldStyleRegistry(run) {
  const saved = { devices: structuredClone(rows.devices), logs: structuredClone(rows.logs), branches: structuredClone(rows.branches) };
  const compact = "AABBCCDD0011";
  const standard = "AA:BB:CC:DD:00:11";
  const twice = "AA:BB:CC:DD:00:22";
  rows.branches.find((b) => b.Code === "1").Region = "South, Zone A";
  rows.devices.push(
    { Device_ID: compact, Branch_Code: "1" },
    { Device_ID: "aabbccdd0022", Branch_Code: "2" },
    { Device_ID: twice, Branch_Code: "3" },
  );
  rows.logs.splice(0, rows.logs.length,
    { mac_id: "FF:FF:FF:FF:FF:FF", timestamp: new Date(), message: "Unregistered panel" },
    { mac_id: standard, timestamp: new Date(), message: "Compact registry record" },
    { mac_id: twice, timestamp: new Date(), message: "Registered twice" },
  );
  try {
    await run({ standard, twice });
  } finally {
    for (const name of Object.keys(saved)) rows[name].splice(0, rows[name].length, ...saved[name]);
  }
}

test("history shows branch code and region, including for devices registered without colons", async () => {
  await withOldStyleRegistry(async ({ standard, twice }) => {
    const result = await request("/api/reports/history", "admin@test");
    assert.equal(result.status, 200);
    const data = result.body.data;
    assert.equal(data.length, 3, "a device registered twice must not duplicate its row");
    const byMac = Object.fromEntries(data.map((row) => [row.mac_id, row]));
    assert.deepEqual([byMac[standard].Branch_Name, byMac[standard].Branch_Code, byMac[standard].Region], ["K1", "1", "South, Zone A"]);
    assert.equal(byMac[twice].Branch_Code, "3", "the standard-form registry entry wins");
    assert.equal(byMac["FF:FF:FF:FF:FF:FF"].Branch_Code, undefined);

    const byCode = await request("/api/reports/history?filter[BranchCode][]=1", "admin@test");
    assert.deepEqual(byCode.body.data.map((row) => row.mac_id), [standard]);
  });
});

test("history export keeps its columns when the first row has no branch, and quotes commas", async () => {
  await withOldStyleRegistry(async ({ standard }) => {
    const response = await fetch(base + "/api/reports/history/exportData", { headers: { authorization: token("admin@test") } });
    assert.equal(response.status, 200);
    const lines = (await response.text()).split("\n");
    assert.equal(lines[0], "_id,level,timestamp,mac_id,key,type,message,duration,Branch_Name,Branch_Code,Region");
    assert.equal(lines.length, 4);
    assert.ok(lines[1].endsWith(",Unregistered panel,,,,"), lines[1]);
    assert.ok(lines.find((line) => line.includes(standard)).endsWith(',K1,1,"South, Zone A"'));
  });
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
  const originalToken = a.auth.token;
  const b = await connect("b@test");
  const admin = await connect("admin@test");
  let unrelatedChanges = 0;
  b.on("accessChanged", () => unrelatedChanges++);
  admin.on("accessChanged", () => unrelatedChanges++);
  const disconnected = once(a, "disconnect");
  let notified = false;
  a.once("accessChanged", () => { notified = true; });
  const result = await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "a@test", access: { allHubs: false, hubs: [] } }) });
  assert.equal(result.status, 200);
  await Promise.race([disconnected, delay(2000).then(() => { throw new Error("Old socket was not revoked"); })]);
  assert.equal(notified, true);
  assert.equal(b.connected, true);
  assert.equal(admin.connected, true);
  assert.equal(unrelatedChanges, 0);
  assert.equal((await request("/api/status")).body.data.length, 0);
  const session = await request("/api/session", "a@test", { headers: { authorization: originalToken } });
  assert.equal(session.status, 200);
  const fresh = await connect("a@test", originalToken);
  const seen = [];
  fresh.on("data", (data) => seen.push(data));
  await emitScoped("data", { mac_id: ids[0] });
  await delay(40);
  assert.deepEqual(seen, []);
});

async function settled() {
  for (let i = 0; accessChanging() && i < 100; i++) await delay(10);
  assert.equal(accessChanging(), false, "Access refresh must finish");
}

test("session refresh returns current permissions without a password or new token, preserving Super Admin", async () => {
  const response = await fetch(base + "/api/session", { headers: { authorization: token("admin@test") } });
  assert.equal(response.headers.get("cache-control"), "no-store");
  const admin = await request("/api/session", "admin@test");
  assert.equal(admin.status, 200);
  assert.equal(admin.body.data.access.allHubs, true);
  assert.ok(admin.body.data.permissions.includes("Administrator"));
  assert.ok(admin.body.data.permissions.includes("ViewStatus"));
  assert.ok(admin.body.data.permissions.includes("EditUser"));
  assert.equal("password" in admin.body.data, false);
  assert.equal("token" in admin.body.data, false);
  const limited = await request("/api/session", "a@test");
  assert.equal(limited.status, 200);
  assert.deepEqual(limited.body.data.access, { allHubs: false, hubs: [] });
  assert.equal((await request("/api/session", "missing@test")).status, 401);
});

test("name-only and no-op saves leave every socket connected", async () => {
  const a = await connect("a@test");
  const b = await connect("b@test");
  const admin = await connect("admin@test");
  let changes = 0;
  for (const client of [a, b, admin]) client.on("accessChanged", () => changes++);
  for (const body of [{ email: "a@test", name: "Renamed" }, { email: "a@test", access: { allHubs: false, hubs: [] } }]) {
    assert.equal((await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify(body) })).status, 200);
    await settled();
  }
  await delay(30);
  assert.equal(changes, 0);
  assert.ok([a, b, admin].every((client) => client.connected));
});

test("a role permission change refreshes that role only, and old tokens still authenticate with new permissions", async () => {
  rows.auth.find((user) => user.email === "a@test").access = scoped;
  const a = await connect("a@test");
  const admin = await connect("admin@test");
  const disconnected = once(a, "disconnect");
  const permissions = roleRows[0].permissions;
  try {
    assert.equal((await request("/api/roles", "admin@test", { method: "PATCH", body: JSON.stringify({ value: "operator", permissions: ["ViewHistory"] }) })).status, 200);
    await disconnected;
    assert.equal(admin.connected, true);
    const session = await request("/api/session", "a@test");
    assert.equal(session.status, 200);
    assert.deepEqual(session.body.data.permissions, ["ViewHistory"]);
    assert.equal((await request("/api/status", "a@test")).status, 403);
    const fresh = await connect("a@test");
    const seen = [];
    fresh.on("data", (data) => seen.push(data));
    await emitScoped("data", { mac_id: ids[2] });
    await delay(30);
    assert.deepEqual(seen, []);
  } finally { roleRows[0].permissions = permissions; }
});

test("device ownership changes refresh accounts gaining or losing visibility, not Super Admin", async () => {
  const aRow = rows.auth.find((user) => user.email === "a@test");
  aRow.access = scoped;
  const a = await connect("a@test");
  const b = await connect("b@test");
  const admin = await connect("admin@test");
  const changes = Promise.all([once(a, "accessChanged"), once(b, "accessChanged")]);
  const device = rows.devices[0];
  const branch = device.Branch_Code;
  // Use the same write boundary as the registry routes, with synthetic records only.
  const writeRequest = {};
  invalidateAccessDuringWrite(writeRequest, { locals: { accessChanged: true } }, () => {});
  device.Branch_Code = "4";
  writeRequest.finishAccessWrite();
  try {
    await Promise.race([changes, delay(2000).then(() => { throw new Error("Ownership refresh missing"); })]);
    assert.equal(admin.connected, true);
    assert.equal((await request(`/api/status/${ids[0]}`, "a@test")).status, 404);
    assert.equal((await request(`/api/status/${ids[0]}`, "b@test")).status, 200);
  } finally { device.Branch_Code = branch; }
});

test("deleted accounts receive sessionInvalid while other accounts stay connected", async () => {
  rows.auth.push({ email: "removed@test", name: "Removed", role: "operator", access: scoped });
  const removed = await connect("removed@test");
  const admin = await connect("admin@test");
  const invalid = once(removed, "sessionInvalid");
  assert.equal((await request("/api/users", "admin@test", { method: "DELETE", body: JSON.stringify({ email: "removed@test" }) })).status, 200);
  await invalid;
  assert.equal(admin.connected, true);
  assert.equal((await request("/api/session", "removed@test")).status, 401);
});

test("transient session lookup failures return 503 instead of invalidating authentication", async () => {
  const lookup = database.auth.findOne;
  database.auth.findOne = async () => { throw new Error("Synthetic outage"); };
  try { assert.equal((await request("/api/session", "a@test")).status, 503); }
  finally { database.auth.findOne = lookup; }
});

test("a reconnect reports changed access even if the browser missed the edit event", async () => {
  const a = await connect("a@test");
  await delay(20);
  const previous = a.accessVersions.at(-1);
  assert.ok(previous);
  a.disconnect();
  assert.equal((await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "a@test", access: { allHubs: false, hubs: [] } }) })).status, 200);
  await settled();
  const connected = once(a, "connect");
  const version = once(a, "accessVersion");
  a.connect();
  await connected;
  const [current] = await version;
  assert.notEqual(current, previous);
  assert.equal(current, (await request("/api/session", "a@test")).body.accessVersion);
});

test("expiry requires login again without disconnecting another account", async () => {
  const admin = await connect("admin@test");
  const shortToken = jwt.sign({ user: "a@test" }, process.env.JWT_SALT, { expiresIn: "1s" });
  const short = await connect("a@test", shortToken);
  const invalid = once(short, "sessionInvalid");
  await Promise.race([invalid, delay(2000).then(() => { throw new Error("Expiry notification missing"); })]);
  assert.equal(admin.connected, true);
  assert.equal((await request("/api/session", "a@test", { headers: { authorization: shortToken } })).status, 401);
});

test("revalidation failure closes only uncertain subscriptions and keeps valid authentication usable", async () => {
  const a = await connect("a@test");
  const b = await connect("b@test");
  let invalid = 0;
  a.on("sessionInvalid", () => invalid++);
  const refresh = once(a, "accessChanged");
  const lookup = database.auth.findOne;
  database.auth.findOne = async (query) => {
    if (query.email === "a@test") throw new Error("Synthetic scoped lookup failure");
    return lookup(query);
  };
  try {
    assert.equal((await request("/api/users", "admin@test", { method: "PATCH", body: JSON.stringify({ email: "b@test", name: "B renamed" }) })).status, 200);
    await Promise.race([refresh, delay(2000).then(() => { throw new Error("Uncertain subscription stayed active"); })]);
    assert.equal(invalid, 0);
    assert.equal(b.connected, true);
  } finally { database.auth.findOne = lookup; }
  assert.equal((await request("/api/session", "a@test", { headers: { authorization: a.auth.token } })).status, 200);
});

test("overlapping writes cannot resume a stale subscription or authorize a mid-write session", async () => {
  const account = rows.auth.find((user) => user.email === "a@test");
  account.access = scoped;
  const a = await connect("a@test");
  const changed = once(a, "accessChanged");
  const lookup = database.auth.findOne;
  let release, observed;
  const blocked = new Promise((resolve) => { release = resolve; });
  const reading = new Promise((resolve) => { observed = resolve; });
  let paused = false;
  database.auth.findOne = async (query) => {
    const value = await lookup(query);
    if (query.email === "a@test" && !paused) { paused = true; observed(); await blocked; }
    return value;
  };
  function write(access) {
    const writeRequest = {};
    invalidateAccessDuringWrite(writeRequest, { locals: { accessChanged: true } }, () => {});
    account.access = access;
    writeRequest.finishAccessWrite();
  }
  try {
    write({ allHubs: false, hubs: [] });
    await reading;
    write({ allHubs: false, hubs: [{ hub: "BANGALORE", allVerticals: false, verticals: ["MFIN"] }] });
    assert.equal((await request("/api/session", "admin@test")).status, 409);
    const seen = [];
    a.on("data", (data) => seen.push(data));
    await emitScoped("data", { mac_id: ids[0] });
    assert.deepEqual(seen, []);
    release();
    await Promise.race([changed, delay(2000).then(() => { throw new Error("Final access not refreshed"); })]);
    await settled();
    assert.deepEqual((await request("/api/status", "a@test")).body.data.map((record) => record.mac_id), [ids[3]]);
  } finally { release(); database.auth.findOne = lookup; }
});

test("an aborted browser request cannot resume delivery before its pending access write completes", async () => {
  rows.auth.find((user) => user.email === "a@test").access = scoped;
  const a = await connect("a@test");
  const b = await connect("b@test");
  const changed = once(a, "accessChanged");
  const update = database.auth.updateOne;
  let release, started;
  const blocked = new Promise((resolve) => { release = resolve; });
  const writing = new Promise((resolve) => { started = resolve; });
  database.auth.updateOne = async (...args) => { started(); await blocked; return update(...args); };
  const abort = new AbortController();
  try {
    const response = request("/api/users", "admin@test", { method: "PATCH", signal: abort.signal, body: JSON.stringify({ email: "a@test", access: { allHubs: false, hubs: [] } }) }).catch((error) => error);
    await writing;
    abort.abort();
    assert.equal((await response).name, "AbortError");
    await delay(20);
    assert.equal(accessChanging(), true);
    const seen = [];
    a.on("data", (data) => seen.push(data));
    await emitScoped("data", { mac_id: ids[0] });
    assert.deepEqual(seen, []);
    release();
    await Promise.race([changed, delay(2000).then(() => { throw new Error("Aborted write was not revalidated"); })]);
    await settled();
    assert.equal(b.connected, true);
    assert.equal((await request("/api/status", "a@test")).body.data.length, 0);
  } finally { release(); database.auth.updateOne = update; }
});
