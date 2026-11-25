import { normalizeDeviceId } from "./deviceId.js";

export const NO_ACCESS = { allHubs: false, hubs: [] };

export function validateAccess(value, catalog) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.allHubs !== "boolean" || !Array.isArray(value.hubs)) {
    throw new Error("Access must contain allHubs and a hubs array.");
  }
  if (value.allHubs && value.hubs.length) throw new Error("All hubs cannot be combined with hub grants.");
  const seen = new Set();
  const hubs = value.hubs.map((grant) => {
    if (!grant || typeof grant.hub !== "string" || !grant.hub.trim() ||
        typeof grant.allVerticals !== "boolean" || !Array.isArray(grant.verticals) ||
        grant.verticals.some((v) => typeof v !== "string" || !v.trim())) {
      throw new Error("Each hub needs a name, allVerticals and a verticals array.");
    }
    if (seen.has(grant.hub)) throw new Error("A hub can only be assigned once.");
    seen.add(grant.hub);
    if (catalog && !catalog.hubs.includes(grant.hub)) throw new Error("Unknown hub.");
    if (grant.allVerticals && grant.verticals.length) throw new Error("All verticals cannot be combined with selected verticals.");
    if (new Set(grant.verticals).size !== grant.verticals.length) throw new Error("Duplicate vertical.");
    if (catalog && grant.verticals.some((v) => !catalog.verticals.includes(v))) throw new Error("Unknown vertical.");
    return { hub: grant.hub, allVerticals: grant.allVerticals, verticals: [...grant.verticals] };
  });
  return { allHubs: value.allHubs, hubs };
}

export function effectiveAccess(value) {
  try { return validateAccess(value); } catch { return NO_ACCESS; }
}

export function effectiveUserAccess(value, permissions) {
  // Preserve the existing Super Admin contract; the stored role name is only a label.
  if (BigInt(permissions ?? 0) & 1n) return { allHubs: true, hubs: [] };
  return effectiveAccess(value);
}

export function allowsBranch(access, branch) {
  if (access.allHubs) return true;
  if (!branch || typeof branch.Hub !== "string" || typeof branch.Vertical !== "string" ||
      !branch.Hub.trim() || !branch.Vertical.trim()) return false;
  return access.hubs.some((grant) => grant.hub === branch.Hub &&
    (grant.allVerticals || grant.verticals.includes(branch.Vertical)));
}

export function deviceIdsWithAliases(devices) {
  return [...new Set(devices.flatMap((device) => {
    const id = normalizeDeviceId(device.Device_ID);
    return typeof id === "string" && id ? [device.Device_ID, id, id.toLowerCase(), id.replaceAll(":", ""), id.replaceAll(":", "").toLowerCase(), id.replaceAll(":", "-"), id.replaceAll(":", "-").toLowerCase()] : [];
  }))];
}

export async function resolveScope(database, access, preparation = false) {
  const normalized = effectiveAccess(access);
  if (preparation || normalized.allHubs) return { all: true, access: normalized, branchCodes: [], deviceIds: [] };
  const branches = await database.branches.find({}, { projection: { Code: 1, Hub: 1, Vertical: 1 } }).toArray();
  const branchCounts = new Map();
  for (const b of branches) branchCounts.set(String(b.Code), (branchCounts.get(String(b.Code)) ?? 0) + 1);
  const branchCodes = branches.filter((b) => b.Code != null && branchCounts.get(String(b.Code)) === 1 && allowsBranch(normalized, b)).map((b) => b.Code);
  const devices = await database.devices.find({}, { projection: { Device_ID: 1, Branch_Code: 1 } }).toArray();
  const deviceCounts = new Map();
  for (const d of devices) {
    const id = normalizeDeviceId(d.Device_ID);
    deviceCounts.set(id, (deviceCounts.get(id) ?? 0) + 1);
  }
  const permitted = devices.filter((d) => deviceCounts.get(normalizeDeviceId(d.Device_ID)) === 1 && branchCodes.includes(d.Branch_Code));
  return { all: false, access: normalized, branchCodes, deviceIds: deviceIdsWithAliases(permitted) };
}

export function scopeMatch(scope, field = "mac_id") {
  return scope.all ? {} : { [field]: { $in: ["branchCode", "Code", "Branch_Code"].includes(field) ? scope.branchCodes : scope.deviceIds } };
}

export function hasPermission(permissions, flag) {
  return Boolean(BigInt(permissions ?? 0) & (1n | flag));
}

export function canManageAccess(context) {
  return Boolean(context && (BigInt(context.permissions) & 1n));
}

export function eventRooms(event, branch) {
  const rooms = [JSON.stringify([event, "all"])];
  if (branch?.Hub && branch?.Vertical) {
    rooms.push(JSON.stringify([event, "hub", branch.Hub]), JSON.stringify([event, "pair", branch.Hub, branch.Vertical]));
  }
  return rooms;
}

export function subscriptionRooms(event, scope) {
  if (scope.all) return [JSON.stringify([event, "all"])];
  return scope.access.hubs.flatMap((g) => g.allVerticals
    ? [JSON.stringify([event, "hub", g.hub])]
    : g.verticals.map((v) => JSON.stringify([event, "pair", g.hub, v])));
}
