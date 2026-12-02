<template>
  <v-btn v-if="kitchen" variant="text" @click="open">
    {{ $t('nimi.models') }} · {{ connected ? $t('nimi.connected') : $t('nimi.disconnected') }}
  </v-btn>
</template>

<script setup lang="ts">
import { alert } from "~/composables/use-toast";

const app = useNuxtApp();
const kitchen = useRuntimeConfig().public.nimiDesktop;
const connected = computed(() => app.$kitchenSession?.value.runtime.status === "connected");
async function open() {
  try { await app.$kitchenModels(); }
  catch (e) { alert.error(e instanceof Error ? e.message : String(e)); }
}
</script>
