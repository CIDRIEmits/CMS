import assert from "node:assert/strict";
import test from "node:test";
import { formatReportMessage } from "../../utils/reportMessage.mjs";

test("returns no parts for missing or empty messages", () => {
  assert.deepEqual(formatReportMessage(undefined), []);
  assert.deepEqual(formatReportMessage(""), []);
});

test("preserves plain words and the existing first-word colon", () => {
  assert.deepEqual(formatReportMessage("Device offline"), [
    { text: "Device:", className: "" },
    { text: "offline", className: "" },
  ]);
});

test("applies only the supported fixed emphasis classes", () => {
  assert.deepEqual(formatReportMessage("bG:Alarm bY:Warning bR:Critical"), [
    { text: "Alarm:", className: "font-bold text-m-green" },
    { text: "Warning", className: "font-bold text-m-yellow" },
    { text: "Critical", className: "font-bold text-m-red" },
  ]);
});

test("keeps HTML-looking content as text and preserves extra colons", () => {
  const parts = formatReportMessage("Device <img src=x onerror=alert(1)> a:b:c");

  assert.deepEqual(parts.map(({ text }) => text), [
    "Device:",
    "<img",
    "src=x",
    "onerror=alert(1)>",
    "b:c",
  ]);
  assert.ok(parts.every(({ className }) => !className.includes("<")));
});
