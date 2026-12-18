// A panel that restarts overnight comes back in Day mode, so the dashboard sees a
// Night -> Day change that no one made. The tell is that the panel then has no
// network ("none") and connects about two minutes later.
export const RESTART_WINDOW_MS = 5 * 60 * 1000;

// Is this a "none -> connected" connectivity change?
export const isReconnect = (oldValue, newValue) =>
  oldValue === "none" && typeof newValue === "string" && newValue !== "none";

const within = (when, now) => {
  if (!when) return false;
  const age = now.getTime() - new Date(when).getTime();
  return Number.isFinite(age) && age >= 0 && age <= RESTART_WINDOW_MS;
};

// `doc` is the attendance record for the device. `restarted`: a Night -> Day change
// happened within the window. `openingAffected`: that change was today's opening
// itself, so the recorded opening time is really the restart time.
export const restartVerdict = (doc, now) => {
  const restarted = within(doc?.dayChangeAt, now);
  return { restarted, openingAffected: restarted && within(doc?.checkInAt, now) };
};
