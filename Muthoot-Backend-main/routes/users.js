import { asyncHandler, runBackground } from "../utils/errorHandling.js";
import { requireAccessAdmin } from "../middlewares/authorization.js";
import { invalidateAccessDuringWrite } from "../services/scopedEvents.service.js";
import { validateAccess, effectiveUserAccess } from "../utils/accessPolicy.js";
import express from "express";
import { permissionMiddleware } from "../middlewares/permissions.js";
import { roles, database } from "../services/mongodb.service.js";
import { PermissionField } from "../utils/constants.js";
import jwt from "jsonwebtoken";

const router = express.Router();
router.use(permissionMiddleware(roles), requireAccessAdmin);

router.get("/access-options", asyncHandler(async (req, res) => {
  try {
    const config = await database.staticDB.findOne({ type: "branchDropDown" });
    res.json({ statusCode: 200, mode: req.context.preparation ? "prepare" : "enforce", data: { hubs: config?.hubs ?? [], verticals: config?.verticals ?? [] } });
  } catch { res.status(503).json({ statusCode: 503, statusMessage: "Access options unavailable" }); }
}));

router.get("/", permissionMiddleware(roles, PermissionField.Flags.ViewUsers), asyncHandler(async (req, res) => {
    try {
      const [users, currentRoles] = await Promise.all([
        database.auth.find().toArray(), database.roles.find().toArray(),
      ]);
      for (let i = 0; i < users.length; i++) {
        delete users[i].password;
        const permissions = currentRoles.find((r) => r.value === users[i].role)?.permissions ?? 0;
        users[i].access = effectiveUserAccess(users[i].access, permissions);
        users[i].isSuperAdmin = Boolean(BigInt(permissions) & PermissionField.Flags.Administrator);
        users[i].mfa = users[i].mfa ? true : false;
      }
      return res
        .status(200)
        .json({ statusCode: 200, statusMessage: "success", data: users });
    } catch (error) {
      return res
        .status(500)
        .json({ statusCode: 500, statusMessage: "Something went wrong." });
    }
  })
);

router.patch("/", permissionMiddleware(roles, PermissionField.Flags.EditUser), invalidateAccessDuringWrite, asyncHandler(async (req, res) => {
    const { email, name, role } = req.body;
    let access;
    if (Object.hasOwn(req.body, "access")) {
      try {
        const config = await database.staticDB.findOne({ type: "branchDropDown" });
        access = validateAccess(req.body.access, { hubs: config?.hubs ?? [], verticals: config?.verticals ?? [] });
      } catch (error) { return res.status(400).json({ statusCode: 400, statusMessage: error.message }); }
    }
    if (email === req.user.user && !req.context.preparation &&
        ((role && role !== req.context.user.role) || (access && !access.allHubs))) {
      return res.status(409).json({ statusCode: 409, statusMessage: "Another central administrator must change your own access or role" });
    }
    if (!email || (!name && !role && access === undefined)) {
      return res.status(400).json({
        statusCode: 400,
        statusMessage: "Bad Request. Missing Information",
      });
    }
    if (role && !Object.values(roles).map(i => i.value).includes(role)) {
      return res.status(400).json({
        statusCode: 400,
        statusMessage: "Bad Request. Invalid Role",
      });
    }
    const user = await database.auth.findOne({ email });
    if (!user) {
      return res
        .status(404)
        .json({ statusCode: 404, statusMessage: "User not found" });
    }
    const updateFields = {};
    if (name) updateFields.name = name;
    if (role) updateFields.role = role;
    if (access !== undefined) updateFields.access = access;
    res.locals.accessChanged = true;
      await database.auth.updateOne({ email }, { $set: updateFields });
    await database.adminLogs.insertOne({ userId: req.user.userId, userEmail: req.user.user, type: "access", target: email, before: { role: user.role, access: user.access ?? null }, after: updateFields, timestamp: Date.now() });
    return res.status(200).json({
      statusCode: 200,
      statusMessage: "success",
      data: { email, name: name ?? user.name, role: role ?? user.role, access: effectiveUserAccess(access ?? user.access, (await database.roles.findOne({ value: role ?? user.role }))?.permissions ?? 0), mfa: Boolean(user.mfa) },
    });
  })
);

router.delete("/", permissionMiddleware(roles, PermissionField.Flags.EditUser), invalidateAccessDuringWrite, asyncHandler(async (req, res) => {
    const token = req.headers.authorization;
    try {
      const { user: ogEmail } = jwt.verify(token, process.env.JWT_SALT);
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({
          statusCode: 400,
          statusMessage: "Bad Request. Missing Information",
        });
      }
      if (ogEmail === email) {
        return res.status(400).json({
          statusCode: 400,
          statusMessage: "Bad Request. You cannot delete yourself.",
        });
      }
      const user = await database.auth.findOne({ email });
      if (!user) {
        return res
          .status(404)
          .json({ statusCode: 404, statusMessage: "User not found" });
      }
      res.locals.accessChanged = true;
      await database.auth.deleteOne({ email });
      
      void runBackground("Admin audit log write failed", () => database.adminLogs.insertOne({
        userId: req.user.userId,
        userEmail: req.user.user,
        type: "auth",
        message: `Deleted user with email ${email}`,
        timestamp: Date.now(),
      }));

      return res
        .status(200)
        .json({ statusCode: 200, statusMessage: "success", data: email });
    } catch (error) {
      console.log(error);
      return res
        .status(500)
        .json({ statusCode: 500, statusMessage: "Something went wrong." });
    }
  })
);

export default router;