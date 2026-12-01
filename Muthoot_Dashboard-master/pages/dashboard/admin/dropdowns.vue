<template>
  <div class="h-full w-full max-w-screen-2xl mx-auto">
    <div v-if="loading" class="flex flex-col h-full w-full animate-pulse">
      <!-- Title Button -->
      <div class="flex h-14 w-full px-8 pt-4 justify-between">
        <!-- Alarm -->
        <div class="w-1/4 mx-2 bg-new-blue/10 rounded-lg px-4 py-3"></div>
        <!-- Connectivity -->
        <div class="w-24 mx-2 bg-new-blue/10 rounded-lg"></div>
      </div>
      <!-- Users -->
      <div
        class="flex h-14 bg-new-blue/10 m-4 rounded-lg items-center pl-4 pr-8 justify-between"
      ></div>
    </div>

    <div v-else-if="loadError" role="alert" class="p-8 text-red-300">
      {{ loadError }}
      <button class="ml-4 underline" @click="loadData()">Retry</button>
    </div>
    <div v-else class="h-full">
      <p v-if="actionError" role="alert" class="p-4 text-red-300">{{ actionError }}</p>
      <div class="flex w-full overflow-hidden">
        <!-- REGIONS -->

        <div class="w-1/2" v-if="canViewDropdowns">
          <div
            class="flex w-full justify-between pl-8 pr-4 pt-8 text-white h-[20%] items-center"
          >
            <h1 class="text-2xl font-semibold">Region</h1>
            <div class="flex gap-4">
              <div
                v-if="canEditDropdowns && !updating"
                @click="
                  () => {
                    dropDownAdd = true;
                    addType = 'regions';
                  }
                "
                class="bg-white/10 pr-6 pl-4 py-2 rounded hover:bg-white/20 cursor-pointer flex gap-2"
              >
                <SVGPlus class="text-white" />
                <span class="font-medium">Add Region</span>
              </div>
            </div>
          </div>
          <div
            class="flex flex-col px-4 py-8 rounded-lg m-4 ml-8 bg-new-blue/10 gap-4 overflow-y-scroll h-[80%]"
          >
            <div
              v-for="(region, i) in regions"
              :key="i"
              class="bg-white/10 py-4 px-4 rounded gap-4 flex items-center"
            >
              <DropdownsDropdownCard
                :allowEdit="canEditDropdowns && !updating"
                @toggleDropDelete="updateConfig($event, 'del', 'regions')"
                :name="region"
                :index="i"
              />
            </div>
          </div>
        </div>

        <!-- VERTICALS -->

        <div class="w-1/2" v-if="canViewDropdowns">
          <div
            class="flex w-full justify-between pl-8 pr-4 pt-8 text-white h-[20%] items-center"
          >
            <h1 class="text-2xl font-semibold">Vertical</h1>
            <div class="flex gap-4">
              <div
                v-if="canEditDropdowns && !updating"
                @click="
                  () => {
                    dropDownAdd = true;
                    addType = 'verticals';
                  }
                "
                class="bg-white/10 pr-6 pl-4 py-2 rounded hover:bg-white/20 cursor-pointer flex gap-2"
              >
                <SVGPlus class="text-white" />
                <span class="font-medium">Add Vertical</span>
              </div>
            </div>
          </div>
          <div
            class="flex flex-col px-4 py-8 rounded-lg m-4 ml-8 bg-new-blue/10 gap-4 h-[80%] overflow-y-scroll"
          >
            <div
              v-for="(vertical, i) in verticals"
              :key="i"
              class="bg-white/10 py-4 px-4 rounded gap-4 flex items-center"
            >
              <DropdownsDropdownCard
                :allowEdit="canEditDropdowns && !updating"
                @toggleDropDelete="updateConfig($event, 'del', 'verticals')"
                :name="vertical"
                :index="i"
              />
            </div>
          </div>
        </div>
      </div>

      <div class="flex w-full">
        <!-- HUB -->

        <div class="w-1/2" v-if="canViewDropdowns">
          <div
            class="flex w-full justify-between pl-8 pr-4 pt-8 text-white h-[20%] items-center"
          >
            <h1 class="text-2xl font-semibold">Hubs</h1>
            <div class="flex gap-4">
              <div
                v-if="canEditDropdowns && !updating"
                @click="
                  () => {
                    dropDownAdd = true;
                    addType = 'hubs';
                  }
                "
                class="bg-white/10 pr-6 pl-4 py-2 rounded hover:bg-white/20 cursor-pointer flex gap-2"
              >
                <SVGPlus class="text-white" />
                <span class="font-medium">Add Hub</span>
              </div>
            </div>
          </div>
          <div
            class="flex flex-col px-4 py-8 rounded-lg m-4 ml-8 bg-new-blue/10 gap-4 h-[80%] overflow-y-scroll"
          >
            <div
              v-for="(hub, i) in hubs"
              :key="i"
              class="bg-white/10 py-4 px-4 rounded gap-4 flex items-center"
            >
              <DropdownsDropdownCard
                :allowEdit="canEditDropdowns && !updating"
                @toggleDropDelete="updateConfig($event, 'del', 'hubs')"
                :name="hub"
                :index="i"
              />
            </div>
          </div>
        </div>
        <!-- ZONES -->

        <div class="w-1/2" v-if="canViewDropdowns">
          <div
            class="flex w-full justify-between pl-8 pr-4 pt-8 text-white h-[20%] items-center"
          >
            <h1 class="text-2xl font-semibold">Zones</h1>
            <div class="flex gap-4">
              <div
                v-if="canEditDropdowns && !updating"
                @click="
                  () => {
                    dropDownAdd = true;
                    addType = 'zones';
                  }
                "
                class="bg-white/10 pr-6 pl-4 py-2 rounded hover:bg-white/20 cursor-pointer flex gap-2"
              >
                <SVGPlus class="text-white" />
                <span class="font-medium">Add Zone</span>
              </div>
            </div>
          </div>
          <div
            class="flex flex-col px-4 py-8 rounded-lg m-4 ml-8 bg-new-blue/10 gap-4 h-[80%] overflow-y-scroll"
          >
            <div
              v-for="(zone, i) in zones"
              :key="i"
              class="bg-white/10 py-4 px-4 rounded gap-4 flex items-center"
            >
              <DropdownsDropdownCard
                :allowEdit="canEditDropdowns && !updating"
                @toggleDropDelete="updateConfig($event, 'del', 'zones')"
                :name="zone"
                :index="i"
              />
            </div>
          </div>
        </div>
      </div>
      <div class="flex w-full mb-2">
        <div class="w-1/2" v-if="canViewDropdowns">
          <div
            class="flex w-full justify-between pl-8 pr-4 pt-8 text-white h-[20%] items-center"
          >
            <h1 class="text-2xl font-semibold">Providers</h1>
            <div class="flex gap-4">
              <div
                v-if="canEditDropdowns && !updating"
                @click="
                  () => {
                    dropDownAdd = true;
                    addType = 'providers';
                  }
                "
                class="bg-white/10 pr-6 pl-4 py-2 rounded hover:bg-white/20 cursor-pointer flex gap-2"
              >
                <SVGPlus class="text-white" />
                <span class="font-medium">Add Provider</span>
              </div>
            </div>
          </div>
          <div
            class="flex flex-col px-4 py-8 rounded-lg m-4 ml-8 bg-new-blue/10 gap-4 h-[80%] overflow-y-scroll"
          >
            <div
              v-for="(provider, i) in providers"
              :key="i"
              class="bg-white/10 py-4 px-4 rounded gap-4 flex items-center"
            >
              <DropdownsDropdownCard
                :allowEdit="canEditDropdowns && !updating"
                @toggleDropDelete="updateConfig($event, 'del', 'providers')"
                :name="provider"
                :index="i"
              />
            </div>
          </div>
        </div>
        <div class="w-1/2" v-if="canViewDropdowns">
          <div
            class="flex w-full justify-between pl-8 pr-4 pt-8 text-white h-[20%] items-center"
          >
            <h1 class="text-2xl font-semibold">Status Reasons</h1>
            <div class="flex gap-4">
              <div
                v-if="canEditDropdowns && !updating"
                @click="
                  () => {
                    dropDownAdd = true;
                    addType = 'statusReasons';
                  }
                "
                class="bg-white/10 pr-6 pl-4 py-2 rounded hover:bg-white/20 cursor-pointer flex gap-2"
              >
                <SVGPlus class="text-white" />
                <span class="font-medium">Add Reason</span>
              </div>
            </div>
          </div>
          <div
            class="flex flex-col px-4 py-8 rounded-lg m-4 bg-new-blue/10 gap-4 h-[80%] overflow-y-scroll"
          >
            <div
              v-for="(statusReason, i) in statusReasons"
              :key="i"
              class="bg-white/10 py-4 px-4 rounded gap-4 flex items-center"
            >
              <DropdownsDropdownCard
                :allowEdit="canEditDropdowns && !updating"
                @toggleDropDelete="updateConfig($event, 'del', 'statusReasons')"
                :name="statusReason"
                :index="i"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <DropdownsAddModel
      v-if="dropDownAdd && canEditDropdowns"
      @cancelAdd="
        () => {
          dropDownAdd = false;
          addType = '';
        }
      "
      @addItem="updateConfig($event, 'insert', addType)"
      :error="actionError"
      :busy="updating"
    />
  </div>
</template>
<script setup>
import { hasPermission } from "~/utils/permissions.mjs";
const config = useRuntimeConfig();
const router = useRouter();
definePageMeta({ layout: "dashboard" });
useHead({ title: "Dropdowns" });
const userPermissions = localStorage.getItem("permissions");
const canViewDropdowns = hasPermission(userPermissions, "ViewUsers");
const canEditDropdowns = hasPermission(userPermissions, "Administrator");
const loading = ref(true);
const loadError = ref("");
const actionError = ref("");
const updating = ref(false);
const dropDownAdd = ref(false);
const addType = ref("");
const regions = ref([]);
const verticals = ref([]);
const hubs = ref([]);
const zones = ref([]);
const statusReasons = ref([]);
const providers = ref([]);
const lists = { regions, verticals, hubs, zones, statusReasons, providers };

function applyConfig(value) {
  if (!value || Object.keys(lists).some((key) => value[key] !== undefined && !Array.isArray(value[key]))) throw new Error("Invalid dropdown response. Please retry.");
  for (const [key, list] of Object.entries(lists)) list.value = value[key] ?? [];
}
function errorMessage(error) {
  if ((error.statusCode ?? error.response?.status) === 401) router.push("/");
  return error.data?.statusMessage || error.message || "Dropdown request failed.";
}
async function loadData() {
  loading.value = true;
  loadError.value = "";
  try {
    if (!canViewDropdowns) throw new Error("You do not have permission to view dropdowns.");
    const result = await $fetch(`${config.public.api}/api/branch/config/getDropDowns`, {
      headers: { authorization: localStorage.getItem("token") || "" },
    });
    if (result?.statusCode !== 200) throw new Error("Invalid dropdown response. Please retry.");
    applyConfig(result.data);
  } catch (error) { loadError.value = errorMessage(error); }
  finally { loading.value = false; }
}
async function updateConfig(updateVal, type, dropType) {
  if (updating.value) return;
  actionError.value = "";
  if (!canEditDropdowns) { actionError.value = "Only Super Admin can change dropdowns."; return; }
  updating.value = true;
  try {
    const result = await $fetch(`${config.public.api}/api/branch/config/updateDropDowns`, {
      method: "POST",
      headers: { authorization: localStorage.getItem("token") || "" },
      body: { updateVal, type, dropType },
    });
    if (result?.statusCode !== 200) throw new Error("Invalid dropdown update response. Please retry.");
    applyConfig(result.data?.value);
    dropDownAdd.value = false;
  } catch (error) { actionError.value = errorMessage(error); }
  finally { updating.value = false; }
}
loadData();
</script>
