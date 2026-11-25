import { database } from "../services/mongodb.service.js";
import { allowsBranch, canManageAccess } from "../utils/accessPolicy.js";
import { normalizeDeviceId } from "../utils/deviceId.js";

const deny = (res) => res.status(404).json({ statusCode: 404, statusMessage: "Resource not found or outside assigned access" });

export function branchAccess(req, res, next) {
  if (!req.scope.all && !req.scope.branchCodes.includes(req.params.Code)) return deny(res);
  next();
}

export const registryWriteAccess = (kind) => async (req, res, next) => {
  try {
    const record = req.body?.[kind];
    if (!record) return res.status(400).json({ statusCode: 400, statusMessage: "Missing registry record" });
    if (kind === "device") {
      const id = normalizeDeviceId(record.Device_ID);
      if (!req.scope.all && (!req.scope.deviceIds.includes(id) || !req.scope.branchCodes.includes(record.Branch_Code))) return deny(res);
    } else {
      if (!req.scope.all) {
        const old = await database.branches.findOne({ Code: record.Code });
        if ((old && !allowsBranch(req.scope.access, old)) || !allowsBranch(req.scope.access, record)) return deny(res);
      }
      const catalog = await database.staticDB.findOne({ type: "branchDropDown" });
      if (!catalog?.hubs?.includes(record.Hub) || !catalog?.verticals?.includes(record.Vertical)) {
        return res.status(400).json({ statusCode: 400, statusMessage: "Select an existing hub and vertical" });
      }
    }
    next();
  } catch (error) {
    res.status(503).json({ statusCode: 503, statusMessage: "Registry access verification unavailable" });
  }
};

export async function categoryWriteAccess(req, res, next) {
  try {
    const { type, dropType, updateVal } = req.body;
    if (!canManageAccess(req.context)) return res.status(403).json({ statusCode: 403, statusMessage: "Central administrator access required" });
    if (!["regions", "verticals", "hubs", "zones", "statusReasons", "providers"].includes(dropType) ||
        !["insert", "del"].includes(type) || typeof updateVal !== "string" || !updateVal.trim() || updateVal !== updateVal.trim()) {
      return res.status(400).json({ statusCode: 400, statusMessage: "Invalid category update" });
    }
    const config = await database.staticDB.findOne({ type: "branchDropDown" });
    if (type === "insert" && (config?.[dropType] ?? []).some((v) => v.toLowerCase() === updateVal.toLowerCase())) {
      return res.status(409).json({ statusCode: 409, statusMessage: "Category already exists" });
    }
    const fields = { hubs: ["Hub", "access.hubs.hub"], verticals: ["Vertical", "access.hubs.verticals"], regions: ["Region"], zones: ["Zone"] };
    if (type === "del" && fields[dropType]) {
      const [branchField, userField] = fields[dropType];
      if (await database.branches.findOne({ [branchField]: updateVal }) ||
          (userField && await database.auth.findOne({ [userField]: updateVal }))) {
        return res.status(409).json({ statusCode: 409, statusMessage: "Category is referenced by a branch or user; reassign it before deleting" });
      }
    }
    next();
  } catch {
    res.status(503).json({ statusCode: 503, statusMessage: "Category verification unavailable" });
  }
}
