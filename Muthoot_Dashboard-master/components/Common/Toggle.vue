<template>
  <div
    :class="`w-14 ${
      isDisabled ? `cursor-not-allowed opacity-50` : `cursor-pointer`
    } relative transition duration-300 ease-in-out h-8 flex items-center rounded-full ${
      enabled
        ? `bg-m-green/30 hover:bg-discortics-blue-light/90`
        : `bg-white/10 ${isDisabled ? '' : 'hover:bg-frosty-button-hover'}`
    }`"
    role="switch"
    :aria-checked="Boolean(enabled)"
    :aria-disabled="Boolean(isDisabled)"
    @click="toggle"
  >
    <div
      :class="`p-px flex justify-center items-center transition duration-300 ease-in-out transform absolute w-5 h-5 rounded-full ${
        enabled
          ? 'translate-x-6 absolute bg-m-green'
          : 'translate-x-1 bg-gray-400'
      } left-1 top-1 bottom-1 my-auto`"
    ></div>
  </div>
</template>
<script setup>
const props = defineProps(["enabled", "isDisabled"]);
const emit = defineEmits(["update"]);
// Shows only what the parent passes in, so it does not move until the action succeeds.
function toggle() {
  if (!props.isDisabled) emit("update", !props.enabled);
}
</script>
