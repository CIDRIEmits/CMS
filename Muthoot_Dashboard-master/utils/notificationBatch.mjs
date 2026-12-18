// Keeps bursts of device Online/Offline toasts readable.
//
// A burst (for example a whole group of devices changing state in the same
// second) shows the first few toasts as usual, then one summary toast such as
// "37 More Devices Offline" once the burst goes quiet. Every event is either
// shown or counted in the summary; none are dropped. Other notification types
// (alarms, battery, mode changes) are never batched.

export const DEVICE_STATUS_TITLES = ["Device Online", "Device Offline"];
export const TOAST_TIMEOUT_MS = 5000;
export const OFFLINE_TOAST_TIMEOUT_MS = 15000;

export function isDeviceStatusTitle(title) {
  return DEVICE_STATUS_TITLES.includes(title);
}

// Whether a toast should still be on screen. Green and uncoloured toasts expire
// after 5 s, Device Offline toasts after 15 s, all other coloured toasts (alarms,
// warnings) stay until dismissed.
export function keepToast(toast, nowMs) {
  const age = nowMs - toast.time.getTime();
  if (toast.color && toast.color !== "green") {
    return String(toast.title).endsWith("Offline") ? age < OFFLINE_TOAST_TIMEOUT_MS : true;
  }
  return age < TOAST_TIMEOUT_MS;
}

export function createStatusBatcher({
  add,
  maxIndividual = 3,
  quietMs = 3000,
  maxWaitMs = 15000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  now = Date.now,
}) {
  const groups = new Map();

  function flush(title) {
    const group = groups.get(title);
    if (!group) return;
    clearTimer(group.timer);
    groups.delete(title);
    if (group.pending > 0) {
      const word = title === "Device Online" ? "Online" : "Offline";
      add({
        title: `${group.pending} More Devices ${word}`,
        text: `${group.pending} more devices changed status. Open Status to review.`,
        color: group.color,
        link: "/dashboard/status",
      });
    }
  }

  function push(item) {
    let group = groups.get(item.title);
    if (!group) {
      group = { shown: 0, pending: 0, startedAt: now(), color: item.color, timer: null };
      groups.set(item.title, group);
    }
    if (group.shown < maxIndividual) {
      group.shown++;
      add(item);
    } else {
      group.pending++;
    }
    clearTimer(group.timer);
    if (now() - group.startedAt >= maxWaitMs) {
      flush(item.title);
      return;
    }
    group.timer = setTimer(() => flush(item.title), quietMs);
  }

  function dispose() {
    for (const group of groups.values()) clearTimer(group.timer);
    groups.clear();
  }

  return { push, dispose };
}
