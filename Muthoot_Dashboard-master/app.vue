<template>
  <div>
    <div v-if="sessionRefreshing" role="status" class="min-h-screen grid place-items-center bg-new-black text-white">Refreshing access…</div>
    <NuxtLayout v-else>
      <NuxtPage />
    </NuxtLayout>
  </div>
</template>
<script setup>
const sessionRefreshing = useState("sessionRefreshing", () => false);
</script>
<!-- <script setup lang="ts">
  const state = ref(0);
  const { $io } = useNuxtApp();
  $io.connect();
  state.value = 100;
  $io.on('data', (data) => {
    console.log("Data received");
  })

</script> -->
