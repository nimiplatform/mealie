<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { NimiAppSession, NimiAppScope } from '@nimiplatform/kit/core/app-session';
import { kitchenCall, primaryKitchen } from './kitchen';
import icon from '../frontend/public/icons/android-chrome-512x512.png';

const { session } = defineProps<{ session: NimiAppSession }>();
const state = shallowRef(session.getSnapshot());
onUnmounted(session.subscribe(() => { state.value = session.getSnapshot(); }));
const scope = computed(() => state.value.runtime.status === 'connected' ? state.value.runtime.scope : null);
const identity = computed(() => state.value.identity.status === 'signed-in' ? state.value.identity.viewKey : null);
const target = shallowRef<Awaited<ReturnType<typeof primaryKitchen>> | null>(null);
const code = ref(''), linked = ref(false), draft = ref(''), error = ref(''), notice = ref(''), busy = ref(false);
const rows = ref<{id: string; name: string; slug: string}[]>([]), page = ref(1), pages = ref(1);
const recipe = ref<{id: string; name: string; ingredients: string[]; steps: string[]} | null>(null);
const date = ref(new Date().toLocaleDateString('en-CA')), meals = ref<string[]>([]);
const lists = ref<{id: string; name: string | null}[]>([]), listId = ref('');
const groceries = ref<{text: string; checked: boolean}[] | null>(null);
function forgetKitchen() {
  linked.value = false; target.value = null; code.value = ''; rows.value = []; recipe.value = null;
  page.value = 1; pages.value = 1; meals.value = []; lists.value = []; listId.value = ''; groceries.value = null;
}
watch(scope, () => { forgetKitchen(); busy.value = false; error.value = ''; notice.value = ''; }, { flush: 'sync' });
watch(identity, () => { forgetKitchen(); draft.value = ''; notice.value = ''; error.value = ''; }, { flush: 'sync' });
watch(listId, () => { groceries.value = null; }, { flush: 'sync' });
watch(date, () => { meals.value = []; });
function can(op: string) { return linked.value && target.value?.permittedOperations.includes('kitchen.' + op); }
async function run(action: (s: NimiAppScope) => Promise<void>) {
  const s = scope.value; if (!s || busy.value) return;
  busy.value = true; error.value = ''; notice.value = '';
  try { await action(s); }
  catch (e) {
    if (s.signal.aborted) return;
    const message = e instanceof Error ? e.message : String(e);
    if (message === 'KITCHEN_LINK_REQUIRED' || message === 'KITCHEN_LOGIN_REQUIRED') {
      forgetKitchen(); error.value = 'Open the kitchen on your PC, sign in and request a new link.';
    } else { error.value = message; }
  } finally { if (s === scope.value) busy.value = false; }
}
async function load(s: NimiAppScope, n: number) {
  const r = await kitchenCall(s, target.value!.targetRef, 'recipes', { page: n });
  rows.value = r.items; pages.value = r.totalPages; page.value = n;
}
async function link(s: NimiAppScope) {
  target.value = await primaryKitchen(s);
  const r = await kitchenCall(s, target.value.targetRef, 'link', {});
  if (!r.linked) { code.value = r.code; return; }
  code.value = ''; linked.value = true;
  if (can('recipes')) await load(s, 1);
  if (can('lists')) lists.value = (await kitchenCall(s, target.value!.targetRef, 'lists', {})).lists;
}
async function read(s: NimiAppScope, slug: string) { recipe.value = await kitchenCall(s, target.value!.targetRef, 'recipe', { slug }); }
async function importSource(s: NimiAppScope) {
  const { slug } = await kitchenCall(s, target.value!.targetRef, 'import', { source: draft.value });
  notice.value = 'Saved to your PC kitchen.'; draft.value = '';
  if (can('recipe')) await read(s, slug);
  if (can('recipes')) await load(s, 1);
}
async function plan(s: NimiAppScope) {
  await kitchenCall(s, target.value!.targetRef, 'plan', { recipeId: recipe.value!.id, date: date.value });
  notice.value = 'Dinner added to your meal plan.';
}
async function showMeals(s: NimiAppScope) {
  meals.value = (await kitchenCall(s, target.value!.targetRef, 'meals', { date: date.value })).meals;
  if (!meals.value.length) notice.value = 'No meals planned for that day.';
}
async function showList(s: NimiAppScope) {
  groceries.value = (await kitchenCall(s, target.value!.targetRef, 'list', { listId: listId.value })).items;
}
async function shop(s: NimiAppScope) {
  await kitchenCall(s, target.value!.targetRef, 'shop', { recipeId: recipe.value!.id, listId: listId.value });
  notice.value = 'Ingredients added to your shopping list.';
  if (can('list')) await showList(s);
}
</script>
<template>
  <header><img :src="icon" alt="" width="48" height="48"><div><strong>Mealie</strong><small>Kitchen companion</small></div><span>PC · {{ state.runtime.status }}</span></header>
  <main>
    <h1>Your kitchen</h1>
    <section v-if="!identity"><h2>Open your kitchen on this device</h2><p>Sign in to Nimi. Your recipes and meal plans stay on your primary PC.</p><button v-if="session.account.kind === 'app-session'" @click="session.account.signIn()">Sign in to Nimi</button></section>
    <section v-else-if="!scope"><h2>Connect to your primary PC</h2><p>Keep Mealie open on the PC. If an import or shopping update was interrupted, check the kitchen before trying again.</p><button @click="session.connectRuntime()">Connect PC</button></section>
    <section v-else-if="!linked"><h2>Link your Mealie account</h2><p>Sign in to the kitchen on your PC. In Home, grant this Web source the kitchen operations you want to use.</p><p v-if="code">In the kitchen header choose <b>Link browser</b> and enter <strong>{{ code }}</strong>. This code expires in five minutes.</p><button :disabled="busy" @click="run(link)">{{ code ? 'Check approval' : 'Request kitchen link' }}</button></section>
    <p role="alert" v-if="state.issue">{{ state.issue.message }} {{ state.issue.actionHint }}</p><p role="alert" v-if="error">{{ error }}</p><p role="status" v-if="notice || busy">{{ busy ? 'Working with your PC kitchen…' : notice }}</p>
    <template v-if="linked">
      <section v-if="can('recipes')"><h2>Recipe box</h2><p v-if="!rows.length">No recipes on this page.</p><ul><li v-for="r in rows" :key="r.id"><button class="link" :disabled="busy || !can('recipe')" @click="run(s => read(s, r.slug))">{{ r.name }}</button></li></ul><button :disabled="busy || page <= 1" @click="run(s => load(s, page - 1))">Previous</button> <button :disabled="busy || page >= pages" @click="run(s => load(s, page + 1))">Next</button></section>
      <section v-if="can('import')"><h2>Import a family recipe</h2><label for="draft">Paste recipe notes, quantities and instructions</label><textarea id="draft" v-model="draft" :disabled="busy" rows="5" maxlength="48000"></textarea><p>Your PC’s configured text model will structure this source and save it as a recipe.</p><button :disabled="busy || !draft.trim()" @click="run(importSource)">Import with AI</button></section>
      <section v-if="recipe"><h2>{{ recipe.name }}</h2><ul><li v-for="(v,i) in recipe.ingredients" :key="i">{{ v }}</li></ul><ol><li v-for="(v,i) in recipe.steps" :key="i">{{ v }}</li></ol><div v-if="can('plan')"><label>Dinner date <input v-model="date" type="date" :disabled="busy"></label> <button :disabled="busy || !date" @click="run(plan)">Plan this dinner</button></div></section>
      <section v-if="can('meals')"><h2>Meal plan</h2><label>Day <input v-model="date" type="date" :disabled="busy"></label> <button :disabled="busy || !date" @click="run(showMeals)">Show meals</button><ul><li v-for="(m,i) in meals" :key="i">{{ m }}</li></ul></section>
      <section v-if="can('lists')"><h2>Shopping list</h2><p v-if="!lists.length">Create a shopping list in the PC kitchen first.</p><template v-else><label>Household list <select v-model="listId" :disabled="busy"><option value="">Choose a list</option><option v-for="l in lists" :key="l.id" :value="l.id">{{ l.name || 'Untitled list' }}</option></select></label> <button v-if="can('list')" :disabled="busy || !listId" @click="run(showList)">Show items</button><p v-if="recipe && can('shop')"><button :disabled="busy || !listId" @click="run(shop)">Add ingredients for {{ recipe.name }}</button></p><p v-if="groceries?.length === 0">This list is empty.</p><ul><li v-for="(g,i) in groceries" :key="i">{{ g.text }} <small v-if="g.checked">(checked off)</small></li></ul></template></section>
      <p>Missing a task? Review this source’s allowed kitchen operations in Home, then disconnect and reconnect.</p>
    </template>
    <footer v-if="identity"><button v-if="scope" @click="session.disconnectRuntime()">Disconnect PC</button> <button v-if="session.account.kind === 'app-session'" @click="session.account.signOut()">Sign out</button></footer>
  </main>
</template>
<style>html{font:16px/1.5 system-ui,sans-serif;color:#382a20;background:#faf7f1}body{margin:0}header{display:flex;align-items:center;gap:.8rem;background:#763a13;color:white;padding:.8rem max(1rem,calc((100vw - 54rem)/2))}header strong{font-size:1.45rem}header small{display:block}header span{margin-left:auto}main{max-width:54rem;padding:1rem;margin:auto}section{background:white;border:1px solid #dbcdbb;border-radius:.7rem;padding:1.3rem;margin:1rem 0}h1,h2{line-height:1.2}h2{margin-top:0}button,input,textarea,select{font:inherit}button{padding:.35rem .8rem;border:1px solid #87532d;border-radius:.4rem;background:#75421d;color:white;cursor:pointer}button:disabled{opacity:.55;cursor:default}.link{background:transparent;color:#733c11;border:0;text-align:left}textarea{display:block;box-sizing:border-box;width:100%;padding:.7rem}input,select{padding:.3rem}li{margin:.25rem 0}footer{padding-bottom:2rem}[role=alert]{color:#932d24}</style>
