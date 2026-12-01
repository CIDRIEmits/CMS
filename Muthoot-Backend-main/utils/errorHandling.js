import { STATUS_CODES } from "node:http";

// Express 4 does not forward rejected handler promises to its error middleware.
export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve()
    .then(() => handler(req, res, next))
    .finally(() => req.finishAccessWrite?.())
    .catch(next);
}

export function runBackground(label, operation) {
  // Do not retry here: a failed operation may already have written some data.
  return Promise.resolve().then(operation).catch((error) => {
    console.error(label, error);
  });
}

export function apiErrorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  console.error("API request failed", req.method, req.path, error);
  const unavailable = ["MongoNetworkError", "MongoNetworkTimeoutError", "MongoServerSelectionError"].includes(error?.name);
  const suggested = error?.statusCode ?? error?.status;
  const validStatus = Number.isInteger(suggested) && suggested >= 400 && suggested < 600;
  const status = unavailable ? 503 : validStatus ? suggested : 500;
  return res.status(status).json({
    statusCode: status,
    statusMessage: status === 503 ? "Service temporarily unavailable" : STATUS_CODES[status],
  });
}
