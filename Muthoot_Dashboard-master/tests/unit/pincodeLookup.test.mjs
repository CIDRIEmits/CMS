import assert from "node:assert/strict";
import test from "node:test";
import { lookupPincode, parsePincodeResponse, PINCODE_LOOKUP_URL } from "../../utils/pincodeLookup.mjs";

const success = [{
  Message: "Number of pincode(s) found:1",
  Status: "Success",
  PostOffice: [{ Name: "Kadavanthara", District: "Ernakulam", State: "Kerala", Pincode: "682020" }],
}];

// Exact reply the service gave for 580022 on 2026-12-18.
const noRecords = [{ Message: "No records found", Status: "Error", PostOffice: null }];

test("a known pincode returns district and state from the first post office", () => {
  assert.deepEqual(parsePincodeResponse(success), {
    status: "found",
    district: "Ernakulam",
    state: "Kerala",
  });
});

test("a pincode missing from the service is notFound, not invalid", () => {
  assert.deepEqual(parsePincodeResponse(noRecords), { status: "notFound" });
});

test("other non-success replies are notFound", () => {
  assert.deepEqual(parsePincodeResponse([{ Status: "404", Message: "x", PostOffice: null }]), { status: "notFound" });
  assert.deepEqual(parsePincodeResponse([{ Status: "Success", PostOffice: [] }]), { status: "notFound" });
  assert.deepEqual(parsePincodeResponse([{ Status: "Success", PostOffice: [{ District: "Only" }] }]), { status: "notFound" });
});

test("missing or malformed bodies are failed and never throw", () => {
  for (const body of [undefined, null, "", "<html>", {}, [], [null], ["x"], 42]) {
    assert.deepEqual(parsePincodeResponse(body), { status: "failed" });
  }
});

test("lookupPincode asks the service for the pincode and parses the reply", async () => {
  const urls = [];
  const result = await lookupPincode(682020, async (url) => {
    urls.push(url);
    return success;
  });
  assert.deepEqual(urls, [`${PINCODE_LOOKUP_URL}682020`]);
  assert.equal(result.status, "found");
});

test("lookupPincode reports 580022 as notFound so the pincode can still be kept", async () => {
  const result = await lookupPincode(580022, async () => noRecords);
  assert.deepEqual(result, { status: "notFound" });
});

test("lookupPincode turns a network error or timeout into failed", async () => {
  const result = await lookupPincode(580022, async () => {
    throw new Error("Failed to fetch");
  });
  assert.deepEqual(result, { status: "failed" });
});
