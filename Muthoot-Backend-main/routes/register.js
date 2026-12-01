import { asyncHandler, runBackground } from "../utils/errorHandling.js";
import { requireAccessAdmin } from "../middlewares/authorization.js";
import { invalidateAccessDuringWrite } from "../services/scopedEvents.service.js";
import { validateAccess, NO_ACCESS, effectiveUserAccess } from "../utils/accessPolicy.js";
import express from "express";
import { permissionMiddleware } from "../middlewares/permissions.js";
import { roles, database } from "../services/mongodb.service.js";
import { PermissionField } from "../utils/constants.js";
import { create } from "../models/authentication.js";

const router = express.Router();
router.use(permissionMiddleware(roles), requireAccessAdmin);

router.post("/", permissionMiddleware(roles, PermissionField.Flags.EditUser), invalidateAccessDuringWrite, asyncHandler(async (req, res) => {
    const { email, password, name, role } = req.body;
    if (!email || !password || !name || !role) {
      return res.status(400).json({
        statusCode: 400,
        statusMessage: "Bad Request. Missing Information",
      });
    }
    if (!Object.values(roles).map(i => i.value).includes(role)) {
      return res.status(400).json({
        statusCode: 400,
        statusMessage: "Bad Request. Invalid Role",
      });
    }
    let access;
    try {
      const config = await database.staticDB.findOne({ type: "branchDropDown" });
      access = validateAccess(req.body.access ?? NO_ACCESS, { hubs: config?.hubs ?? [], verticals: config?.verticals ?? [] });
    } catch (error) { return res.status(400).json({ statusCode: 400, statusMessage: error.message }); }
    res.locals.accessChanged = true;
      const user = await create(email, password, name, role, access);
    if (user.statusCode === 200) {

      void runBackground("Admin audit log write failed", () => database.adminLogs.insertOne({
        userId: req.user.userId,
        userEmail: req.user.user,
        type: "auth",
        message:  `Created user with email ${email} and role ${role}`,
        timestamp: Date.now(),
      }));

      return res.status(200).json({
        statusCode: 200,
        statusMessage: "success",
        data: {
          email,
          name,
          role,
          access: effectiveUserAccess(access, (await database.roles.findOne({ value: role }))?.permissions ?? 0),
          mfa: false,
          hasSetPassword: false,
        },
      });
    } else {
      return res.status(user.statusCode).json({ ...user });
    }
  })
);

export default router;