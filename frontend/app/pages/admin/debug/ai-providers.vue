<template>
  <v-container>
    <BaseCardSectionTitle :title="$t('nimi.models')" />
    <p>{{ $t('nimi.configuration-description') }}</p>
    <AppKitchenModels />
  </v-container>
</template>

<script setup lang="ts">
definePageMeta({ layout: "admin" });
</script>
