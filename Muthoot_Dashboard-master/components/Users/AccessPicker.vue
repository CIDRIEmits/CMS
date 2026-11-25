<template>
  <fieldset class="flex flex-col gap-3 border border-white/30 rounded p-3">
    <legend class="px-1">Device access</legend>
    <label class="flex gap-2 items-center">
      <input type="checkbox" :checked="modelValue.allHubs" @change="setAll($event.target.checked)" />
      All hubs and verticals (including future additions)
    </label>
    <template v-if="!modelValue.allHubs">
      <div v-for="(grant, index) in modelValue.hubs" :key="grant.hub" class="border border-white/20 rounded p-3 flex flex-col gap-2">
        <div class="flex justify-between items-center">
          <strong>{{ grant.hub }}</strong>
          <button type="button" class="underline" :aria-label="`Remove ${grant.hub} access`" @click="removeHub(index)">Remove</button>
        </div>
        <label class="flex gap-2 items-center">
          <input type="checkbox" :checked="grant.allVerticals" @change="setAllVerticals(index, $event.target.checked)" />
          All verticals in this hub (including future additions)
        </label>
        <div v-if="!grant.allVerticals" class="flex flex-wrap gap-3">
          <label v-for="vertical in [...new Set([...verticals, ...grant.verticals])]" :key="vertical" class="flex gap-2 items-center">
            <input type="checkbox" :checked="grant.verticals.includes(vertical)" @change="setVertical(index, vertical, $event.target.checked)" />
            {{ vertical }}
          </label>
        </div>
        <p v-if="!grant.allVerticals && !grant.verticals.length" class="text-yellow-300 text-xs">No verticals selected: this hub grants no device access.</p>
      </div>
      <div class="flex gap-2">
        <select v-model="selectedHub" aria-label="Hub to add" class="bg-new-black border border-white/30 rounded p-2 flex-1">
          <option value="">Select hub</option>
          <option v-for="hub in hubs.filter((h) => !modelValue.hubs.some((g) => g.hub === h))" :key="hub" :value="hub">{{ hub }}</option>
        </select>
        <button type="button" class="bg-white/10 rounded px-3 disabled:opacity-40" :disabled="!selectedHub" @click="addHub">Add hub</button>
      </div>
      <p v-if="!modelValue.hubs.length" class="text-yellow-300 text-xs">No hubs assigned. This user will have no device access when enforcement is enabled.</p>
    </template>
  </fieldset>
</template>
<script setup>
import { ref } from "vue";
const props = defineProps({ modelValue: { type: Object, required: true }, hubs: { type: Array, default: () => [] }, verticals: { type: Array, default: () => [] } });
const emit = defineEmits(["update:modelValue"]);
const selectedHub = ref("");
function change(edit) {
  const access = JSON.parse(JSON.stringify(props.modelValue));
  edit(access);
  emit("update:modelValue", access);
}
function setAll(checked) { change((a) => { a.allHubs = checked; a.hubs = []; }); }
function addHub() {
  if (!props.hubs.includes(selectedHub.value) || props.modelValue.hubs.some((g) => g.hub === selectedHub.value)) return;
  change((a) => a.hubs.push({ hub: selectedHub.value, allVerticals: false, verticals: [] }));
  selectedHub.value = "";
}
function removeHub(index) { change((a) => a.hubs.splice(index, 1)); }
function setAllVerticals(index, checked) { change((a) => { a.hubs[index].allVerticals = checked; a.hubs[index].verticals = []; }); }
function setVertical(index, vertical, checked) {
  change((a) => { a.hubs[index].verticals = checked ? [...new Set([...a.hubs[index].verticals, vertical])] : a.hubs[index].verticals.filter((v) => v !== vertical); });
}
</script>
