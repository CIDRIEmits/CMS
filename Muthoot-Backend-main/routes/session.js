import express from "express";
import { permissionMiddleware } from "../middlewares/permissions.js";
import { accessEpoch, accessChanging } from "../services/scopedEvents.service.js";
import { sessionAccessVersion } from "../utils/sessionAccess.js";
import { PermissionField } from "../utils/constants.js";

const router = express.Router();
router.get("/", (req, res) => {
  res.set("Cache-Control", "no-store");
  const startedAt = accessEpoch();
  if (accessChanging()) return res.status(409).json({ statusCode: 409, statusMessage: "Access is being updated. Please retry." });
  return permissionMiddleware()(req, res, () => {
    if (accessChanging() || startedAt !== accessEpoch()) return res.status(409).json({ statusCode: 409, statusMessage: "Access is being updated. Please retry." });
    const { user, permissions, scope } = req.context;
    const effectivePermissions = permissions & PermissionField.Flags.Administrator ? PermissionField.All : permissions;
    res.json({ statusCode: 200, accessVersion: sessionAccessVersion(req.context), data: {
      userId: user._id, name: user.name, email: user.email, role: user.role, access: scope.access,
      permissions: Object.entries(PermissionField.Flags).filter(([, flag]) => effectivePermissions & flag).map(([name]) => name),
      mfaEnabled: Boolean(user.mfa), hasSetPassword: Boolean(user.hasSetPassword),
    } });
  });
});
export default router;
