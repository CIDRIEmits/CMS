// Requests made by buttons on a panel. They must reach the server on every click, so
// callers pass $fetch: useFetch skips a request identical to an earlier successful one.

const FAILED = "The request could not be completed. Please try again.";

const MESSAGES = {
  401: "Your session has expired. Please sign in again.",
  403: "Your account does not have permission for this action.",
  404: "This panel is not registered or is outside your assigned access.",
};

export function failureMessage(error) {
  return MESSAGES[error?.statusCode ?? error?.response?.status] ?? FAILED;
}

export async function deviceRequest(fetcher, url, token) {
  try {
    const body = await fetcher(url, {
      headers: { authorization: token },
      cache: "no-store",
      retry: 0, // a silent retry could send a panel command twice
    });
    if (body?.statusCode !== 200) return { ok: false, message: body?.statusMessage || FAILED };
    return { ok: true, data: body.data };
  } catch (error) {
    return { ok: false, message: failureMessage(error) };
  }
}

// A command to a panel: tell the operator whether it was sent. "Sent" only means the
// server passed it on, not that the panel has applied it.
export async function deviceCommand({ fetcher, url, token, notify, sent }) {
  const result = await deviceRequest(fetcher, url, token);
  notify(result.ok
    ? { title: "Command sent", text: sent, color: "green" }
    : { title: "Command not sent", text: result.message, color: "red" });
  return result.ok;
}
