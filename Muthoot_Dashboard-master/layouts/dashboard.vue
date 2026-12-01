<template>
  <div class="flex flex-col h-screen bg-new-black bg-background font-quicksand bg-cover">
    <Header ref="headerRef" :title="route.path" class="shrink-0" />
    <main
      class="flex-1 min-h-0 w-full overflow-y-auto"
      @click="headerRef?.hideNotif()"
    >
      <CommonNotification :shouldConnect="true" />
      <CommonServerStatus :shouldConnect="true" />
      <slot />
    </main>
    <!-- <div
      v-if="showServer"
      class="fixed top-0 left-0 z-50 w-full h-full flex justify-center"
    > -->
    <!-- </div> -->
  </div>
</template>
<script setup>
const route = useRoute();
const headerRef = ref(null);
</script>
