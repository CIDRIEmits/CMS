import assert from "node:assert/strict";
import test, { mock, beforeEach } from "node:test";

// Synthetic repositories only. Do not import production connectors.
process.env.DEVELOPMENT = "false";
process.env.MAX_BATTERY = "11.8";

const ID = "AA:BB:CC:DD:EE:01";
const HOUR = 60 * 60 * 1000;

let buffer;
let notifications;
let logs;
let chart;
let chartWrites;

const clone = (value) => (value === undefined ? value : structuredClone(value));
const database = {
  devices: { findOne: async () => ({ Device_ID: ID, Branch_Code: "1" }) },
  branches: { findOne: async () => ({ Code: "1", Branch_Name: "Test Branch", Region: "R", Hub: "H", Vertical: "V" }) },
  buffer: {
    findOne: async ({ mac_id }) => clone(buffer.get(mac_id)),
    updateOne: async ({ mac_id }, { $set }) => {
      buffer.set(mac_id, { ...(buffer.get(mac_id) || {}), ...clone($set) });
    },
    find: () => ({ toArray: async () => [...buffer.values()].map(clone) }),
  },
  notification: { insertOne: async (doc) => { notifications.push(doc); } },
  logs: {
    find: () => ({ sort() { return this; }, limit() { return this; }, toArray: async () => [] }),
    insertOne: async (doc) => { logs.push(doc); },
  },
  stats: {
    findOne: async () => clone(chart),
    updateOne: async (_filter, { $set }) => { chartWrites++; chart = clone($set); },
  },
  attendance: { findOne: async () => null, updateOne: async () => {} },
  tasks: { findOne: async () => null, insertOne: async () => {} },
  counters: { findOneAndUpdate: async () => ({ value: { seq: 1 } }) },
};

mock.method(console, "log", () => {});
mock.method(console, "error", () => {});
mock.module(new URL("../services/mongodb.service.js", import.meta.url).href, { namedExports: { database, roles: [] } });
mock.module(new URL("../services/scopedEvents.service.js", import.meta.url).href, {
  namedExports: { emitScoped: async () => {}, invalidateAccessDuringWrite: (_req, _res, next) => next() },
});
mock.module(new URL("../models/backend.js", import.meta.url).href, { namedExports: { io: {} } });
mock.module(new URL("../services/mqttDiagnostics.service.js", import.meta.url).href, { namedExports: { recordMqttIngress: async () => {} } });

const { mqttOnMessage } = await import("../models/mqtt.client.js");
const { offlineCronJob, lastHeardFrom } = await import("../utils/cron.js");

beforeEach(() => {
  buffer = new Map();
  notifications = [];
  logs = [];
  chart = null;
  chartWrites = 0;
});

// A panel whose clock chip lost power: it reports a compile date from months ago.
const STALE_CLOCK = "2026-10-29T10:00:00";
const message = (extra = {}) =>
  Buffer.from(JSON.stringify({ mac_id: ID, Date_time: STALE_CLOCK, CMS_status: "online", Net_Con: "wifi", Op_Mode: "N", ...extra }));
const titles = () => notifications.map((n) => n.title);
const seed = (doc) => buffer.set(ID, { mac_id: ID, CMS_status: "online", Date_time: STALE_CLOCK + ".000Z", ...doc });

test("every message stores when the server last heard from the device, and keeps the device's own clock value", async () => {
  seed({});
  const before = Date.now();
  await mqttOnMessage("sensor", message());
  const stored = buffer.get(ID);
  assert(stored.Last_Seen instanceof Date);
  assert(stored.Last_Seen.getTime() >= before && stored.Last_Seen.getTime() <= Date.now());
  assert.equal(new Date(stored.Date_time).getUTCFullYear(), 2026);
  assert(new Date(stored.Date_time) < new Date(Date.now() - 30 * 24 * HOUR), "device clock is stored as reported");
});

test("a stored Last_Seen does not itself create change notifications on the next message", async () => {
  seed({ Last_Seen: new Date(Date.now() - 2 * 60 * 1000) });
  await mqttOnMessage("sensor", message());
  await mqttOnMessage("sensor", message());
  assert.deepEqual(titles(), []);
});

test("a device with a months-old clock that keeps reporting is never marked offline", async () => {
  seed({});
  for (let tick = 0; tick < 5; tick++) {
    await mqttOnMessage("sensor", message());
    await offlineCronJob();
  }
  assert.deepEqual(titles(), []);
  assert.equal(buffer.get(ID).CMS_status, "online");
  assert.equal(chartWrites, 0);
});

test("a device that stops reporting goes offline once, then online once when it returns, even with a wrong clock", async () => {
  seed({ Last_Seen: new Date(Date.now() - 2 * HOUR) });
  await offlineCronJob();
  await offlineCronJob();
  assert.deepEqual(titles(), ["Device Offline"]);
  assert.equal(notifications[0].color, "red");
  assert.equal(buffer.get(ID).CMS_status, "offline");

  await mqttOnMessage("sensor", message());
  assert.deepEqual(titles(), ["Device Offline", "Device Online"]);

  // Back to normal: more cron runs and messages stay quiet.
  await offlineCronJob();
  await mqttOnMessage("sensor", message());
  await offlineCronJob();
  assert.deepEqual(titles(), ["Device Offline", "Device Online"]);
});

test("the offline threshold is one hour of silence", async () => {
  seed({ Last_Seen: new Date(Date.now() - (HOUR - 60 * 1000)) });
  await offlineCronJob();
  assert.deepEqual(titles(), []);
  seed({ Last_Seen: new Date(Date.now() - (HOUR + 60 * 1000)) });
  await offlineCronJob();
  assert.deepEqual(titles(), ["Device Offline"]);
});

test("records saved before Last_Seen existed still use the device's Date_time", async () => {
  seed({ Date_time: new Date(Date.now() - 3 * HOUR).toISOString() });
  await offlineCronJob();
  assert.deepEqual(titles(), ["Device Offline"]);

  notifications = [];
  seed({ Date_time: new Date(Date.now() - 5 * 60 * 1000).toISOString() });
  await offlineCronJob();
  assert.deepEqual(titles(), []);
});

test("an unreadable Last_Seen falls back to Date_time instead of failing", () => {
  const fallback = new Date("2026-12-01T00:00:00.000Z");
  assert.equal(lastHeardFrom({ Last_Seen: "not a date", Date_time: fallback.toISOString() }).getTime(), fallback.getTime());
  assert.equal(lastHeardFrom({ Date_time: fallback.toISOString() }).getTime(), fallback.getTime());
  const seen = new Date("2026-12-18T05:00:00.000Z");
  assert.equal(lastHeardFrom({ Last_Seen: seen, Date_time: fallback.toISOString() }).getTime(), seen.getTime());
});

test("the offline chart counts a device once per day and skips rewriting the document for repeats", async () => {
  const other = "AA:BB:CC:DD:EE:02";
  buffer.set(ID, { mac_id: ID, CMS_status: "online", Last_Seen: new Date(Date.now() - 2 * HOUR) });
  buffer.set(other, { mac_id: other, CMS_status: "online", Last_Seen: new Date(Date.now() - 2 * HOUR) });
  await offlineCronJob();
  assert.equal(chartWrites, 2);
  const today = chart.data.at(-1);
  assert.deepEqual([...today.devices].sort(), [ID, other].sort());

  // Both return and drop off again the same day: no duplicate entries, no extra writes.
  for (const id of [ID, other]) buffer.set(id, { mac_id: id, CMS_status: "online", Last_Seen: new Date(Date.now() - 2 * HOUR) });
  await offlineCronJob();
  assert.equal(chartWrites, 2);
  assert.deepEqual([...chart.data.at(-1).devices].sort(), [ID, other].sort());
  assert.equal(notifications.filter((n) => n.title === "Device Offline").length, 4, "real offline events are still notified");
});
