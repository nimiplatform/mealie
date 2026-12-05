<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { NimiAppScope } from '@nimiplatform/kit/core/app-session';
import {
  createNimiCloudAIConfigCapabilityIntent,
  createNimiLocalAIConfigCapabilityIntent,
  runtimeAIConfigStructToJson,
  type NimiAIConfigSnapshot,
  type NimiAIConfigCloudConnectorOption,
  type NimiAIConfigCloudTargetOption,
  type NimiAIConfigLocalLoadoutOption,
  type NimiPortableAppAIConfigIntent,
} from '@nimiplatform/kit/core/sdk-contract';
import {
  modelConfigCapabilityPosture,
  resolveModelConfigCurrentMachineLocalActionCopy,
  runModelConfigCurrentMachineLocalAction,
} from '@nimiplatform/kit/features/model-config/headless';

const props = defineProps<{ scope: NimiAppScope | null; zh: boolean; open: boolean }>();
const emit = defineEmits<{ ready: [value: boolean]; close: [] }>();
const contracts = ['text.generate', 'audio.transcribe'] as const;
const t = (en: string, zh: string) => (props.zh ? zh : en);
const copy = computed(() =>
  resolveModelConfigCurrentMachineLocalActionCopy(props.zh ? 'zh' : 'en'),
);
const contract = ref<string>(contracts[0]);
const route = ref<'local' | 'cloud'>('local');
const snapshot = shallowRef<NimiAIConfigSnapshot>();
const local = shallowRef<readonly NimiAIConfigLocalLoadoutOption[]>([]);
const connectors = shallowRef<readonly NimiAIConfigCloudConnectorOption[]>([]);
const targets = shallowRef<readonly NimiAIConfigCloudTargetOption[]>([]);
const connector = ref(''),
  targetIndex = ref(-1),
  busy = ref(false),
  error = ref(''),
  feedback = ref('');
const conflict = shallowRef<readonly NimiPortableAppAIConfigIntent[]>();
const intent = (key: string) =>
  snapshot.value?.config?.capabilities.find((v) => v.capabilityContract === key);
const selection = (key: string) =>
  snapshot.value?.effectiveSelections.find((v) => v.capabilityContract === key);
function ready(key: string) {
  const i = intent(key),
    s = selection(key);
  return Boolean(
    i && s?.state === 'ready' && modelConfigCapabilityPosture(i, s).endsWith('-configured'),
  );
}
function label(key: string) {
  const s = selection(key);
  if (!intent(key)) return t('Not configured', '未配置');
  if (!ready(key)) return t('Configured · not ready', '已配置 · 未就绪');
  const r = s?.resource;
  const name =
    r?.oneofKind === 'local' ? r.local.label : r?.oneofKind === 'cloud' ? r.cloud.target.label : '';
  return [t('Ready', '已就绪'), name].filter(Boolean).join(' · ');
}
const contractName = (key: string) =>
  key === 'text.generate' ? t('Recipe text', '食谱文本') : t('Audio transcription', '音频转录');
let reads = 0,
  optionReads = 0,
  targetReads = 0;
async function refresh() {
  const s = props.scope,
    request = ++reads;
  if (!s) {
    snapshot.value = undefined;
    emit('ready', false);
    return;
  }
  try {
    const next = await s.client.aiConfig.get();
    if (s.signal.aborted || request !== reads) return;
    snapshot.value = next;
    emit('ready', ready('text.generate'));
  } catch (e) {
    if (!s.signal.aborted && request === reads) {
      error.value = String(e);
      snapshot.value = undefined;
      emit('ready', false);
    }
  }
}
function focus() {
  if (props.open && !busy.value && !conflict.value) void refresh();
}
onMounted(() => window.addEventListener('focus', focus));
onUnmounted(() => window.removeEventListener('focus', focus));
watch(
  () => props.scope,
  () => {
    conflict.value = undefined;
    error.value = feedback.value = '';
    void refresh();
  },
  { immediate: true },
);
watch([() => props.open, contract], ([open]) => {
  if (open) {
    error.value = feedback.value = '';
    void refresh();
    route.value = intent(contract.value)?.route.oneofKind === 'cloud' ? 'cloud' : 'local';
  }
});
watch([() => props.scope, () => props.open, contract, route], async () => {
  const s = props.scope,
    request = ++optionReads;
  ++targetReads;
  local.value = [];
  connectors.value = [];
  targets.value = [];
  connector.value = '';
  targetIndex.value = -1;
  if (!s || !props.open) return;
  try {
    const result = await s.client.aiConfig.listOptions({
      kind: route.value === 'local' ? 'local-loadouts' : 'cloud-connectors',
      capabilityContract: contract.value,
    });
    if (request !== optionReads || s.signal.aborted) return;
    if (result.kind === 'local-loadouts') local.value = result.options;
    if (result.kind === 'cloud-connectors') {
      connectors.value = result.options;
      const current = intent(contract.value)?.route;
      if (
        current?.oneofKind === 'cloud' &&
        result.options.some((o) => o.connectorRef === current.cloud.connectorRef)
      )
        connector.value = current.cloud.connectorRef;
    }
  } catch (e) {
    if (!s.signal.aborted && request === optionReads) error.value = String(e);
  }
});
watch(connector, async (id) => {
  const s = props.scope,
    request = ++targetReads;
  targets.value = [];
  targetIndex.value = -1;
  if (!s || !id) return;
  try {
    const result = await s.client.aiConfig.listOptions({
      kind: 'cloud-targets',
      capabilityContract: contract.value,
      connectorRef: id,
    });
    if (s.signal.aborted || request !== targetReads || result.kind !== 'cloud-targets') return;
    targets.value = result.options;
  } catch (e) {
    if (!s.signal.aborted && request === targetReads) error.value = String(e);
  }
});
async function save(mode: 'machine' | 'manual' | 'review') {
  const s = props.scope,
    record = snapshot.value;
  if (!s || !record || busy.value) return;
  const manager = s.client.aiConfig;
  const overwrite = (input: Parameters<typeof manager.overwrite>[0]) =>
    manager.overwrite(
      record.record
        ? { ...input, record: { action: 'save', configRef: record.record.configRef } }
        : input,
    );
  busy.value = true;
  feedback.value = error.value = '';
  try {
    if (mode === 'machine') {
      const result = await runModelConfigCurrentMachineLocalAction({
        capabilityContracts: contracts,
        capabilities: record.config?.capabilities ?? [],
        revision: record.revision,
        listOptions: (q) => manager.listOptions(q),
        onOverwrite: overwrite,
        isCurrent: () => !s.signal.aborted && snapshot.value === record,
      });
      if (s.signal.aborted) return;
      conflict.value = result.outcome === 'conflict' ? result.draftCapabilities : undefined;
      feedback.value =
        result.outcome === 'conflict'
          ? copy.value.conflictLabel
          : result.outcome === 'no-selection'
            ? copy.value.noSelectionLabel
            : result.outcome === 'no-change'
              ? copy.value.appliedLabel
              : copy.value.committedLabel;
    } else {
      let capabilities = conflict.value;
      if (mode === 'manual') {
        const prior = intent(contract.value);
        const common = {
          capabilityContract: contract.value,
          requiredFeatures: prior?.requiredFeatures ?? [],
          ...(prior?.defaults ? { defaults: runtimeAIConfigStructToJson(prior.defaults) } : {}),
        };
        const target = targets.value[targetIndex.value];
        const next =
          route.value === 'local'
            ? createNimiLocalAIConfigCapabilityIntent(common)
            : createNimiCloudAIConfigCapabilityIntent({
                ...common,
                connectorRef: connector.value,
                implementation: target.implementation,
                providerModelTarget: target.providerModelTarget,
              });
        capabilities = [
          ...(record.config?.capabilities ?? []).filter(
            (i) => i.capabilityContract !== contract.value,
          ),
          next,
        ];
      }
      if (!capabilities) return;
      const result = await overwrite({ capabilities, expectedRevision: record.revision });
      if (s.signal.aborted) return;
      conflict.value = result.outcome === 'conflict' ? capabilities : undefined;
      feedback.value =
        result.outcome === 'conflict' ? copy.value.conflictLabel : copy.value.committedLabel;
    }
    await refresh();
  } catch (e) {
    if (!s.signal.aborted) error.value = String(e);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section v-if="open" class="card models" aria-labelledby="model-heading">
    <div class="heading">
      <h2 id="model-heading">{{ t('Kitchen models', '厨房模型') }}</h2>
      <button class="quiet" @click="emit('close')">{{ t('Back to kitchen', '返回厨房') }}</button>
    </div>
    <p>
      {{
        t(
          'Select the models this kitchen uses to import recipes.',
          '选择厨房导入食谱时使用的模型。',
        )
      }}
    </p>
    <button :disabled="!scope || !snapshot || busy" @click="save('machine')">
      {{ t('Apply this PC’s current models', '应用本机当前模型') }}
    </button>
    <div class="model-tabs">
      <button
        v-for="c in contracts"
        :key="c"
        class="choice"
        :aria-pressed="contract === c"
        @click="contract = c"
      >
        <b>{{ contractName(c) }}</b
        ><small>{{ label(c) }}</small>
      </button>
    </div>
    <fieldset :disabled="!scope || busy || !snapshot">
      <legend>{{ contractName(contract) }}</legend>
      <label
        >{{ t('Model source', '模型来源')
        }}<select v-model="route">
          <option value="local">{{ t('This PC', '本机') }}</option>
          <option value="cloud">{{ t('Cloud connector', '云连接器') }}</option>
        </select></label
      >
      <p v-if="route === 'local'">
        {{
          local.length
            ? local[0].label
            : t(
                'No current local model for this task. Prepare one in Nimi Home.',
                '本机还没有为这项任务选择模型。请先在 Nimi Home 中准备模型。',
              )
        }}
      </p>
      <template v-else
        ><label
          >{{ t('Connector', '连接器')
          }}<select v-model="connector">
            <option value="">{{ t('Choose a connector', '选择连接器') }}</option>
            <option
              v-for="c in connectors"
              :key="c.connectorRef"
              :value="c.connectorRef"
              :disabled="c.state !== 'ready'"
            >
              {{ c.label }}
            </option>
          </select></label
        >
        <label v-if="connector"
          >{{ t('Model', '模型')
          }}<select v-model="targetIndex">
            <option :value="-1">{{ t('Choose a model', '选择模型') }}</option>
            <option
              v-for="(item, i) in targets"
              :key="i"
              :value="i"
              :disabled="item.state !== 'ready'"
            >
              {{ item.label }}
            </option>
          </select></label
        ></template
      >
      <button
        :disabled="route === 'local' ? local[0]?.state !== 'ready' : targetIndex < 0"
        @click="save('manual')"
      >
        {{ t('Save selection', '保存选择') }}
      </button>
    </fieldset>
    <p v-if="feedback" role="status">{{ feedback }}</p>
    <div v-if="conflict">
      <ul>
        <li v-for="item in conflict" :key="item.capabilityContract">
          {{ contractName(item.capabilityContract) }} ·
          {{
            item.route.oneofKind === 'local'
              ? t('This PC', '本机')
              : item.route.oneofKind === 'cloud'
                ? t('Cloud connector', '云连接器')
                : item.route.oneofKind
          }}
        </li>
      </ul>
      <button :disabled="busy || !scope" @click="save('review')">
        {{ t('Apply reviewed changes to latest configuration', '确认将更改应用到最新配置') }}
      </button>
      <button
        class="quiet"
        @click="
          conflict = undefined;
          feedback = '';
        "
      >
        {{ t('Discard changes', '放弃更改') }}
      </button>
    </div>
    <p v-if="error" role="alert">
      {{ error }} <button class="quiet" @click="refresh">{{ t('Retry', '重试') }}</button>
    </p>
  </section>
</template>
