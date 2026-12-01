import assert from "node:assert/strict";
import test from "node:test";
import { loadPage } from "../helpers/vuePage.mjs";
import { hasPermission } from "../../utils/permissions.mjs";

const index = "pages/dashboard/admin/index.vue";
const users = "pages/dashboard/admin/users.vue";
const dropdowns = "pages/dashboard/admin/dropdowns.vue";
const catalog = { regions: ["Trichur"], verticals: ["MFIN"], hubs: ["Kerala"], zones: [], statusReasons: [], providers: [] };
const result = (data) => ({ statusCode: 200, data });
const failure = (statusCode) => Object.assign(new Error("Request failed"), { statusCode, data: { statusMessage: "Catalog unavailable" } });

test("permission checks accept Super Admin and exact flags, including absent permissions", () => {
  assert.equal(hasPermission("Administrator,", "ViewRoles"), true);
  assert.equal(hasPermission("ViewRoles,", "ViewRoles"), true);
  assert.equal(hasPermission("ViewRolesExtra,", "ViewRoles"), false);
  assert.equal(hasPermission(null, "ViewRoles"), false);
});

test("Admin landing shows the roles entry for roles-only viewers and all entries for Super Admin", async () => {
  for (const [permissions, management, catalog] of [["ViewRoles,", true, false], ["Administrator,", true, true], [null, false, false]]) {
    const page = await loadPage(index, { permissions });
    assert.equal(page.api.canViewManagement, management);
    assert.equal(page.api.canViewDropdowns, catalog);
  }
});

test("roles-only viewers load Roles without requesting the central user list", async () => {
  const page = await loadPage(users, { permissions: "ViewRoles,", request: (url) => {
    assert.ok(url.endsWith("/roles"));
    return result({ roles: [{ value: "user" }], permissions: [] });
  } });
  await page.api.loadData();
  assert.equal(page.calls.length, 1);
  assert.equal(page.api.roles.value.length, 1);
  assert.equal(page.api.canViewUsers, false);
  assert.equal(page.api.canEditRoles, false);
  assert.equal(page.api.loadError.value, "");
});

test("Super Admin retains both user management and role editing", async () => {
  const page = await loadPage(users, { request: (url) => url.endsWith("/roles") ? result({ roles: [], permissions: [] }) : result([]) });
  await page.api.loadData();
  assert.equal(page.calls.length, 2);
  assert.equal(page.api.canViewUsers, true);
  assert.equal(page.api.canEditUsers, true);
  assert.equal(page.api.canEditRoles, true);
  assert.equal(page.api.loadError.value, "");
});

test("Admin dropdown loading succeeds, stops on failure, and supports retry", async () => {
  let fail = true;
  const page = await loadPage(dropdowns, { request: () => { if (fail) throw failure(503); return result(catalog); } });
  await page.api.loadData();
  assert.equal(page.api.loading.value, false);
  assert.ok(page.api.loadError.value);
  fail = false;
  await page.api.loadData();
  assert.equal(page.api.loadError.value, "");
  assert.deepEqual(Array.from(page.api.hubs.value), ["Kerala"]);
});

test("read-only catalog viewers cannot submit dropdown edits", async () => {
  const page = await loadPage(dropdowns, { permissions: "ViewUsers,", request: () => result(catalog) });
  await page.api.loadData();
  await page.api.updateConfig("Test", "insert", "hubs");
  assert.equal(page.api.canEditDropdowns, false);
  assert.equal(page.calls.length, 1);
  assert.ok(page.api.actionError.value);
});

test("dropdown write failures keep data and the dialog available; retry can succeed", async () => {
  let fail = true;
  const page = await loadPage(dropdowns, { request: (url) => {
    if (url.endsWith("getDropDowns")) return result(catalog);
    if (fail) throw failure(409);
    return result({ value: { ...catalog, hubs: ["Kerala", "Test"] } });
  } });
  await page.api.loadData();
  page.api.dropDownAdd.value = true;
  await page.api.updateConfig("Test", "insert", "hubs");
  assert.equal(page.api.dropDownAdd.value, true);
  assert.equal(page.api.updating.value, false);
  assert.equal(page.api.hubs.value.length, 1);
  assert.ok(page.api.actionError.value);
  fail = false;
  await page.api.updateConfig("Test", "insert", "hubs");
  assert.equal(page.api.hubs.value.length, 2);
  assert.equal(page.api.dropDownAdd.value, false);
});

test("expired Admin requests redirect without undefined popup or auth references", async () => {
  for (const file of [users, dropdowns]) {
    const page = await loadPage(file, { request: () => { throw failure(401); } });
    await page.api.loadData();
    for (const timer of page.timers) timer();
    assert.equal(page.api.loading.value, false);
    assert.deepEqual(page.redirects, ["/"]);
  }
});
