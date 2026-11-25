let reloadScheduled = false;
import { io } from 'socket.io-client'


export default defineNuxtPlugin(() => {
    const config = useRuntimeConfig();
    const createIO = (token: string) => {
        const socket = io(config.public.socketUrl, {
            autoConnect: false,
            closeOnBeforeunload: true,
            auth: {
                token
            }
        });
        socket.on("accessChanged", () => {
            if (reloadScheduled) return;
            reloadScheduled = true;
            // Remove previously received device data and refresh stored permissions through login.
            localStorage.removeItem("token");
            localStorage.removeItem("user");
            localStorage.removeItem("permissions");
            window.location.replace("/");
        });
        socket.on("disconnect", (reason) => {
            if (reason === "io server disconnect" && !reloadScheduled) socket.connect();
        });
        onBeforeUnmount(() => socket.disconnect());
        return socket;
    }

    return {
        provide: {
            io: createIO
        }
    }
})