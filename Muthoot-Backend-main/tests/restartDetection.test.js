import assert from "node:assert/strict";
import test, { mock, beforeEach } from "node:test";

// Synthetic repositories only. Do not import production connectors.
process.env.DEVELOPMENT = "false";
process.env.MAX_BATTERY = "11.8";

const ID = "AA:BB:CC:DD:EE:02";
const MIN = 60 * 1000;

let buffer;
let notifications;
let attendance;
let nextId;

const clone = (value) => (value === undefined ? value : structuredClone(value));
const time = (value) => (value instanceof Date ? value.getTime() : value);

// Just enough of the Mongo filter and update language for the attendance code.
const matches = (doc, filter) =>
  Object.entries(filter).every(([key, expected]) => {
    const actual = doc[key];
    if (expected && typeof expected === "object" && !(expected instanceof Date)) {
      if ("$gte" in expected) return actual instanceof Date && actual >= expected.$gte;
      if ("$ne" in expected) return time(actual) !== time(expected.$ne);
    }
    return time(actual) === time(expected);
  });

const database = {
  devices: { findOne: async () => ({ Device_ID: ID, Branch_Code: "1" }) },
  branches: { findOne: async () => ({ Code: "1", Branch_Name: "Test Branch", Region: "R", Hub: "H", Vertical: "V" }) },
  buffer: {
    findOne: async ({ mac_id }) => clone(buffer.get(mac_id)),
    updateOne: async ({ mac_id }, { $set }) => {
      buffer.set(mac_id, { ...(buffer.get(mac_id) || {}), ...clone($set) });
    },
  },
  notification: { insertOne: async (doc) => { notifications.push(doc); } },
  logs: {
    find: () => ({ sort() { return this; }, limit() { return this; }, toArray: async () => [] }),
    insertOne: async () => {},
  },
  attendance: {
    findOne: async (filter) => clone(attendance.find((doc) => matches(doc, filter)) ?? null),
    updateOne: async (filter, update, options = {}) => {
      let doc = attendance.find((candidate) => matches(candidate, filter));
      let upsertedCount = 0;
      if (!doc && options.upsert) {
        doc = { _id: nextId++ };
        for (const [key, value] of Object.entries(filter)) if (!(value && typeof value === "object" && !(value instanceof Date))) doc[key] = value;
        Object.assign(doc, clone(update.$setOnInsert));
        attendance.push(doc);
        upsertedCount = 1;
      }
      if (!doc) return { matchedCount: 0, modifiedCount: 0, upsertedCount };
      Object.assign(doc, clone(update.$set));
      for (const key of Object.keys(update.$unset || {})) delete doc[key];
      return { matchedCount: 1, modifiedCount: 1, upsertedCount };
    },
  },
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
const { isReconnect, restartVerdict, RESTART_WINDOW_MS } = await import("../utils/restartDetection.js");

beforeEach(() => {
  buffer = new Map();
  notifications = [];
  attendance = [];
  nextId = 1;
});

const send = (extra) =>
  mqttOnMessage("sensor", Buffer.from(JSON.stringify({ mac_id: ID, Date_time: "2026-12-18T05:48:00", CMS_status: "online", ...extra })));
const seed = (doc) => buffer.set(ID, { mac_id: ID, CMS_status: "online", Date_time: "2026-12-18T05:47:00.000Z", Op_Mode: "N", Net_Con: "ethernet", ...doc });
const restartAlerts = () => notifications.filter((n) => n.title === "Panel Restarted - Now in Day Mode");
const minutesAgo = (n) => new Date(Date.now() - n * MIN);

// The panel restarts overnight: it boots in Day mode with no network, then connects.
const restartOvernight = async () => {
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "none" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
};

test("a restart overnight flags the opening and alerts the team once", async () => {
  await restartOvernight();
  assert.equal(attendance.length, 1);
  assert.equal(attendance[0].possibleRestart, true);
  assert.equal(restartAlerts().length, 1);
  assert.match(restartAlerts()[0].message, /^Panel restarted and is now in Day mode/);
  assert.match(restartAlerts()[0].message, /Test Branch/);
  assert.equal(restartAlerts()[0].color, "yellow");
  assert.equal(restartAlerts()[0].link, `/dashboard/status/${ID}`);
});

test("nothing is flagged before the panel reconnects", async () => {
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "none" });
  assert.equal(attendance[0].possibleRestart, undefined);
  assert.equal(restartAlerts().length, 0);
});

test("a normal opening from the keypad is not flagged", async () => {
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  assert.equal(attendance.length, 1);
  assert.equal(attendance[0].possibleRestart, undefined);
  assert.equal(restartAlerts().length, 0);
});

test("a reconnect more than five minutes after the mode change is not a restart", async () => {
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "none" });
  attendance[0].dayChangeAt = minutesAgo(6);
  attendance[0].checkInAt = minutesAgo(6);
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  assert.equal(attendance[0].possibleRestart, undefined);
  assert.equal(restartAlerts().length, 0);
});

test("a connection that flaps right after a restart alerts only once", async () => {
  await restartOvernight();
  await send({ Op_Mode: "D", Net_Con: "none" });
  await send({ Op_Mode: "D", Net_Con: "wifi" });
  assert.equal(restartAlerts().length, 1);
});

test("a night to day change followed by a reconnect that is not from none is ignored", async () => {
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "wifi" });
  assert.equal(attendance[0].possibleRestart, undefined);
  assert.equal(restartAlerts().length, 0);
});

test("a day to night change followed by a reconnect is not a restart", async () => {
  seed({ Op_Mode: "D", Net_Con: "none" });
  await send({ Op_Mode: "N", Net_Con: "none" });
  await send({ Op_Mode: "N", Net_Con: "ethernet" });
  assert.equal(restartAlerts().length, 0);
  assert.equal(attendance[0].dayChangeAt, undefined);
});

test("a maintenance to day change followed by a reconnect is not a restart", async () => {
  seed({ Op_Mode: "M", Net_Con: "none" });
  await send({ Op_Mode: "D", Net_Con: "none" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  assert.equal(restartAlerts().length, 0);
  assert.equal(attendance[0].dayChangeAt, undefined);
});

test("a reconnect with no attendance record does nothing", async () => {
  seed({ Op_Mode: "D", Net_Con: "none" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  assert.equal(attendance.length, 0);
  assert.equal(restartAlerts().length, 0);
});

test("a restart after the day was already opened alerts but keeps that day's real opening", async () => {
  // Opened properly earlier today, closed for lunch, then the panel restarts back into Day.
  attendance.push({ _id: nextId++, day: "x", mac_id: ID, checkIn: "2026-12-18T09:00:00.000Z", checkInAt: minutesAgo(180) });
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "none" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  assert.equal(restartAlerts().length, 1);
  assert.equal(attendance[0].possibleRestart, undefined);
  assert.equal(attendance[0].checkIn, "2026-12-18T09:00:00.000Z");
});

test("closing a flagged day records the closing time but no duration", async () => {
  await restartOvernight();
  await send({ Op_Mode: "N", Net_Con: "ethernet" });
  assert.ok(attendance[0].checkOut);
  assert.equal(attendance[0].duration, null);
  assert.equal(attendance[0].possibleRestart, true);
});

test("closing a normal day still records the duration", async () => {
  seed({ Op_Mode: "N", Net_Con: "ethernet" });
  await send({ Op_Mode: "D", Net_Con: "ethernet" });
  await send({ Op_Mode: "N", Net_Con: "ethernet" });
  assert.ok(attendance[0].checkOut);
  assert.equal(typeof attendance[0].duration, "number");
});

test("the restart rule on its own", () => {
  assert.equal(isReconnect("none", "ethernet"), true);
  assert.equal(isReconnect("none", "wifi"), true);
  assert.equal(isReconnect("none", "cellular"), true);
  assert.equal(isReconnect("none", "none"), false);
  assert.equal(isReconnect("wifi", "ethernet"), false);
  assert.equal(isReconnect("none", undefined), false);
  assert.equal(isReconnect(undefined, "ethernet"), false);

  const now = new Date();
  const recent = new Date(now.getTime() - 2 * MIN);
  const old = new Date(now.getTime() - RESTART_WINDOW_MS - 1000);
  assert.deepEqual(restartVerdict({ dayChangeAt: recent, checkInAt: recent }, now), { restarted: true, openingAffected: true });
  assert.deepEqual(restartVerdict({ dayChangeAt: recent, checkInAt: old }, now), { restarted: true, openingAffected: false });
  assert.deepEqual(restartVerdict({ dayChangeAt: old, checkInAt: old }, now), { restarted: false, openingAffected: false });
  assert.deepEqual(restartVerdict({}, now), { restarted: false, openingAffected: false });
  assert.deepEqual(restartVerdict(null, now), { restarted: false, openingAffected: false });
  assert.equal(restartVerdict({ dayChangeAt: new Date(now.getTime() + MIN) }, now).restarted, false, "a time in the future is not a restart");
});
