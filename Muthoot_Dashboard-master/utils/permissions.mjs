export function hasPermission(value, permission) {
  const permissions = typeof value === "string" ? value.split(",").map((part) => part.trim()) : [];
  return permissions.includes("Administrator") || permissions.includes(permission);
}
