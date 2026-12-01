import { io } from "socket.io-client";

export default defineNuxtPlugin(async () => {
  const config = useRuntimeConfig();
  const refreshing = useState("sessionRefreshing", () => false);
  let reloadScheduled = false;
  let accessVersion = null;
  const sockets = new Set();

  function refreshPage(invalid = false) {
    if (reloadScheduled || !localStorage.getItem("token")) return;
    reloadScheduled = true;
    refreshing.value = true;
    for (const socket of sockets) socket.disconnect();
    localStorage.removeItem("user");
    localStorage.removeItem("permissions");
    if (invalid) {
      localStorage.removeItem("token");
      window.location.replace("/");
    } else {
      window.location.reload();
    }
  }

  const token = localStorage.getItem("token");
  function loginChanged() {
    if (localStorage.getItem("token") === token) return false;
    // Another tab may have logged out or switched accounts while the request was pending.
    refreshing.value = true;
    reloadScheduled = true;
    window.location.reload();
    return true;
  }
  if (token) {
    try {
      const session = await $fetch(`${config.public.api}/api/session`, {
        headers: { authorization: token },
        cache: "no-store",
        retry: 3, retryDelay: 300, retryStatusCodes: [409, 503],
      });
      if (!loginChanged()) {
        if (session?.statusCode !== 200 || !session.accessVersion || !Array.isArray(session.data?.permissions)) throw new Error("Invalid session response");
        accessVersion = session.accessVersion;
        localStorage.setItem("user", JSON.stringify({ ...session.data, token }));
        localStorage.setItem("permissions", session.data.permissions + ",");
      }
    } catch (error) {
      if (!loginChanged()) {
        if ((error.statusCode ?? error.response?.status) === 401) refreshPage(true);
        else {
          localStorage.removeItem("user");
          localStorage.removeItem("permissions");
          const denied = (error.statusCode ?? error.response?.status) === 403;
          throw createError({ statusCode: denied ? 403 : 503, statusMessage: denied ? "Your account's access is unavailable. Contact an administrator." : "Unable to refresh your access. Please reload to retry.", fatal: true });
        }
      }
    }
  }

  const createIO = (token) => {
    const socket = io(config.public.socketUrl, {
      autoConnect: false, closeOnBeforeunload: true, auth: { token },
    });
    sockets.add(socket);
    let retryTimer;
    let disposed = false;
    const active = () => !disposed && localStorage.getItem("token") === token;
    socket.on("accessChanged", () => { if (active()) refreshPage(); });
    socket.on("sessionInvalid", () => { if (active()) refreshPage(true); });
    socket.on("accessVersion", (version) => {
      if (!active()) return;
      if (accessVersion && version !== accessVersion) refreshPage();
      else accessVersion = version;
    });
    socket.on("disconnect", (reason) => {
      if (reason === "io server disconnect" && !reloadScheduled && active()) socket.connect();
    });
    socket.on("connect_error", (error) => {
      if (!active()) return;
      if (error.data?.statusCode === 401) refreshPage(true);
      else if ([409, 503].includes(error.data?.statusCode) && !reloadScheduled && !disposed) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => { if (active() && !reloadScheduled) socket.connect(); }, 1000);
      } else if (error.data?.statusCode === 403) refreshPage();
    });
    onBeforeUnmount(() => {
      disposed = true;
      clearTimeout(retryTimer);
      sockets.delete(socket);
      socket.disconnect();
    });
    return socket;
  };
  return { provide: { io: createIO } };
});
