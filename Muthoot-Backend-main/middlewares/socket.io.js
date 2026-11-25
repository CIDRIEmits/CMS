import { accessEpoch } from "../services/scopedEvents.service.js";
import jwt from "jsonwebtoken";
import { permissionMiddleware } from "./permissions.js";
import { subscriptionRooms, hasPermission } from "../utils/accessPolicy.js";
import { PermissionField } from "../utils/constants.js";

export function socketMiddleware(socket, next) {
  const startedAt = accessEpoch();
  const req = { headers: { authorization: socket.handshake.auth?.token } };
  const res = { status: () => res, json: () => next(new Error("Socket access denied")) };
  permissionMiddleware()(req, res, () => {
    try {
      if (startedAt !== accessEpoch()) return next(new Error("Access changed; reconnect"));
      const token = jwt.verify(req.headers.authorization, process.env.JWT_SALT);
      if (!token.exp) return next(new Error("Expiring token required"));
      if (hasPermission(req.context.permissions, PermissionField.Flags.ViewStatus)) {
        for (const event of ["data", "notification", "taskAdd", "taskClaim", "taskClose"]) {
          for (const room of subscriptionRooms(event, req.scope)) socket.join(room);
        }
      }
      const expiry = setTimeout(() => socket.disconnect(true), Math.max(0, token.exp * 1000 - Date.now()));
      socket.once("disconnect", () => clearTimeout(expiry));
      next();
    } catch { next(new Error("Socket access denied")); }
  });
}
