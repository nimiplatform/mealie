<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import { kitchenCall, primaryKitchen } from './kitchen';
import {
  SAMPLE_RECIPE,
  KitchenSessionState,
  buildSampleShoppingList,
  clampServings,
  formatSampleIngredient,
  toggleSampleShoppingItem,
  type KitchenGroceryItem,
  type KitchenLocale,
  type KitchenRecipeDetail,
  type KitchenRecipeRow,
  type KitchenScopeChangeDetail,
  type KitchenShoppingList,
  type KitchenTarget,
  type SampleShoppingItem,
} from './kitchen-state';
import introEn from '../NIMI_APP.md?url&no-inline';
import introZh from '../NIMI_APP.zh.md?url&no-inline';
import icon from '../frontend/public/icons/android-chrome-512x512.png';

const shellAbort = new AbortController();
let detachShell: (() => void) | undefined;

const zh = ref((localStorage.getItem('mealie-language') || navigator.language).startsWith('zh'));
const locale = computed<KitchenLocale>(() => (zh.value ? 'zh' : 'en'));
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

// Guest sample recipe preview state (ephemeral, purely local).
const sampleServings = ref(SAMPLE_RECIPE.baseServings);
const sampleShopping = ref<SampleShoppingItem[]>(
  buildSampleShoppingList(SAMPLE_RECIPE, SAMPLE_RECIPE.baseServings, locale.value),
);
const sampleIngredients = computed(() =>
  SAMPLE_RECIPE.ingredients.map((ingredient) => ({
    id: ingredient.id,
    text: formatSampleIngredient(ingredient, SAMPLE_RECIPE.baseServings, sampleServings.value, locale.value),
  })),
);
const sampleRemainingCount = computed(
  () => sampleShopping.value.filter((item) => !item.checked).length,
);

watch(
  [sampleServings, locale],
  ([servings, lang]) => {
    sampleShopping.value = buildSampleShoppingList(SAMPLE_RECIPE, servings, lang, sampleShopping.value);
  },
);

function adjustSampleServings(delta: number) {
  sampleServings.value = clampServings(sampleServings.value + delta, SAMPLE_RECIPE);
}

function toggleSampleItem(itemId: string) {
  sampleShopping.value = toggleSampleShoppingItem(sampleShopping.value, itemId);
}

function resetSampleShopping() {
  sampleShopping.value = buildSampleShoppingList(SAMPLE_RECIPE, sampleServings.value, locale.value);
}

// Authoritative non-proxied session state machine (avoids Vue Proxy breaking AbortSignal/reference checks).
const session = new KitchenSessionState();

const hasKitchenView = ref(false);
const connected = ref(false);
const restoring = ref(false);
const target = shallowRef<KitchenTarget | null>(null);
const draft = ref('');
const rows = ref<KitchenRecipeRow[]>([]);
const page = ref(1);
const pages = ref(1);
const recipe = ref<KitchenRecipeDetail | null>(null);
const date = ref(new Date().toLocaleDateString('en-CA'));
const meals = ref<string[]>([]);
const lists = ref<KitchenShoppingList[]>([]);
const listId = ref('');
const groceries = ref<KitchenGroceryItem[] | null>(null);
const error = ref('');
const notice = ref('');
const busy = ref(false);

function syncView() {
  hasKitchenView.value = session.hasKitchenView;
  connected.value = session.scope !== null;
  restoring.value = session.restoring;
  target.value = session.target;
  draft.value = session.draft;
  rows.value = [...session.rows];
  page.value = session.page;
  pages.value = session.pages;
  recipe.value = session.recipe;
  meals.value = [...session.meals];
  lists.value = [...session.lists];
  listId.value = session.listId;
  groceries.value = session.groceries ? [...session.groceries] : null;
}

const draftModel = computed({
  get: () => draft.value,
  set: (value: string) => {
    session.setDraft(value);
    draft.value = session.draft;
  },
});

const listIdModel = computed({
  get: () => listId.value,
  set: (value: string) => {
    if (session.listId !== value) {
      session.listId = value;
      session.groceries = null;
      listId.value = value;
      groceries.value = null;
    }
  },
});

watch(date, () => {
  session.meals = [];
  meals.value = [];
});

function can(op: string): boolean {
  return target.value ? session.can(op) : false;
}

function kitchenIssue(e: unknown): string {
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

async function connectKitchen() {
  error.value = '';
  notice.value = '';
  const gate = await requireNimiRuntime({
    feature: t('Connect your PC kitchen', '连接你的 PC 厨房'),
  });
  if (!gate.ok || isNimiConnectionRequiredResult(gate)) return;
  const shell = getNimiShell();
  if (shell && session.scope !== gate.scope) {
    handleStateChange(shell.snapshot);
    return;
  }
  if (session.scope === gate.scope && session.viewKey && !session.restoring) {
    session.restoring = true;
    syncView();
    await restoreKitchen(gate.scope, session.viewKey);
  }
}

async function restoreKitchen(s: NimiAppScope, expectedViewKey: string) {
  try {
    const available = await primaryKitchen(s);
    if (!session.reconcileTarget(s, expectedViewKey, available)) return;
    syncView();

    const targetRef = available.targetRef;
    if (session.can('recipes')) {
      const r = await kitchenCall(s, targetRef, 'recipes', { page: 1 });
      if (!session.matches(s, expectedViewKey, targetRef)) return;
      session.rows = r.items;
      session.pages = r.totalPages;
      session.page = 1;
      syncView();
    }
    if (session.can('lists')) {
      const result = await kitchenCall(s, targetRef, 'lists', {});
      if (!session.matches(s, expectedViewKey, targetRef)) return;
      session.lists = result.lists;
      if (session.listId && !session.lists.some((item) => item.id === session.listId)) {
        session.listId = '';
        session.groceries = null;
      }
      syncView();
    }
    if (session.scope === s) {
      error.value = '';
    }
  } catch (e) {
    const code = e instanceof Error ? e.message : String(e);
    if (!session.failRestore(s, expectedViewKey, code)) return;
    syncView();
    error.value = kitchenIssue(e);
  }
}

async function runWithGate(
  options: { feature: string; action?: 'ai' | 'storage' | 'models' | 'partners'; slotId?: string },
  operation: string | null,
  work: (s: NimiAppScope, activeViewKey: string, targetRef: string | null) => Promise<void>,
) {
  if (busy.value) return;
  const gate = await requireNimiRuntime(options);
  if (!gate.ok || isNimiConnectionRequiredResult(gate)) return;

  const s = gate.scope;
  const activeViewKey = session.viewKey;
  if (!activeViewKey || session.scope !== s) return;

  const currentTargetRef = session.target?.targetRef ?? null;
  if (operation !== null) {
    if (!currentTargetRef || !session.canWrite(s, activeViewKey, currentTargetRef, operation)) {
      return;
    }
  }

  busy.value = true;
  error.value = '';
  notice.value = '';
  try {
    await work(s, activeViewKey, currentTargetRef);
  } catch (e) {
    if (s.signal.aborted || session.scope !== s || session.viewKey !== activeViewKey) return;
    if (e instanceof Error && e.message === 'INTEGRATION_PERMISSION_REQUIRED') {
      if (operation === 'import') {
        session.clearDraft();
        syncView();
      }
      await restoreKitchen(s, activeViewKey);
    }
    if (!s.signal.aborted && session.scope === s && session.viewKey === activeViewKey) {
      error.value = kitchenIssue(e);
    }
  } finally {
    if (session.scope === s && session.viewKey === activeViewKey) {
      busy.value = false;
    }
  }
}

async function refreshPermissions() {
  await runWithGate(
    { feature: t('Refresh kitchen permissions', '刷新厨房权限') },
    null,
    async (s, activeViewKey) => {
      session.restoring = true;
      syncView();
      await restoreKitchen(s, activeViewKey);
    },
  );
}

async function loadPage(n: number) {
  await runWithGate(
    { feature: t('Browse recipes', '浏览食谱') },
    'recipes',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef) return;
      const r = await kitchenCall(s, targetRef, 'recipes', { page: n });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      session.rows = r.items;
      session.pages = r.totalPages;
      session.page = n;
      syncView();
    },
  );
}

async function readRecipe(slug: string) {
  await runWithGate(
    { feature: t('Open recipe', '打开食谱') },
    'recipe',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef) return;
      const detail = await kitchenCall(s, targetRef, 'recipe', { slug });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      session.recipe = detail;
      syncView();
    },
  );
}

async function importSource() {
  if (!session.draft.trim()) return;
  await runWithGate(
    {
      feature: t('Import a family recipe', '导入家传食谱'),
      action: 'ai',
      slotId: 'main',
    },
    'import',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef || !session.canWrite(s, activeViewKey, targetRef, 'import')) return;
      const sourceText = session.draft;
      if (!sourceText.trim()) return;
      const { slug } = await kitchenCall(s, targetRef, 'import', { source: sourceText });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      notice.value = t('Recipe saved to your PC kitchen.', '食谱已保存到 PC 厨房。');
      session.draft = '';
      syncView();
      if (session.can('recipe')) {
        const detail = await kitchenCall(s, targetRef, 'recipe', { slug });
        if (!session.matches(s, activeViewKey, targetRef)) return;
        session.recipe = detail;
        syncView();
      }
      if (session.can('recipes')) {
        const r = await kitchenCall(s, targetRef, 'recipes', { page: 1 });
        if (!session.matches(s, activeViewKey, targetRef)) return;
        session.rows = r.items;
        session.pages = r.totalPages;
        session.page = 1;
        syncView();
      }
    },
  );
}

async function planDinner() {
  const currentRecipeId = session.recipe?.id;
  const selectedDate = date.value;
  if (!currentRecipeId || !selectedDate) return;
  await runWithGate(
    { feature: t('Plan this dinner', '安排晚餐') },
    'plan',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef || !session.canWrite(s, activeViewKey, targetRef, 'plan')) return;
      await kitchenCall(s, targetRef, 'plan', {
        recipeId: currentRecipeId,
        date: selectedDate,
      });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      notice.value = t('Dinner added to your meal plan.', '晚餐已加入饮食计划。');
    },
  );
}

async function showMeals() {
  const selectedDate = date.value;
  if (!selectedDate) return;
  await runWithGate(
    { feature: t('Show meals', '查看餐点') },
    'meals',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef) return;
      const result = await kitchenCall(s, targetRef, 'meals', { date: selectedDate });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      session.meals = result.meals;
      syncView();
      if (!session.meals.length) notice.value = t('No meals planned for that day.', '当天没有安排餐点。');
    },
  );
}

async function showList() {
  const selectedListId = session.listId;
  if (!selectedListId) return;
  await runWithGate(
    { feature: t('Show items', '查看条目') },
    'list',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef) return;
      const result = await kitchenCall(s, targetRef, 'list', { listId: selectedListId });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      session.groceries = result.items;
      syncView();
    },
  );
}

async function shopRecipe() {
  const currentRecipeId = session.recipe?.id;
  const selectedListId = session.listId;
  if (!currentRecipeId || !selectedListId) return;
  await runWithGate(
    { feature: t('Add recipe ingredients', '加入食谱所需食材') },
    'shop',
    async (s, activeViewKey, targetRef) => {
      if (!targetRef || !session.canWrite(s, activeViewKey, targetRef, 'shop')) return;
      await kitchenCall(s, targetRef, 'shop', {
        recipeId: currentRecipeId,
        listId: selectedListId,
      });
      if (!session.matches(s, activeViewKey, targetRef)) return;
      notice.value = t('Ingredients added to your shopping list.', '食材已加入购物清单。');
      if (session.can('list')) {
        const result = await kitchenCall(s, targetRef, 'list', { listId: selectedListId });
        if (!session.matches(s, activeViewKey, targetRef)) return;
        session.groceries = result.items;
        syncView();
      }
    },
  );
}

function handleScopeChange(detail: KitchenScopeChangeDetail, snapshot?: NimiAppSessionSnapshot) {
  const prevScope = session.scope;
  const { shouldRestore, cleared } = session.applyScopeChange(detail, snapshot);
  if (cleared || shouldRestore || prevScope !== session.scope) {
    busy.value = false;
    error.value = '';
    notice.value = '';
  }
  syncView();
  if (shouldRestore && session.scope && session.viewKey) {
    void restoreKitchen(session.scope, session.viewKey);
  }
}

function handleStateChange(snapshot: NimiAppSessionSnapshot) {
  const prevScope = session.scope;
  const { shouldRestore, cleared } = session.applyStateChange(snapshot);
  if (cleared || shouldRestore || prevScope !== session.scope) {
    busy.value = false;
    error.value = '';
    notice.value = '';
  }
  syncView();
  if (shouldRestore && session.scope && session.viewKey) {
    void restoreKitchen(session.scope, session.viewKey);
  }
}

function handleRevoked() {
  session.applyRevoked();
  busy.value = false;
  error.value = '';
  notice.value = '';
  syncView();
}

function hydrateFromShell(shell: NimiShellElement) {
  handleStateChange(shell.snapshot);
}

onMounted(() => {
  void waitForNimiShell({ signal: shellAbort.signal })
    .then((shell) => {
      if (shellAbort.signal.aborted) return;
      hydrateFromShell(shell);
      const onScopeChange = (event: CustomEvent<KitchenScopeChangeDetail>) => {
        handleScopeChange(event.detail, shell.snapshot);
      };
      const onStateChange = (event: CustomEvent<{ readonly snapshot: NimiAppSessionSnapshot }>) => {
        handleStateChange(event.detail.snapshot);
      };
      const onRevoked = () => {
        handleRevoked();
      };
      shell.addEventListener('nimi:scope-change', onScopeChange);
      shell.addEventListener('nimi:state-change', onStateChange);
      shell.addEventListener('nimi:revoked', onRevoked);
      detachShell = () => {
        shell.removeEventListener('nimi:scope-change', onScopeChange);
        shell.removeEventListener('nimi:state-change', onStateChange);
        shell.removeEventListener('nimi:revoked', onRevoked);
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
      </div>
    </div>
  </header>
  <main>
    <template v-if="!hasKitchenView">
      <section class="guest-hero card">
        <div>
          <p class="eyebrow">{{ t('Sample recipe', '示例食谱') }}</p>
          <h1>{{ t('Your kitchen notebook', '你的厨房手记') }}</h1>
          <p>{{ SAMPLE_RECIPE.summary[locale] }}</p>
          <div class="row hero-actions">
            <button type="button" @click="connectKitchen">
              {{ t('Open my PC kitchen', '连接我的 PC 厨房') }}
            </button>
            <a :href="zh ? introZh : introEn" target="_blank" rel="noopener">{{
              t('About Mealie', '了解 Mealie')
            }}</a>
          </div>
        </div>
        <img src="../storefront/hero.webp" alt="" />
      </section>
      <div class="guest-grid">
        <section class="card recipe">
          <div class="heading">
            <h2>{{ SAMPLE_RECIPE.title[locale] }}</h2>
            <div class="servings" role="group" :aria-label="t('Servings', '份量')">
              <button
                class="quiet"
                type="button"
                :disabled="sampleServings <= SAMPLE_RECIPE.minServings"
                :aria-label="t('Decrease servings', '减少份量')"
                @click="adjustSampleServings(-1)"
              >
                −
              </button>
              <span class="servings-count">
                {{ sampleServings }} {{ t(sampleServings === 1 ? 'serving' : 'servings', '人份') }}
              </span>
              <button
                class="quiet"
                type="button"
                :disabled="sampleServings >= SAMPLE_RECIPE.maxServings"
                :aria-label="t('Increase servings', '增加份量')"
                @click="adjustSampleServings(1)"
              >
                +
              </button>
            </div>
          </div>
          <h3>{{ t('Ingredients', '食材') }}</h3>
          <ul>
            <li v-for="item in sampleIngredients" :key="item.id">{{ item.text }}</li>
          </ul>
          <h3>{{ t('Method', '做法') }}</h3>
          <ol>
            <li v-for="(step, i) in SAMPLE_RECIPE.steps[locale]" :key="i">{{ step }}</li>
          </ol>
        </section>
        <section class="card sample-list">
          <div class="heading">
            <h2>{{ t('Shopping list', '购物清单') }}</h2>
            <button class="quiet" type="button" @click="resetSampleShopping">
              {{ t('Reset checks', '重置勾选') }}
            </button>
          </div>
          <p>
            {{
              t(
                `${sampleRemainingCount} of ${sampleShopping.length} ingredients left for ${sampleServings} servings.`,
                `${sampleServings} 人份食材，还差 ${sampleRemainingCount} / ${sampleShopping.length} 项待采购。`,
              )
            }}
          </p>
          <ul class="checklist">
            <li v-for="item in sampleShopping" :key="item.id" :class="{ checked: item.checked }">
              <label class="check-row">
                <input
                  type="checkbox"
                  :checked="item.checked"
                  @change="toggleSampleItem(item.id)"
                />
                <span>{{ item.text }}</span>
              </label>
            </li>
          </ul>
        </section>
      </div>
    </template>
    <template v-else>
      <div>
        <div class="page-title heading">
          <h1>{{ t('My kitchen', '我的厨房') }}</h1>
          <button
            class="quiet"
            type="button"
            :disabled="busy || restoring"
            @click="refreshPermissions"
          >
            {{ t('Refresh kitchen permissions', '刷新厨房权限') }}
          </button>
        </div>
        <p v-if="restoring && !target" role="status">
          {{ t('Loading your PC kitchen…', '正在加载 PC 厨房…') }}
        </p>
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
                  :disabled="!connected || busy || restoring || !can('recipe')"
                  @click="readRecipe(r.slug)"
                >
                  {{ r.name }}
                </button>
              </li>
            </ul>
            <div v-if="pages > 1" class="row">
              <button
                class="quiet"
                type="button"
                :disabled="!connected || busy || restoring || page <= 1"
                @click="loadPage(page - 1)"
              >
                {{ t('Previous', '上一页') }}</button
              >{{ page }} / {{ pages
              }}<button
                class="quiet"
                type="button"
                :disabled="!connected || busy || restoring || page >= pages"
                @click="loadPage(page + 1)"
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
                <button type="button" :disabled="busy || restoring || !date" @click="planDinner">
                  {{ t('Plan this dinner', '安排晚餐') }}
                </button>
              </div>
            </section>
            <section v-if="can('import')" class="card">
              <h2>{{ t('Import a family recipe', '导入家传食谱') }}</h2>
              <label for="draft">{{
                t('Recipe notes, quantities and instructions', '食谱笔记、食材用量和做法')
              }}</label
              ><textarea
                id="draft"
                v-model="draftModel"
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
                :disabled="busy || restoring || !draftModel.trim()"
                @click="importSource"
              >
                {{ t('Import with AI', '用 AI 导入') }}
              </button>
            </section>
            <section v-if="can('meals')" class="card">
              <h2>{{ t('Meal plan', '饮食计划') }}</h2>
              <div class="row">
                <label>{{ t('Day', '日期') }}<input v-model="date" type="date" /></label
                ><button type="button" :disabled="busy || restoring || !date" @click="showMeals">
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
                  }}<select v-model="listIdModel">
                    <option value="">{{ t('Choose a list', '选择清单') }}</option>
                    <option v-for="l in lists" :key="l.id" :value="l.id">
                      {{ l.name || t('Untitled', '未命名') }}
                    </option>
                  </select></label
                >
                <button
                  v-if="can('list')"
                  type="button"
                  :disabled="busy || restoring || !listIdModel"
                  @click="showList"
                >
                  {{ t('Show items', '查看条目') }}
                </button>
                <button
                  v-if="recipe && can('shop')"
                  type="button"
                  :disabled="busy || restoring || !listIdModel"
                  @click="shopRecipe"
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
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice || busy" role="status">
      {{ busy ? t('Working with your PC kitchen…', '正在访问 PC 厨房…') : notice }}
    </p>
  </main>
</template>
