import assert from "node:assert/strict";
import test from "node:test";
import { allowsBranch, validateAccess, effectiveAccess, effectiveUserAccess, scopeMatch, eventRooms, subscriptionRooms } from "../utils/accessPolicy.js";

const access = { allHubs: false, hubs: [
  { hub: "KOCHI", allVerticals: false, verticals: ["MFIN", "Nidhi"] },
  { hub: "BANGALORE", allVerticals: false, verticals: ["MVAFL"] },
] };

test("Super Admin retains all access without assignments or despite a restricted stored grant", () => {
  for (const stored of [undefined, { allHubs: false, hubs: [] }, access]) {
    assert.deepEqual(effectiveUserAccess(stored, 1n), { allHubs: true, hubs: [] });
  }
  assert.deepEqual(effectiveUserAccess(undefined, 2n), { allHubs: false, hubs: [] });
});

test("hub and vertical grants remain paired rather than becoming a cross product", () => {
  for (const [Hub, Vertical, expected] of [
    ["KOCHI", "MFIN", true], ["KOCHI", "Nidhi", true], ["BANGALORE", "MVAFL", true],
    ["BANGALORE", "MFIN", false], ["KOCHI", "MVAFL", false], ["DELHI", "MFIN", false],
  ]) assert.equal(allowsBranch(access, { Hub, Vertical }), expected);
});

test("empty, missing and malformed assignments deny access", () => {
  for (const value of [undefined, null, {}, { allHubs: "true", hubs: [] }, { allHubs: false, hubs: [{}] }]) {
    assert.equal(allowsBranch(effectiveAccess(value), { Hub: "KOCHI", Vertical: "MFIN" }), false);
  }
  assert.equal(allowsBranch({ allHubs: false, hubs: [{ hub: "KOCHI", allVerticals: false, verticals: [] }] }, { Hub: "KOCHI", Vertical: "MFIN" }), false);
  assert.deepEqual(scopeMatch({ all: false, deviceIds: [], branchCodes: [] }), { mac_id: { $in: [] } });
});

test("explicit all grants handle future verticals and unmapped devices safely", () => {
  const fullHub = { allHubs: false, hubs: [{ hub: "KOCHI", allVerticals: true, verticals: [] }] };
  assert.equal(allowsBranch(fullHub, { Hub: "KOCHI", Vertical: "Future" }), true);
  assert.equal(allowsBranch(fullHub, { Hub: "BANGALORE", Vertical: "Future" }), false);
  assert.equal(allowsBranch(fullHub, {}), false);
  assert.equal(allowsBranch({ allHubs: true, hubs: [] }, {}), true);
});

test("invalid, duplicated and conflicting grants are rejected on save", () => {
  const catalog = { hubs: ["KOCHI"], verticals: ["MFIN"] };
  for (const value of [
    { allHubs: true, hubs: access.hubs }, access,
    { allHubs: false, hubs: [access.hubs[0], access.hubs[0]] },
    { allHubs: false, hubs: [{ hub: "KOCHI", allVerticals: true, verticals: ["MFIN"] }] },
  ]) assert.throws(() => validateAccess(value, catalog));
  assert.deepEqual(validateAccess({ allHubs: false, hubs: [] }, catalog), { allHubs: false, hubs: [] });
});

test("socket rooms match the same pairs, including labels that resemble wildcard markers", () => {
  for (const [Hub, Vertical] of [["KOCHI", "MFIN"], ["KOCHI", "MVAFL"], ["BANGALORE", "MVAFL"], ["BANGALORE", "MFIN"]]) {
    const targets = eventRooms("data", { Hub, Vertical });
    const subscriptions = subscriptionRooms("data", { all: false, access });
    assert.equal(targets.some((r) => subscriptions.includes(r)), allowsBranch(access, { Hub, Vertical }));
  }
  const exact = { all: false, access: { allHubs: false, hubs: [{ hub: "KOCHI", allVerticals: false, verticals: ["all"] }] } };
  assert.equal(eventRooms("data", { Hub: "KOCHI", Vertical: "MFIN" }).some((r) => subscriptionRooms("data", exact).includes(r)), false);
});
