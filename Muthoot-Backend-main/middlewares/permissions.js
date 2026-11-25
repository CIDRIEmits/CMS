import jwt from "jsonwebtoken";
import { database } from "../services/mongodb.service.js";
import { createAuthorization } from "./authorization.js";

export const accessPreparation = () => process.env.ACCESS_CONTROL_MODE === "prepare";
const authorize = createAuthorization({
  database,
  verifyToken: (token) => jwt.verify(token, process.env.JWT_SALT),
  preparation: accessPreparation,
});

// Keep the route signature while resolving the current user and role from MongoDB.
export const permissionMiddleware = (_roles, permission) => authorize(permission);
