import { accessEpoch, accessChanging } from "../services/scopedEvents.service.js";
import jwt from "jsonwebtoken";
import { verifySession } from "./permissions.js";
import { subscriptionRooms, hasPermission } from "../utils/accessPolicy.js";
import { sessionAccessVersion } from "../utils/sessionAccess.js";
import { PermissionField } from "../utils/constants.js";

export async function socketMiddleware(socket, next) {
  const denied = (statusCode) => next(Object.assign(new Error("Socket access unavailable"), { data: { statusCode } }));
  try {
    const startedAt = accessEpoch();
    if (accessChanging()) return denied(409);
    const tokenValue = socket.handshake.auth?.token;
    const result = await verifySession(tokenValue);
    if (result.statusCode !== 200) return denied(result.statusCode);
    if (accessChanging() || startedAt !== accessEpoch()) return denied(409);
    let token;
    try { token = jwt.verify(tokenValue, process.env.JWT_SALT); }
    catch { return denied(401); }
    if (!token.exp) return denied(401);
    const { permissions, scope } = result.context;
    socket.data.accessVersion = sessionAccessVersion(result.context);
    if (hasPermission(permissions, PermissionField.Flags.ViewStatus)) {
      for (const event of ["data", "notification", "taskAdd", "taskClaim", "taskClose"]) {
        for (const room of subscriptionRooms(event, scope)) socket.join(room);
      }
    }
    const expiry = setTimeout(() => {
      socket.emit("sessionInvalid");
      socket.disconnect(true);
    }, Math.max(0, token.exp * 1000 - Date.now()));
    socket.once("disconnect", () => clearTimeout(expiry));
    next();
  } catch (error) {
    console.error("Socket authorization unavailable", error.message);
    denied(503);
  }
}
