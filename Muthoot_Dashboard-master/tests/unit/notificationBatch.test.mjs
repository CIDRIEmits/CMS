import assert from "node:assert/strict";
import test from "node:test";
import {
  createStatusBatcher,
  isDeviceStatusTitle,
  keepToast,
  OFFLINE_TOAST_TIMEOUT_MS,
  TOAST_TIMEOUT_MS,
} from "../../utils/notificationBatch.mjs";

// Fake clock and timers so no test waits for real time.
function harness(options = {}) {
  let time = 0;
  let nextId = 1;
  const timers = new Map();
  const shown = [];
  const batcher = createStatusBatcher({
    add: (toast) => shown.push(toast),
    now: () => time,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, at: time + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    ...options,
  });
  const advance = (ms) => {
    const target = time + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      time = due[1].at;
      timers.delete(due[0]);
      due[1].fn();
    }
    time = target;
  };
  return { batcher, shown, advance, timers };
}
const event = (title, n = 1) => ({ title, text: `Name: Branch ${n}`, color: title.endsWith("Offline") ? "red" : "green", link: `/dashboard/status/${n}` });

test("only Device Online and Device Offline are treated as status toasts", () => {
  assert.equal(isDeviceStatusTitle("Device Online"), true);
  assert.equal(isDeviceStatusTitle("Device Offline"), true);
  for (const title of ["Zone 1 Triggered", "Battery Low", "Mode Changed to Day", "Device Offline!", ""]) {
    assert.equal(isDeviceStatusTitle(title), false);
  }
});

test("a few events are all shown at once and produce no summary", () => {
  const { batcher, shown, advance } = harness();
  for (let i = 1; i <= 3; i++) batcher.push(event("Device Offline", i));
  assert.equal(shown.length, 3);
  advance(60000);
  assert.equal(shown.length, 3);
});

test("a burst shows the first three, then one summary with the rest after it goes quiet", () => {
  const { batcher, shown, advance } = harness();
  for (let i = 1; i <= 40; i++) batcher.push(event("Device Offline", i));
  assert.equal(shown.length, 3, "only the first three appear during the burst");
  advance(2999);
  assert.equal(shown.length, 3);
  advance(2);
  assert.equal(shown.length, 4);
  assert.deepEqual(shown[3], {
    title: "37 More Devices Offline",
    text: "37 more devices changed status. Open Status to review.",
    color: "red",
    link: "/dashboard/status",
  });
});

test("every event is either shown or counted in the summary", () => {
  for (const total of [4, 5, 17, 100, 1000]) {
    const { batcher, shown, advance } = harness();
    for (let i = 1; i <= total; i++) batcher.push(event("Device Online", i));
    advance(5000);
    const individual = shown.filter((t) => t.title === "Device Online").length;
    const summary = shown.find((t) => t.title.endsWith("More Devices Online"));
    const counted = summary ? Number(summary.title.split(" ")[0]) : 0;
    assert.equal(individual + counted, total, `total ${total}`);
    assert.equal(summary.color, "green");
  }
});

test("online and offline bursts are counted separately", () => {
  const { batcher, shown, advance } = harness();
  for (let i = 1; i <= 10; i++) batcher.push(event("Device Offline", i));
  for (let i = 1; i <= 6; i++) batcher.push(event("Device Online", i));
  advance(5000);
  assert.equal(shown.filter((t) => t.title === "7 More Devices Offline").length, 1);
  assert.equal(shown.filter((t) => t.title === "3 More Devices Online").length, 1);
});

test("events that keep arriving extend the burst, and a long storm still reports every 15 seconds", () => {
  const { batcher, shown, advance } = harness();
  let sent = 0;
  for (let second = 0; second < 40; second++) {
    for (let i = 0; i < 5; i++) batcher.push(event("Device Offline", ++sent));
    advance(1000);
  }
  advance(5000);
  const individual = shown.filter((t) => t.title === "Device Offline").length;
  const summaries = shown.filter((t) => t.title.endsWith("More Devices Offline"));
  const counted = summaries.reduce((sum, t) => sum + Number(t.title.split(" ")[0]), 0);
  assert.equal(individual + counted, sent, "nothing lost");
  assert(summaries.length >= 2, "a long storm is summarised more than once");
  assert(shown.length < sent / 5, "far fewer toasts than events");
});

test("a quiet gap starts a fresh burst that shows its first events individually again", () => {
  const { batcher, shown, advance } = harness();
  for (let i = 1; i <= 8; i++) batcher.push(event("Device Offline", i));
  advance(10000);
  const before = shown.length;
  batcher.push(event("Device Offline", 99));
  assert.equal(shown.length, before + 1);
  assert.equal(shown.at(-1).title, "Device Offline");
});

test("dispose cancels timers and drops pending counts without errors", () => {
  const { batcher, shown, advance, timers } = harness();
  for (let i = 1; i <= 10; i++) batcher.push(event("Device Offline", i));
  batcher.dispose();
  assert.equal(timers.size, 0);
  advance(60000);
  assert.equal(shown.length, 3);
  batcher.dispose();
});

test("toasts expire: green after 5 s, Device Offline after 15 s, alarms never", () => {
  const at = (color, title, ageMs) => ({ color, title, time: new Date(10000000 - ageMs) });
  const now = 10000000;
  assert.equal(keepToast(at("green", "Device Online", TOAST_TIMEOUT_MS - 1), now), true);
  assert.equal(keepToast(at("green", "Device Online", TOAST_TIMEOUT_MS), now), false);
  assert.equal(keepToast(at(undefined, "Saved", TOAST_TIMEOUT_MS), now), false);
  assert.equal(keepToast(at("red", "Device Offline", OFFLINE_TOAST_TIMEOUT_MS - 1), now), true);
  assert.equal(keepToast(at("red", "Device Offline", OFFLINE_TOAST_TIMEOUT_MS), now), false);
  assert.equal(keepToast(at("red", "12 More Devices Offline", OFFLINE_TOAST_TIMEOUT_MS), now), false);
  assert.equal(keepToast(at("yellow", "Battery Low", 3600000), now), true);
  assert.equal(keepToast(at("red", "Zone 1 Triggered", 3600000), now), true);
});
