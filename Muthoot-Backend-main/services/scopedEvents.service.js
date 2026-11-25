import { io } from "../models/backend.js";
import { database } from "./mongodb.service.js";
import { normalizeDeviceId } from "../utils/deviceId.js";
import { eventRooms, deviceIdsWithAliases } from "../utils/accessPolicy.js";

let changing = 0;
let epoch = 0;
export const accessEpoch = () => epoch;

// Permission/registry writes invalidate every open dashboard before streaming resumes.
export function invalidateAccessDuringWrite(_req, res, next) {
  changing++;
  epoch++;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (res.locals.accessChanged) {
      io.emit("accessChanged");
      io.disconnectSockets(true);
    }
    changing--;
    epoch++;
  };
  res.once("finish", finish);
  res.once("close", finish);
  next();
}

export async function emitScoped(event, payload, ...args) {
  if (changing) return;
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
    if (changing || startedAt !== epoch) return;
    io.to(eventRooms(event, branch)).emit(event, payload, ...args);
  } catch (error) {
    // A failed ownership lookup must never fall back to a global broadcast.
    console.error("Scoped event withheld", event, error.message);
  }
}
