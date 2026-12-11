<template>
  <v-container>
    <BaseCardSectionTitle :title="$t('nimi.models')" />
    <p>{{ $t('nimi.configuration-description') }}</p>
  </v-container>
</template>

<script setup lang="ts">
definePageMeta({ layout: "admin" });
</script>
