<template>
  <v-dialog v-if="enabled" v-model="open" max-width="460">
    <template #activator="{ props }">
      <v-btn v-bind="props" variant="text">
        {{ $t('nimi.link-browser') }}
      </v-btn>
    </template>
    <v-card :title="$t('nimi.link-browser')">
      <v-card-text>
        <p>{{ $t('nimi.link-help') }}</p><v-text-field v-model="code" :label="$t('nimi.code')" inputmode="numeric" maxlength="6" /><p role="status">
          {{ message }}
        </p>
      </v-card-text>
      <v-card-actions>
        <v-btn @click="act(false)">
          {{ $t('nimi.revoke') }}
        </v-btn><v-spacer /><v-btn :disabled="!/^\d{6}$/.test(code)" @click="act(true)">
          {{ $t('nimi.approve') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
const enabled = useRuntimeConfig().public.nimiDesktop;
const open = ref(false), code = ref(""), message = ref("");
const app = useNuxtApp();
async function act(approve: boolean) {
  try { await app.$kitchenLink(approve, code.value); message.value = app.$i18n.t(approve ? "nimi.linked" : "nimi.revoked"); code.value = ""; }
  catch (e) { message.value = e instanceof Error ? e.message : String(e); }
}
</script>
