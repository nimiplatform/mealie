<template>
  <section>
    <BaseCardSectionTitle v-if="!hideHeader" :title="$t('nimi.models')" />
    <p>{{ $t('nimi.configuration-description') }}</p>
    <AppKitchenModels />
    <v-checkbox v-model="enrich" :label="$t('group.ai-provider-settings.enrich-non-ai-imports')" />
  </section>
</template>

<script setup lang="ts">
import type { AIProviderSettingsOut } from "~/lib/api/types/user";

const settings = defineModel<AIProviderSettingsOut>({ required: true });
defineProps<{ hideHeader?: boolean }>();
const enrich = computed({ get: () => settings.value.enrichNonAiImports, set: (value: boolean) => {
  settings.value = { ...settings.value, enrichNonAiImports: value };
} });
</script>
