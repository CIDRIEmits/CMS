import assert from "node:assert/strict";
import test from "node:test";
import { loadPage } from "../helpers/vuePage.mjs";

const history = "pages/dashboard/reports/history.vue";
const attendance = "pages/dashboard/reports/attendance.vue";
const rows = (length, offset = 0) => Array.from({ length }, (_, index) => ({ _id: offset + index }));
const result = (data) => ({ statusCode: 200, data });
const failure = (statusCode) => Object.assign(new Error("Request failed"), { statusCode, data: { statusMessage: "Permission denied" } });

for (const [file, size] of [[history, 25], [attendance, 10]]) {
  test(`${file}: appends full and final partial pages with the same filters`, async () => {
    const page = await loadPage(file, { query: { MacID: "00:4B:12:EF:1E:3C" }, request: (url) => {
      const number = Number(new URL(url).searchParams.get("page[number]"));
      return result(rows(number < 3 ? size : 3, (number - 1) * size));
    } });
    await page.api.loadData();
    await page.api.loadMore();
    assert.equal(page.api.dataRef.value.length, size * 2);
    assert.equal(page.api.endOfLog.value, false);
    await page.api.loadMore();
    assert.equal(page.api.dataRef.value.length, size * 2 + 3);
    assert.equal(page.api.endOfLog.value, true);
    if (file === history) assert.equal(new URL(page.calls[1].url).searchParams.get("filter[macID][]"), "00:4B:12:EF:1E:3C");
  });

  test(`${file}: changing and clearing search resets pagination and retains the date filter`, async () => {
    const page = await loadPage(file, { request: () => result(rows(size)) });
    await page.api.loadData();
    await page.api.loadMore();
    await page.api.timeStamp("2026-12-01T00:00:00.000Z", "Past Day");
    page.api.searchSelect.value = "Branch Code";
    await page.api.search("337");
    let query = new URL(page.calls.at(-1).url).searchParams;
    assert.equal(query.get("page[number]"), "1");
    assert.equal(query.get("filter[BranchCode][]"), "337");
    await page.api.search("");
    query = new URL(page.calls.at(-1).url).searchParams;
    assert.equal(query.has("filter[BranchCode][]"), false);
    assert.equal(query.get("filter[timestamp][]"), "2026-12-01T00:00:00.000Z");
  });

  test(`${file}: failed pagination can retry the same page without duplicates`, async () => {
    let fail = true;
    const page = await loadPage(file, { request: (url) => {
      if (new URL(url).searchParams.get("page[number]") === "2" && fail) throw failure(503);
      return result(rows(size));
    } });
    await page.api.loadData();
    await page.api.loadMore();
    assert.equal(page.api.dataRef.value.length, size);
    assert.equal(page.api.loadMoreDrop.value, false);
    fail = false;
    await page.api.loadMore();
    assert.equal(new URL(page.calls.at(-1).url).searchParams.get("page[number]"), "2");
    assert.equal(page.api.dataRef.value.length, size * 2);
  });

  test(`${file}: empty, forbidden and malformed responses terminate loading`, async () => {
    for (const request of [() => result([]), () => { throw failure(403); }, () => null]) {
      const page = await loadPage(file, { request });
      await page.api.loadData();
      assert.equal(page.api.loading.value, false);
      assert.equal(page.api.dataRef.value.length, 0);
      if (page.api.endOfLog.value !== true) assert.ok(page.api.loadError.value);
    }
  });

  test(`${file}: expired login redirects without a second exception`, async () => {
    const page = await loadPage(file, { request: () => { throw failure(401); } });
    await page.api.loadData();
    for (const timer of page.timers) timer();
    assert.deepEqual(page.redirects, ["/"]);
    assert.equal(page.api.loading.value, false);
  });
}

test("attendance's date filter requests attendance rather than history", async () => {
  const page = await loadPage(attendance, { request: () => result([]) });
  await page.api.timeStamp("2026-12-01T00:00:00.000Z", "Past Day");
  assert.equal(new URL(page.calls.at(-1).url).pathname, "/api/reports/attendance");
});

test("history ignores stale responses after a new search", async () => {
  let resolveOld;
  const page = await loadPage(history, { request: (url) => {
    if (!new URL(url).searchParams.has("filter[BranchName][]")) return new Promise((resolve) => { resolveOld = resolve; });
    return result([{ _id: "new" }]);
  } });
  const oldRequest = page.api.loadData();
  await page.api.search("Cherthala");
  resolveOld(result([{ _id: "old" }]));
  await oldRequest;
  assert.equal(page.api.dataRef.value[0]._id, "new");
});

test("attendance counter failure preserves rows and displays a retryable error", async () => {
  const page = await loadPage(attendance, { request: (url) => {
    if (url.endsWith("/counters")) throw failure(503);
    return result(rows(2));
  } });
  await page.api.loadData();
  await page.api.loadCounters();
  assert.equal(page.api.dataRef.value.length, 2);
  assert.ok(page.api.counterError.value);
  assert.equal(page.api.loading.value, false);
});

test("history keeps MAC, custom dates and type on subsequent pages and exports", async () => {
  const page = await loadPage(history, { query: { MacID: "00:4B:12:EF:1E:3C" }, request: () => result(rows(25)) });
  await page.api.timeStamp({ start: "2026-11-01T00:00:00.000Z", end: "2026-12-01T00:00:00.000Z" }, "Custom");
  await page.api.logType("Mode Change");
  await page.api.loadMore();
  const query = new URL(page.calls.at(-1).url).searchParams;
  assert.equal(query.get("page[number]"), "2");
  assert.equal(query.get("filter[macID][]"), "00:4B:12:EF:1E:3C");
  assert.equal(query.getAll("filter[timestamp][]").length, 2);
  assert.equal(query.get("filter[type][]"), "Mode Change");
  const exportQuery = new URLSearchParams(page.api.reportQuery());
  assert.equal(exportQuery.get("page[number]"), "1");
  assert.equal(exportQuery.get("filter[macID][]"), query.get("filter[macID][]"));
});

test("duplicate Load More clicks do not start duplicate requests", async () => {
  let resolvePage;
  const page = await loadPage(history, { request: (url) => new URL(url).searchParams.get("page[number]") === "2"
    ? new Promise((resolve) => { resolvePage = resolve; }) : result(rows(25)) });
  await page.api.loadData();
  const next = page.api.loadMore();
  await page.api.loadMore();
  assert.equal(page.calls.length, 2);
  resolvePage(result(rows(25, 25)));
  await next;
  assert.equal(page.api.dataRef.value.length, 50);
});

test("changing search mode without submitting preserves the applied paging and export filters", async () => {
  const page = await loadPage(history, { request: () => result(rows(25)) });
  await page.api.search("Cherthala");
  page.api.searchSelect.value = "Mac Id";
  await page.api.loadMore();
  const query = new URL(page.calls.at(-1).url).searchParams;
  assert.equal(query.get("filter[BranchName][]"), "Cherthala");
  assert.equal(query.has("filter[macID][]"), false);
  assert.equal(new URLSearchParams(page.api.reportQuery()).get("filter[BranchName][]"), "Cherthala");
  await page.api.search("00:4B:12:EF:1E:3C");
  assert.equal(new URL(page.calls.at(-1).url).searchParams.get("filter[macID][]"), "00:4B:12:EF:1E:3C");
});

test("download failures release their busy states and show errors", async () => {
  const request = () => { throw failure(503); };
  const historyPage = await loadPage(history, { request });
  await historyPage.api.exportData();
  assert.equal(historyPage.api.exportText.value, "Export");
  assert.ok(historyPage.api.loadError.value);
  const attendancePage = await loadPage(attendance, { request });
  await attendancePage.api.downloadCSV();
  assert.equal(attendancePage.api.downloading.value, false);
  assert.ok(attendancePage.api.loadError.value);
});
