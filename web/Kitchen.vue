<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import { kitchenCall, primaryKitchen } from './kitchen';
import introEn from '../NIMI_APP.md?url&no-inline';
import introZh from '../NIMI_APP.zh.md?url&no-inline';
import icon from '../frontend/public/icons/android-chrome-512x512.png';

const shellRef = shallowRef<NimiShellElement | null>(null);
const state = shallowRef<NimiAppSessionSnapshot | null>(null);
const modelReady = ref(false);
const shellAbort = new AbortController();
let detachShell: (() => void) | undefined;

const scope = computed(() => state.value?.webView?.scope ?? (state.value?.runtime.status === 'connected' ? state.value.runtime.scope : null));
const viewKey = computed(() => state.value?.webView?.viewKey ?? (state.value?.runtime.status === 'connected' ? state.value.runtime.scope.viewKey : null));
const identity = computed(() =>
  state.value?.identity.status === 'signed-in' ? state.value.identity.viewKey : null,
);

const zh = ref((localStorage.getItem('mealie-language') || navigator.language).startsWith('zh'));
const t = (en: string, cn: string) => (zh.value ? cn : en);
watch(
  zh,
  (value) => {
    document.documentElement.lang = value ? 'zh' : 'en';
  },
  { immediate: true },
);
function changeLanguage() {
  zh.value = !zh.value;
  localStorage.setItem('mealie-language', zh.value ? 'zh' : 'en');
}

const retryAvailable = computed(() =>
  ['disconnected', 'unavailable'].includes(state.value?.runtime.status ?? 'disconnected'),
);
const runtimeLabel = computed(() => {
  switch (state.value?.runtime.status) {
    case 'connected':
      return t('PC connected', '已连接 PC');
    case 'recovering':
      return t('Reconnecting…', '正在重新连接…');
    case 'connecting':
      return t('Connecting…', '正在连接…');
    default:
      return t('PC disconnected', 'PC 已断开');
  }
});

function syncModelReady(shell: NimiShellElement | null) {
  const slot = shell?.getSlotState('main');
  modelReady.value = Boolean(
    slot && ['local-configured', 'cloud-configured', 'external-configured'].includes(slot.posture),
  );
}

function openModelChooser(slotId = 'main') {
  shellRef.value?.openModelDrawer(slotId);
}

function reconnectPc() {
  void shellRef.value?.session?.connectRuntime();
}

const target = shallowRef<Awaited<ReturnType<typeof primaryKitchen>> | null>(null);
const draft = ref(''),
  error = ref(''),
  notice = ref(''),
  busy = ref(false);
const rows = ref<{ id: string; name: string; slug: string }[]>([]),
  page = ref(1),
  pages = ref(1);
const recipe = ref<{ id: string; name: string; ingredients: string[]; steps: string[] } | null>(
  null,
);
const date = ref(new Date().toLocaleDateString('en-CA')),
  meals = ref<string[]>([]);
const lists = ref<{ id: string; name: string | null }[]>([]),
  listId = ref('');
const groceries = ref<{ text: string; checked: boolean }[] | null>(null);

function kitchenIssue(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  if (message === 'INTEGRATION_PERMISSION_REQUIRED')
    return t(
      'Home no longer allows this operation. Your other kitchen permissions still apply.',
      'Home 已收回此操作的权限。其他已授权的厨房操作仍可使用。',
    );
  if (message === 'KITCHEN_PROVIDER_UNAVAILABLE')
    return t(
      'Open Mealie on the PC and allow this Web app to use your kitchen in Home’s integrations.',
      '请在 PC 上打开 Mealie，然后在 Nimi Home 的集成权限中允许此网页访问厨房。',
    );
  if (message === 'KITCHEN_MULTIPLE_PROVIDERS')
    return t('Choose one primary Mealie kitchen in Home.', '请在 Nimi Home 中选择一个主厨房。');
  return message;
}

function forgetKitchen() {
  target.value = null;
  rows.value = [];
  recipe.value = null;
  page.value = 1;
  pages.value = 1;
  meals.value = [];
  lists.value = [];
  listId.value = '';
  groceries.value = null;
}

watch(
  viewKey,
  (key, old) => {
    if (key !== old) {
      forgetKitchen();
      draft.value = '';
      notice.value = '';
      error.value = '';
      syncModelReady(shellRef.value);
    }
  },
  { flush: 'sync' },
);

// Re-read the current target and grants on reconnect; only reads are replayed.
watch(
  scope,
  (s) => {
    busy.value = false;
    error.value = '';
    notice.value = '';
    if (s) void restoreKitchen(s);
  },
  { flush: 'post', immediate: true },
);

watch(
  listId,
  () => {
    groceries.value = null;
  },
  { flush: 'sync' },
);
watch(date, () => {
  meals.value = [];
});

function can(op: string) {
  return target.value?.permittedOperations.includes('kitchen.' + op);
}

async function run(action: (s: NimiAppScope) => Promise<void>) {
  const s = scope.value;
  if (!s || busy.value) return;
  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    await action(s);
  } catch (e) {
    if (s.signal.aborted) return;
    if (e instanceof Error && e.message === 'INTEGRATION_PERMISSION_REQUIRED') await restoreKitchen(s);
    if (!s.signal.aborted) error.value = kitchenIssue(e);
  } finally {
    if (s === scope.value) busy.value = false;
  }
}

async function load(s: NimiAppScope, n: number) {
  const r = await kitchenCall(s, target.value!.targetRef, 'recipes', { page: n });
  rows.value = r.items;
  pages.value = r.totalPages;
  page.value = n;
}

async function restoreKitchen(s: NimiAppScope) {
  try {
    const available = await primaryKitchen(s);
    if (s.signal.aborted) return;
    forgetKitchen();
    target.value = available;
    if (can('recipes')) await load(s, 1);
    if (can('lists')) lists.value = (await kitchenCall(s, available.targetRef, 'lists', {})).lists;
  } catch (e) {
    if (s.signal.aborted) return;
    forgetKitchen();
    error.value = kitchenIssue(e);
  }
}

async function read(s: NimiAppScope, slug: string) {
  recipe.value = await kitchenCall(s, target.value!.targetRef, 'recipe', { slug });
}

async function importSource(s: NimiAppScope) {
  const { slug } = await kitchenCall(s, target.value!.targetRef, 'import', { source: draft.value });
  notice.value = t('Recipe saved to your PC kitchen.', '食谱已保存到 PC 厨房。');
  draft.value = '';
  if (can('recipe')) await read(s, slug);
  if (can('recipes')) await load(s, 1);
}

async function plan(s: NimiAppScope) {
  await kitchenCall(s, target.value!.targetRef, 'plan', {
    recipeId: recipe.value!.id,
    date: date.value,
  });
  notice.value = t('Dinner added to your meal plan.', '晚餐已加入饮食计划。');
}

async function showMeals(s: NimiAppScope) {
  meals.value = (
    await kitchenCall(s, target.value!.targetRef, 'meals', { date: date.value })
  ).meals;
  if (!meals.value.length) notice.value = t('No meals planned for that day.', '当天没有安排餐点。');
}

async function showList(s: NimiAppScope) {
  groceries.value = (
    await kitchenCall(s, target.value!.targetRef, 'list', { listId: listId.value })
  ).items;
}

async function shop(s: NimiAppScope) {
  await kitchenCall(s, target.value!.targetRef, 'shop', {
    recipeId: recipe.value!.id,
    listId: listId.value,
  });
  notice.value = t('Ingredients added to your shopping list.', '食材已加入购物清单。');
  if (can('list')) await showList(s);
}

onMounted(() => {
  void waitForNimiShell({ signal: shellAbort.signal })
    .then((shell) => {
      if (shellAbort.signal.aborted) return;
      shellRef.value = shell;
      const sync = () => {
        state.value = shell.snapshot;
        syncModelReady(shell);
      };
      const onSlotChange = () => syncModelReady(shell);
      sync();
      shell.addEventListener('nimi:scope-change', sync);
      shell.addEventListener('nimi:state-change', sync);
      shell.addEventListener('nimi:slot-change', onSlotChange);
      detachShell = () => {
        shell.removeEventListener('nimi:scope-change', sync);
        shell.removeEventListener('nimi:state-change', sync);
        shell.removeEventListener('nimi:slot-change', onSlotChange);
      };
    })
    .catch((e: unknown) => {
      if (!shellAbort.signal.aborted) error.value = kitchenIssue(e);
    });
});

onUnmounted(() => {
  shellAbort.abort();
  detachShell?.();
});
</script>
<template>
  <header class="top">
    <div class="nav">
      <a class="brand" href="/" @click.prevent
        ><img :src="icon" alt="" width="38" height="38" /><strong>Mealie</strong></a
      >
      <div class="tools">
        <button class="quiet" type="button" @click="changeLanguage">{{ zh ? 'English' : '中文' }}</button>
        <nimi-model-pill slot-id="main"></nimi-model-pill>
        <nimi-model-pill slot-id="transcribe"></nimi-model-pill>
        <nimi-status-pill variant="compact" align="end"></nimi-status-pill>
      </div>
    </div>
  </header>
  <main>
    <section v-if="!identity" class="welcome card">
      <div>
        <h1>{{ t('Your kitchen notebook', '你的厨房手记') }}</h1>
        <p>
          {{
            t(
              'Open the recipes, dinner plans and shopping lists in your PC kitchen. Import family recipe notes with the model you choose.',
              '打开 PC 厨房里的食谱、餐单与购物清单，也能用自己选的模型整理家传食谱。',
            )
          }}
        </p>
        <a :href="zh ? introZh : introEn" target="_blank" rel="noopener">{{
          t('About Mealie', '了解 Mealie')
        }}</a>
      </div>
      <img src="../storefront/hero.webp" alt="" />
    </section>
    <template v-else>
      <section v-if="!scope" class="connection" role="status">
        <b>{{ runtimeLabel }}</b>
        <p>
          {{
            t(
              'Keep Mealie open on your PC. You can edit your notes while reconnecting. Check your kitchen before repeating an interrupted import.',
              '请保持 PC 上的 Mealie 打开。重新连接时仍可编辑笔记；若导入中断，请先查看厨房里的食谱。',
            )
          }}
        </p>
        <button v-if="retryAvailable" type="button" @click="reconnectPc">
          {{ t('Reconnect PC', '重新连接 PC') }}
        </button>
      </section>
      <div>
        <div class="page-title">
          <h1>{{ t('My kitchen', '我的厨房') }}</h1>
        </div>
        <button v-if="scope" class="quiet" type="button" :disabled="busy" @click="run(restoreKitchen)">
          {{ t('Refresh kitchen permissions', '刷新厨房权限') }}
        </button>
        <div v-if="target" class="workspace">
          <section v-if="can('recipes')" class="card library">
            <h2>{{ t('Recipe box', '食谱集') }}</h2>
            <p v-if="!rows.length">{{ t('No recipes on this page.', '此页暂无食谱。') }}</p>
            <ul class="recipe-list">
              <li v-for="r in rows" :key="r.id">
                <button
                  class="link"
                  type="button"
                  :aria-pressed="recipe?.id === r.id"
                  :disabled="!scope || busy || !can('recipe')"
                  @click="run((s) => read(s, r.slug))"
                >
                  {{ r.name }}
                </button>
              </li>
            </ul>
            <div v-if="pages > 1" class="row">
              <button
                class="quiet"
                type="button"
                :disabled="!scope || busy || page <= 1"
                @click="run((s) => load(s, page - 1))"
              >
                {{ t('Previous', '上一页') }}</button
              >{{ page }} / {{ pages
              }}<button
                class="quiet"
                type="button"
                :disabled="!scope || busy || page >= pages"
                @click="run((s) => load(s, page + 1))"
              >
                {{ t('Next', '下一页') }}
              </button>
            </div>
          </section>
          <div class="content">
            <section v-if="recipe" class="card recipe">
              <h2>{{ recipe.name }}</h2>
              <h3>{{ t('Ingredients', '食材') }}</h3>
              <ul>
                <li v-for="(v, i) in recipe.ingredients" :key="i">{{ v }}</li>
              </ul>
              <h3>{{ t('Method', '做法') }}</h3>
              <ol>
                <li v-for="(v, i) in recipe.steps" :key="i">{{ v }}</li>
              </ol>
              <div v-if="can('plan')" class="row">
                <label
                  >{{ t('Dinner date', '晚餐日期') }}<input v-model="date" type="date"
                /></label>
                <button type="button" :disabled="!scope || busy || !date" @click="run(plan)">
                  {{ t('Plan this dinner', '安排晚餐') }}
                </button>
              </div>
            </section>
            <section v-if="can('import')" class="card">
              <h2>{{ t('Import a family recipe', '导入家传食谱') }}</h2>
              <label for="draft">{{
                t('Recipe notes, quantities and instructions', '食谱笔记、食材用量和做法')
              }}</label><textarea
                id="draft"
                v-model="draft"
                :disabled="busy"
                rows="4"
                maxlength="48000"
              ></textarea>
              <p>
                {{
                  t(
                    'Your selected model structures these notes and saves a recipe to your PC kitchen.',
                    '所选模型会将笔记整理成食谱，并存入 PC 厨房。',
                  )
                }}
              </p>
              <button
                type="button"
                :disabled="!scope || busy || !draft.trim() || !modelReady"
                @click="run(importSource)"
              >
                {{ t('Import with AI', '用 AI 导入') }}
              </button>
              <button v-if="!modelReady" class="quiet" type="button" @click="openModelChooser('main')">
                {{ t('Choose a ready text model', '选择就绪的文本模型') }}
              </button>
            </section>
            <section v-if="can('meals')" class="card">
              <h2>{{ t('Meal plan', '饮食计划') }}</h2>
              <div class="row">
                <label>{{ t('Day', '日期') }}<input v-model="date" type="date" /></label
                ><button type="button" :disabled="!scope || busy || !date" @click="run(showMeals)">
                  {{ t('Show meals', '查看餐点') }}
                </button>
              </div>
              <ul>
                <li v-for="(m, i) in meals" :key="i">{{ m }}</li>
              </ul>
            </section>
            <section v-if="can('lists')" class="card">
              <h2>{{ t('Shopping list', '购物清单') }}</h2>
              <p v-if="!lists.length">
                {{
                  t(
                    'Create a shopping list in your PC kitchen first.',
                    '请先在 PC 厨房创建购物清单。',
                  )
                }}
              </p>
              <template v-else
                ><label
                  >{{ t('Household list', '家庭清单')
                  }}<select v-model="listId">
                    <option value="">{{ t('Choose a list', '选择清单') }}</option>
                    <option v-for="l in lists" :key="l.id" :value="l.id">
                      {{ l.name || t('Untitled', '未命名') }}
                    </option>
                  </select></label
                >
                <button
                  v-if="can('list')"
                  type="button"
                  :disabled="!scope || busy || !listId"
                  @click="run(showList)"
                >
                  {{ t('Show items', '查看条目') }}
                </button>
                <button
                  v-if="recipe && can('shop')"
                  type="button"
                  :disabled="!scope || busy || !listId"
                  @click="run(shop)"
                >
                  {{ t('Add recipe ingredients', '加入食谱所需食材') }}
                </button>
                <p v-if="groceries?.length === 0">{{ t('This list is empty.', '清单为空。') }}</p>
                <ul>
                  <li v-for="(g, i) in groceries" :key="i">
                    {{ g.text }} {{ g.checked ? t('(checked off)', '（已购）') : '' }}
                  </li>
                </ul></template
              >
            </section>
          </div>
        </div>
      </div>
    </template>
    <p v-if="state?.issue && state.runtime.status !== 'recovering'" role="alert">
      {{ state.issue.message }}
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice || busy" role="status">
      {{ busy ? t('Working with your PC kitchen…', '正在访问 PC 厨房…') : notice }}
    </p>
  </main>
</template>
