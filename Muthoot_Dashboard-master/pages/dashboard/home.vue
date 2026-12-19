<template>
  <div class="home-dashboard w-full max-w-screen-2xl mx-auto">
    <div v-if="loading" class="home-loading animate-pulse" aria-label="Loading dashboard">
      <div class="bg-new-blue/10 rounded-lg"></div>
      <div class="bg-new-blue/10 rounded-lg"></div>
      <div class="bg-new-blue/10 rounded-lg"></div>
      <div class="bg-new-blue/10 rounded-lg"></div>
    </div>
    <div v-else class="home-content">
      <div class="home-summary">
        <section class="home-card">
          <div class="flex items-center justify-between">
            <h2 class="font-montserrat font-semibold text-white/90">Alarm Status</h2>
            <button type="button" class="flex items-center gap-1 text-sm text-white/80 hover:text-new-blue" @click="filterRef?.toggleView()">
              <SVGFilter :size="'20'" /> Filter
            </button>
          </div>
          <div class="flex w-full items-center gap-6 mt-1">
            <div class="flex flex-col text-white min-w-fit">
              <span class="text-3xl font-semibold">{{ data.length }}</span>
              <span class="text-xs">Total Alarms</span>
            </div>
            <ChartProgressBar class="cursor-pointer" :data="progress" />
          </div>
        </section>
        <section class="home-card flex flex-col justify-between">
          <h2 class="font-montserrat font-semibold text-white/90">Connectivity</h2>
          <LandingConnectivity :data="data" class="home-connectivity" />
        </section>
      </div>
      <div class="home-details">
        <div class="home-device-panels">
          <section class="home-card">
            <h2 class="font-montserrat font-semibold text-white/90">Zone Issues</h2>
            <LandingZoneIssuesGauges :zoneGauge="zoneGauge" :total="data.length" class="cursor-pointer" />
          </section>
          <section class="home-card home-hardware">
            <h2 class="font-montserrat font-semibold text-white/90">Hardware Status</h2>
            <LandingOperationMode :data="data" class="home-operation" />
            <h2 class="font-montserrat font-semibold text-white/90">Offline Chart</h2>
            <div class="home-offline-chart"><ChartArea height="100%" class="h-full" /></div>
          </section>
        </div>
        <section class="home-card home-tickets">
          <h2 class="font-montserrat font-semibold text-white/90">Ticket Raised</h2>
          <div class="home-ticket-chart"><ChartPieChart :pieData="pieData" size="100%" class="h-full" /></div>
          <ChartPieChartLabels :pieData="pieData" :compact="true" />
        </section>
      </div>
    </div>
    <CommonFilters v-if="!loading" ref="filterRef" :data="tempData" @update="(f) => filter(f)" />
  </div>
</template>
<script setup>
import { apiRequest } from "~/utils/apiRequest.mjs";
import { useNotificationsStore } from "@/store/notifications";
import { isVisibleOnStatusList } from "@/utils/statusVisibility";
const config = useRuntimeConfig();
definePageMeta({
  layout: "dashboard",
});
useHead({
  title: `Home`,
});
const { $io } = useNuxtApp();
const io = $io(localStorage.getItem("token"));
const notification = useNotificationsStore();
const { add } = notification;
const filterRef = ref(null);

const router = useRouter();
const loading = ref(true);

let data = ref([]);
let tempData = [];
const total = ref(0);
let zoneGauge = ref([]);
const progress = computed(() => [data.value.length, data.value.filter((d) => d.CMS_status === 'online').length]);
// let connectivityData = ref([0,0,0]);
let gFilters = [];
let pieData = ref([30, 40, 20, 10, 40, 50]);
async function loadData() {
  const {
    data: items,
    refresh,
    error,
  } = await apiRequest(`${config.public.api}/api/status`, {
    headers: {
      authorization: `${localStorage.getItem("token")}`,
    },
  });
  if (error.value) {
    if (error.value.statusCode === 401) {
      setTimeout(() => {
        // auth.clear();
        router.push("/");
      }, 5000);
    }
    add({
      title: `Fetch Error ${error.value.statusCode}`,
      text: error.value.statusMessage || error.value.message || "Could not load status data.",
      color: "red",
    });
    loading.value = false;
    return;
  }
  if (items.value?.statusCode !== 200 || !Array.isArray(items.value.data)) {
    add({
      title: `Fetch Error ${items.value?.statusCode ?? ""}`.trim(),
      text: items.value?.statusMessage || "The status API returned no device data.",
      color: "red",
    });
    loading.value = false;
    return;
  }
  data.value = items.value.data;
  tempData = data.value;
  total.value = data.value.length || 0;
  loadCharts();
  loading.value = false;
  // if (zones.value) zones.value.updateGauge();
}

function loadCharts() {
  for(let i = 1; i <= 16; i++) {
    zoneGauge.value[i-1] = data.value.filter((d) => d.CMS_status === 'online' && d[`Z${i}_bp`] !== '1' && d['ZONE_'+i] === 1).length || 0;
  }
  // zoneGauge.value[1] = data.value.filter((d) => d.ZONE_2 === 1).length || 0;
  // zoneGauge.value[2] = data.value.filter((d) => d.ZONE_3 === 1).length || 0;
  // zoneGauge.value[3] = data.value.filter((d) => d.ZONE_4 === 1).length || 0;
  // zoneGauge.value[4] = data.value.filter((d) => d.ZONE_5 === 1).length || 0;
  // zoneGauge.value[5] = data.value.filter((d) => d.ZONE_6 === 1).length || 0;
  // zoneGauge.value[6] = data.value.filter((d) => d.ZONE_7 === 1).length || 0;
  // zoneGauge.value[7] = data.value.filter((d) => d.ZONE_8 === 1).length || 0;
}


function filter(filters) {
  gFilters = filters;
  if (filters.length === 0) {
    data.value = tempData;
    total.value = data.value.length;
    loadCharts();
    // zones.value.updateGauge();
    return;
  }
  console.log(
    "main page",
    filters.map((i) => i.toString())
  );
  data.value = tempData.filter((item) => filters.every((f) => f(item)));
  loadCharts();
  // zones.value.updateGauge();
}

loadData();
io.connect();
io.on("data", (newData) => {
  if (loading.value) return;
  const index = tempData.findIndex((d) => d.mac_id === newData.mac_id);
  if (!isVisibleOnStatusList(newData)) {
    if (index !== -1) tempData.splice(index, 1);
  } else if (index === -1) {
    tempData.push(newData);
  } else {
    tempData[index] = newData;
  }
  if (gFilters.length === 0) {
    data.value = tempData;
    total.value = data.value.length;
    loadCharts();
    // zones.value.updateGauge();
    return;
  }
  filter(gFilters);
});
</script>
<style scoped>
.home-dashboard { height: 100%; min-height: 0; padding: 12px 16px; }
.home-content { display: flex; flex-direction: column; gap: 12px; height: 100%; min-height: 0; }
.home-summary, .home-details { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 12px; }
.home-details { flex: 1; min-height: 0; }
.home-card { min-width: 0; padding: 10px 12px; border: 1px solid rgb(48 230 255 / .3); border-radius: 6px; background: rgb(48 230 255 / .1); }
.home-device-panels { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.home-hardware { display: flex; flex: 1; flex-direction: column; gap: 6px; min-height: 0; }
.home-offline-chart { flex: 1; min-height: 90px; }
.home-tickets { display: flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 8px; min-height: 0; }
.home-tickets > h2 { align-self: flex-start; }
.home-ticket-chart { width: min(100%, 250px); height: clamp(160px, 30vh, 250px); flex-shrink: 1; min-height: 160px; }
.home-loading { display: grid; grid-template-columns: 2fr 1fr; grid-template-rows: 100px 1fr; gap: 12px; height: 100%; }
.home-connectivity :deep(.ml-8) { margin-left: 8px; }
.home-operation :deep(.ml-5) { margin-left: 8px; }
@media (max-width: 1023px), (max-height: 599px) {
  .home-dashboard, .home-content { height: auto; }
  .home-summary, .home-details { grid-template-columns: minmax(0, 1fr); }
  .home-offline-chart { flex: none; height: 160px; }
  .home-tickets { gap: 12px; }
}
</style>
