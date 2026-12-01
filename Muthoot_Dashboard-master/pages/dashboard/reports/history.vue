<template>
  <div class="w-full max-w-screen-2xl mx-auto">
    <div class="flex flex-col h-full w-full">
      <div v-if="loadError" role="alert" class="p-4 text-red-300">
        {{ loadError }}
        <button class="ml-4 underline" @click="loadData()">Retry report</button>
      </div>
      <ReportsSearch
        :initialValue="searchValue"
        :initialMode="searchSelect"
        @update="search($event)"
        @modeChange="searchSelect = $event"
        ref="searchComp"
      />
      <div class="flex justify-between items-center">
        <div class="flex">
          <Filters
            @updateTimestamp="(value, type) => timeStamp(value, type)"
            ref="filtersComp"
          />
          <ReportsFiltersType @updateType="logType($event)" ref="filtersType" />
        </div>
        <button
          v-if="!loading && !loadError"
          :disabled="exportText === 'Exporting...'"
          @click="exportData()"
          class="bg-new-blue/20 text-white py-2 px-4 mr-5 mt-4 h-fit rounded-md hover:bg-new-blue/80 transition-all ease-in-out duration-300 cursor-pointer"
        >
          {{ exportText }}
        </button>
      </div>
      <!-- Table -->
      <ReportsTable
        @click="
          () => {
            searchComp?.updateSearchDrop();
            filtersComp?.updateTimestampDrop();
            filtersType?.updateTypeDrop();
          }
        "
        :dataPass="dataRef"
        :loading="loading"
      />
      <div v-if="!endOfLog" class="w-full flex flex-col items-center px-5">
        <div v-if="loadMoreDrop" class="animate-pulse w-full">
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
          <div class="w-full h-[50px] bg-new-blue/10 my-1"></div>
        </div>
        <div v-if="!loading && !loadMoreDrop">
          <button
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
  </div>
</template>
<script setup>
import Filters from "~/components/Reports/Filters.vue";
const config = useRuntimeConfig();
const route = useRoute();
definePageMeta({ layout: "dashboard" });
useHead({ title: "History" });
const initialMac = typeof route.query.MacID === "string" ? route.query.MacID : "";
const { dataRef, loading, loadMoreDrop, loadError, endOfLog, searchSelect, searchValue,
  reportQuery, showError, loadData, loadMore, search, timeStamp, logType } = useReport("/api/reports/history", 25, initialMac);
const searchComp = ref();
const filtersComp = ref();
const filtersType = ref();
const exportText = ref("Export");
watch(() => route.query.MacID, (value) => {
  searchSelect.value = value ? "Mac Id" : "Branch Name";
  search(typeof value === "string" ? value : "");
});

async function exportData() {
  if (exportText.value === "Exporting...") return;
  exportText.value = "Exporting...";
  try {
    const blob = await $fetch(`${config.public.api}/api/reports/history/exportData${reportQuery()}`, {
      headers: { authorization: localStorage.getItem("token") || "" },
      responseType: "blob",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "history.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { showError(error); }
  finally { exportText.value = "Export"; }
}
loadData();
</script>
