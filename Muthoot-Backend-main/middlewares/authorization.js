import { normalizeDeviceId } from "../utils/deviceId.js";
import { resolveScope, hasPermission, canManageAccess, effectiveUserAccess } from "../utils/accessPolicy.js";

export function createAuthorization({ database, verifyToken, preparation = () => false }) {
  return (permission) => async (req, res, next) => {
    try {
      if (!req.context) {
        let token;
        try { token = verifyToken(req.headers.authorization); }
        catch { return res.status(401).json({ statusCode: 401, statusMessage: "Invalid or missing token" }); }
        const user = await database.auth.findOne({ email: token.user });
        if (!user) return res.status(401).json({ statusCode: 401, statusMessage: "User no longer exists" });
        const role = await database.roles.findOne({ value: user.role });
        if (!role) return res.status(403).json({ statusCode: 403, statusMessage: "Unknown role" });
        const scope = await resolveScope(database, effectiveUserAccess(user.access, role.permissions), preparation());
        req.context = { user, permissions: BigInt(role.permissions), scope, preparation: preparation() };
        req.scope = scope;
        req.user = { user: user.email, userId: user._id, role: user.role };
      }
      if (permission && !hasPermission(req.context.permissions, permission)) {
        return res.status(403).json({ statusCode: 403, statusMessage: "Permission denied" });
      }
      next();
    } catch (error) {
      console.error("Authorization unavailable", error.message);
      res.status(503).json({ statusCode: 503, statusMessage: "Access verification unavailable" });
    }
  };
}

export function requireAccessAdmin(req, res, next) {
  if (!canManageAccess(req.context)) return res.status(403).json({ statusCode: 403, statusMessage: "Central administrator access required" });
  next();
}

export function requireDeviceAccess(req, res, next) {
  const id = normalizeDeviceId(req.params.macID ?? req.params.DeviceID);
  if (!req.scope.all && !req.scope.deviceIds.includes(id)) {
    return res.status(404).json({ statusCode: 404, statusMessage: "Device not found" });
  }
  next();
}
