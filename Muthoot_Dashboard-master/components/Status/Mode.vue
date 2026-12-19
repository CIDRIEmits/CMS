<template>
    <div
        :class="`bg-black/20 text-sm p-2 w-32 h-12 rounded-lg flex gap-2 items-center relative ${allowed && !busy ? 'cursor-pointer hover:bg-black/30' : 'cursor-not-allowed opacity-50'}`"
        :title="allowed ? '' : 'You do not have permission to change the mode'"
        role="button"
        :aria-disabled="!allowed || busy"
        @click="changeMode"
    >
            <span :class="`font-semibold absolute ${!statusRef ? 'delay-500' : 'scale-0'} ml-6 transition-all ease-in-out duration-200`">Night</span>
            <div :class="`p-0.5 rounded-lg ${ statusRef ? 'bg-m-yellow/10' : 'bg-white/10 translate-x-20'} transition-all duration-1000 ease-in-out flex items-center`">
                <SVGSun :class="`text-m-yellow ${!statusRef ? 'w-0 h-0' : ''} transition-all duration-500 ease-in-out`" :size="'800'"/>
                <SVGMoon :class="`text-white ${statusRef ? 'w-0 h-0' : ''} transition-all duration-500 ease-in-out`" :size="'800'"/>
            </div>
            <span :class="`font-semibold ${statusRef ? 'delay-500' : 'scale-0'} transition-all ease-in-out duration-200 ml-2`">Day</span>
    </div>
</template>
<script setup>
    import { useNotificationsStore } from "@/store/notifications";
    import { deviceCommand } from "~/utils/deviceAction.mjs";
    import { hasPermission } from "~/utils/permissions.mjs";
    const config = useRuntimeConfig();
    const { status, macID } = defineProps(["status", "macID"]);
    const notifications = useNotificationsStore();
    const statusRef = ref(status);
    const busy = ref(false);
    const allowed = hasPermission(localStorage.getItem("permissions"), "ChangeMode");

    async function changeMode() {
        if (!allowed || busy.value) return;
        busy.value = true;
        const toDay = !statusRef.value;
        const sent = await deviceCommand({
            fetcher: $fetch,
            url: `${config.public.api}/api/changeMode/${macID}/${toDay ? 'D' : 'N'}`,
            token: localStorage.getItem("token"),
            notify: (message) => notifications.add(message),
            sent: `${toDay ? 'Day' : 'Night'} mode was sent to the panel. Check the Mode column to confirm it changed.`,
        });
        if (sent) statusRef.value = toDay;
        busy.value = false;
    }
</script>