<template>
  <div class="w-full max-w-screen-2xl mx-auto">
    <div v-if="loadError" role="alert" class="p-4 text-red-300">
      {{ loadError }}
      <button class="ml-4 underline" @click="loadData()">Retry report</button>
    </div>
    <div v-if="loading" class="flex flex-col h-full w-full">
      <!-- Table -->
      <div class="flex justify-between mr-4 mt-6 mb-2 ml-6">
        <div class="flex text-white gap-32">
          <div class="flex flex-col">
            <span class="font-semibold uppercase text-sm opacity-60"
              >Today's Date</span
            >
            <span class="font-semibold text-xl">
              {{
                new Date().toLocaleDateString("en-US", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
              }}
            </span>
          </div>
          <div class="flex flex-col">
            <span class="font-semibold uppercase text-sm opacity-60"
              >Check In's</span
            >
            <div class="h-6 w-12 bg-new-blue/10 animate-pulse rounded"></div>
          </div>
          <div class="flex flex-col">
            <span class="font-semibold uppercase text-sm opacity-60"
              >Check Out's</span
            >
            <div class="h-6 w-12 bg-new-blue/10 animate-pulse rounded"></div>
          </div>
        </div>
        <button
          class="px-8 py-3 bg-new-blue rounded-sm opacity-50 cursor-not-allowed"
        >
          Download CSV
        </button>
      </div>
      <div class="flex justify-end gap-5 mx-4"></div>
      <div class="w-full flex flex-col items-center px-5 mt-4">
        <div class="animate-pulse w-full">
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
        </div>
      </div>
    </div>
    <div v-else class="flex flex-col h-full w-full">
      <!-- Table -->
      <div class="flex justify-between mr-4 mt-6 mb-2 ml-6">
        <div class="flex text-white gap-32">
          <div class="flex flex-col">
            <span class="font-semibold uppercase text-sm opacity-60"
              >Today's Date</span
            >
            <span class="font-semibold text-xl">
              {{
                new Date().toLocaleDateString("en-US", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
              }}
            </span>
          </div>
          <div class="flex flex-col">
            <span class="font-semibold uppercase text-sm opacity-60"
              >Check In's</span
            >
            <span class="font-semibold text-xl">
              {{ counterData.checkInTotal ?? "--" }}
            </span>
          </div>
          <div class="flex flex-col">
            <span class="font-semibold uppercase text-sm opacity-60"
              >Check Out's</span
            >
            <span class="font-semibold text-xl">
              {{ counterData.checkOutTotal ?? "--" }}
            </span>
          </div>
        </div>
        <button class="px-8 py-3 bg-new-blue rounded-sm" :disabled="downloading" @click="downloadCSV()">
          {{ downloading ? "Downloading..." : "Download CSV" }}
        </button>
      </div>
      <p v-if="counterError" role="alert" class="px-4 text-red-300">
        {{ counterError }}
        <button class="ml-4 underline" @click="loadCounters()">Retry totals</button>
      </p>
      <ReportsSearch
        @update="search($event)"
        @modeChange="searchSelect = $event"
        ref="searchComp"
      />
      <Filters
        @updateTimestamp="(value, type) => timeStamp(value, type)"
        ref="filtersComp"
      />
      <div class="flex justify-end gap-5 mx-4"></div>
      <ReportsAttendanceTable :dataPass="dataRef" />
      <div v-if="!endOfLog" class="w-full flex flex-col items-center px-5">
        <div v-if="loadMoreDrop" class="animate-pulse w-full">
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
        </div>
        <button
          v-if="!loadMoreDrop"
          type="button"
          @click="loadMore"
          class="h-[50px] text-white text-xl mt-10 cursor-pointer flex justify-center items-center rounded-xl pb-20"
        >
          Load More
          <SVGDown
            :class="`${
              loadMoreDrop ? 'rotate-180' : ''
            } transition-all ease-in-out duration-500`"
          />
        </button>
      </div>
    </div>
  </div>
</template>
<script setup>
import Filters from "~/components/Reports/Filters.vue";
const config = useRuntimeConfig();
const router = useRouter();
definePageMeta({ layout: "dashboard" });
useHead({ title: "Attendance" });
const { dataRef, loading, loadMoreDrop, loadError, endOfLog, searchSelect,
  showError, loadData, loadMore, search, timeStamp } = useReport("/api/reports/attendance", 10);
const counterData = ref({});
const counterError = ref("");
const searchComp = ref();
const filtersComp = ref();
const downloading = ref(false);

async function loadCounters() {
  counterError.value = "";
  try {
    const result = await $fetch(`${config.public.api}/api/reports/attendance/counters`, {
      headers: { authorization: localStorage.getItem("token") || "" },
    });
    if (result?.statusCode !== 200 || !result.data ||
        !Number.isFinite(result.data.checkInTotal) || !Number.isFinite(result.data.checkOutTotal)) throw new Error("Attendance totals are unavailable.");
    counterData.value = result.data;
  } catch (error) {
    counterData.value = {};
    counterError.value = error.data?.statusMessage || error.message || "Attendance totals are unavailable.";
    if ((error.statusCode ?? error.response?.status) === 401) router.push("/");
  }
}

async function downloadCSV() {
  if (downloading.value) return;
  downloading.value = true;
  try {
    const blob = await $fetch(`${config.public.api}/api/reports/attendance/download`, {
      headers: { authorization: localStorage.getItem("token") || "" },
      responseType: "blob",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "attendance.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { showError(error); }
  finally { downloading.value = false; }
}
loadData();
loadCounters();
</script>
