import { io } from "../models/backend.js";
import { database } from "./mongodb.service.js";
import { normalizeDeviceId } from "../utils/deviceId.js";
import { eventRooms, deviceIdsWithAliases } from "../utils/accessPolicy.js";
import { verifySession } from "../middlewares/permissions.js";
import { sessionAccessVersion } from "../utils/sessionAccess.js";

let changing = 0;
let epoch = 0;
let refreshing = false;
let dirty = false;
export const accessEpoch = () => epoch;
export const accessChanging = () => changing > 0 || refreshing;

async function refreshChangedSessions() {
  if (refreshing || changing || !dirty) return;
  refreshing = true;
  try {
    while (!changing && dirty) {
      dirty = false;
      const startedAt = epoch;
      const sessions = new Map();
      for (const socket of io.of("/").sockets.values()) {
        const token = socket.handshake.auth?.token;
        if (!sessions.has(token)) sessions.set(token, verifySession(token));
      }
      const results = new Map(await Promise.all([...sessions].map(async ([token, result]) => [token, await result])));
      // Include concurrent writes before any old subscription can resume.
      if (changing || startedAt !== epoch) { dirty = true; continue; }
      for (const socket of io.of("/").sockets.values()) {
        const result = results.get(socket.handshake.auth?.token);
        if (!result) continue;
        if (result.statusCode === 401) {
          socket.emit("sessionInvalid");
          socket.disconnect(true);
        } else if (result.statusCode !== 200 || sessionAccessVersion(result.context) !== socket.data.accessVersion) {
          socket.emit("accessChanged");
          socket.disconnect(true);
        }
      }
    }
  } catch (error) {
    // Stop stale subscriptions if revalidation fails, preserving valid login tokens.
    console.error("Socket access refresh failed", error.message);
    io.emit("accessChanged");
    io.disconnectSockets(true);
  } finally {
    refreshing = false;
    if (!changing && dirty) void refreshChangedSessions();
  }
}

// Pause delivery during writes; revoke only subscriptions whose effective access changed.
export function invalidateAccessDuringWrite(req, res, next) {
  changing++;
  epoch++;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    dirty ||= Boolean(res.locals.accessChanged);
    changing--;
    epoch++;
    void refreshChangedSessions();
  };
  // A disconnected browser does not cancel an already pending database write.
  req.finishAccessWrite = finish;
  next();
}

export async function emitScoped(event, payload, ...args) {
  if (accessChanging()) return;
  const startedAt = epoch;
  try {
    const id = normalizeDeviceId(payload.mac_id || payload.link?.match(/^\/dashboard\/status\/([^/?#]+)$/)?.[1]);
    let branchCode;
    if (id) {
      const devices = await database.devices.find({ Device_ID: { $in: deviceIdsWithAliases([{ Device_ID: id }]) } }).toArray();
      if (devices.length === 1) branchCode = devices[0].Branch_Code;
    } else {
      branchCode = payload.branchCode;
    }
    const branches = branchCode ? await database.branches.find({ Code: branchCode }).toArray() : [];
    const branch = branches.length === 1 ? branches[0] : null;
    if (accessChanging() || startedAt !== epoch) return;
    io.to(eventRooms(event, branch)).emit(event, payload, ...args);
  } catch (error) {
    // A failed ownership lookup must never fall back to a global broadcast.
    console.error("Scoped event withheld", event, error.message);
  }
}
