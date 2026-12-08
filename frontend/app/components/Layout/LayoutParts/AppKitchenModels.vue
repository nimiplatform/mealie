<template>
  <div v-if="kitchen" class="d-flex align-center ga-2">
    <nimi-model-pill slot-id="main" />
    <nimi-status-pill variant="compact" align="end" />
  </div>
</template>

<script setup lang="ts">
const kitchen = useRuntimeConfig().public.nimiDesktop;
</script>
