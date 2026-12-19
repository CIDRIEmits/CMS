import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { parse, compileScript } from "@vue/compiler-sfc";
import { ref, computed, watch, nextTick } from "vue";
import { hasPermission } from "../../utils/permissions.mjs";
import { apiRequest } from "../../utils/apiRequest.mjs";
import { deviceCommand, deviceRequest } from "../../utils/deviceAction.mjs";

export async function loadPage(file, { request, permissions = "Administrator,", query = {}, params = {}, props = {}, globals = {} } = {}) {
  const calls = [];
  const redirects = [];
  const timers = [];
  const toasts = [];
  const emitted = [];
  const stored = {};
  const route = { query, params };
  const fetch = async (url, options) => {
    calls.push({ url, options });
    return request(url, options);
  };
  const runtime = {
    ref, computed, watch, nextTick, URLSearchParams, hasPermission,
    Filters: {}, useNotificationsStore: () => ({ add: (toast) => toasts.push(toast) }),
    deviceCommand, deviceRequest, Zones: [], __props: props,
    __emit: (...args) => emitted.push(args),
    useRuntimeConfig: () => ({ public: { api: "http://fixture" } }),
    useRouter: () => ({ push: (path) => redirects.push(path) }),
    useRoute: () => route,
    useNuxtApp: () => ({}),
    definePageMeta() {}, useHead() {},
    localStorage: {
      getItem: (key) => key === "permissions" ? permissions : "fixture-token",
      setItem: (key, value) => { stored[key] = value; },
      removeItem: (key) => { delete stored[key]; },
    },
    $fetch: fetch,
    apiRequest: (url, options) => apiRequest(url, options, fetch),
    setTimeout: (callback) => timers.push(callback),
    console: { log() {}, error() {}, warn() {} },
    ...globals,
  };
  try {
    const source = await readFile(new URL("../../composables/useReport.js", import.meta.url), "utf8");
    runtime.useReport = vm.runInNewContext(source.replace(/^import .*;\r?\n/gm, "").replace("export function", "function") + "\nuseReport", runtime);
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  const source = await readFile(new URL(`../../${file}`, import.meta.url), "utf8");
  const { descriptor } = parse(source.replace(/^load(?:Data|Counters)\(\);\r?$/gm, ""));
  const script = compileScript(descriptor, { id: file }).content
    .replace(/^[ \t]*import .*;\r?\n/gm, "")
    .replace("export default", "const component =");
  const api = vm.runInNewContext(`${script}\ncomponent.setup(__props, { expose() {}, emit: __emit })`, runtime);
  return { api, calls, redirects, timers, route, toasts, emitted, stored };
}
