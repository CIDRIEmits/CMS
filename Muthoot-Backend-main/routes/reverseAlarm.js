import { asyncHandler, runBackground } from "../utils/errorHandling.js";
import { requireDeviceAccess } from "../middlewares/authorization.js";
import express from "express";
import { permissionMiddleware } from "../middlewares/permissions.js";
import { roles, database } from "../services/mongodb.service.js";
import { mqttClient } from "../services/mqtt.service.js";
import { PermissionField } from "../utils/constants.js";

const router = express.Router();

router.use(permissionMiddleware(roles, PermissionField.Flags.ReverseAlarm));

router.get("/:macID", requireDeviceAccess, asyncHandler(async (req, res) => {
    try {
      if (!req.params.macID) {
        return res
          .status(400)
          .json({ statusCode: 400, statusMessage: "Bad Request" });
      }
      const device = await database.buffer.findOne({
        mac_id: req.params.macID,
      });
      if (!device) {
        return res
          .status(404)
          .json({ statusCode: 404, statusMessage: "Device not found" });
      }
      mqttClient.publish(
        req.params.macID,
        JSON.stringify({ key: "reverseAlarm", value: "true" })
      );
      void runBackground("Admin audit log write failed", () => database.adminLogs.insertOne({
        userId: req.user.userId,
        userEmail: req.user.user,
        type: "alarm",
        message: `Reversed alarm for ${device.mac_id} (${device.branch?.Code || "Unknown"})`, 
        timestamp: Date.now(),
      }));
      return res
        .status(200)
        .json({ statusCode: 200, statusMessage: "success" });
    } catch (error) {
      return res
        .status(500)
        .json({ statusCode: 500, statusMessage: "Something went wrong." });
    }
  })
);

export default router;