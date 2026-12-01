import { createHash } from "node:crypto";

export function sessionAccessVersion({ user, permissions, scope }) {
  const grants = scope.access.hubs.map((grant) =>
    JSON.stringify([grant.hub, grant.allVerticals, [...grant.verticals].sort()])
  ).sort();
  return createHash("sha256").update(JSON.stringify({
    role: user.role, permissions: String(permissions), all: scope.all,
    allHubs: scope.access.allHubs, grants,
    branches: [...scope.branchCodes].sort(), devices: [...scope.deviceIds].sort(),
  })).digest("hex");
}
