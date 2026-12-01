import { ref } from "vue";

export function useReport(path, pageSize, initialMac = "") {
  const config = useRuntimeConfig();
  const router = useRouter();
  const dataRef = ref([]);
  const loading = ref(true);
  const loadMoreDrop = ref(false);
  const loadError = ref("");
  const endOfLog = ref(false);
  const pageNumber = ref(0);
  const searchSelect = ref(initialMac ? "Mac Id" : "Branch Name");
  const searchValue = ref(initialMac);
  const searchFields = { "Branch Name": "BranchName", "Branch Code": "BranchCode", "Mac Id": "macID" };
  const appliedSearchField = ref(searchFields[searchSelect.value]);
  const timestamps = ref([]);
  const selectedType = ref("All");
  let latestRequest = 0;

  function reportQuery(page = 1) {
    const query = new URLSearchParams({ "page[size]": pageSize, "page[number]": page });
    const field = appliedSearchField.value;
    if (field) {
      for (const term of searchValue.value.split(",").map((value) => value.trim()).filter(Boolean)) {
        query.append(`filter[${field}][]`, term);
      }
    }
    for (const timestamp of timestamps.value) query.append("filter[timestamp][]", timestamp);
    if (selectedType.value !== "All") query.append("filter[type][]", selectedType.value);
    return `?${query}`;
  }

  function showError(error) {
    loadError.value = error.data?.statusMessage || error.statusMessage || error.message || "Could not load this report.";
    if ((error.statusCode ?? error.response?.status) === 401) router.push("/");
  }

  async function loadData(append = false) {
    if (append && (loading.value || loadMoreDrop.value || endOfLog.value)) return;
    const request = ++latestRequest;
    const page = append ? pageNumber.value + 1 : 1;
    loading.value = !append;
    loadMoreDrop.value = append;
    loadError.value = "";
    if (!append) {
      dataRef.value = [];
      pageNumber.value = 0;
      endOfLog.value = false;
    }
    try {
      const result = await $fetch(`${config.public.api}${path}${reportQuery(page)}`, {
        headers: { authorization: localStorage.getItem("token") || "" },
      });
      if (request !== latestRequest) return;
      if (result?.statusCode !== 200 || !Array.isArray(result.data)) throw new Error("The report returned an invalid response. Please retry.");
      dataRef.value = append ? [...dataRef.value, ...result.data] : result.data;
      pageNumber.value = page;
      endOfLog.value = result.data.length < pageSize;
    } catch (error) {
      if (request === latestRequest) showError(error);
    } finally {
      if (request === latestRequest) {
        loading.value = false;
        loadMoreDrop.value = false;
      }
    }
  }

  function search(value) {
    searchValue.value = typeof value === "string" ? value.trim() : "";
    appliedSearchField.value = searchFields[searchSelect.value];
    return loadData();
  }

  function timeStamp(value, type) {
    timestamps.value = type === "All Time" ? [] : type === "Custom" ? [value.start, value.end] : [value];
    return loadData();
  }

  function logType(value) {
    selectedType.value = value;
    return loadData();
  }

  return { dataRef, loading, loadMoreDrop, loadError, endOfLog, pageNumber, searchSelect, searchValue,
    reportQuery, showError, loadData, loadMore: () => loadData(true), search, timeStamp, logType };
}
