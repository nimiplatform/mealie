import { randomInt } from 'node:crypto';
import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiIntegrationProviderCall } from '@nimiplatform/sdk/app';
import type { Kitchen } from './kitchen.js';

type Integration = NimiElectronAppBusinessServices['integration'];
const id = 'io.github.nimiplatform.mealie.kitchen.v1';
const rules = {
  'kitchen.link': ['Request to use a signed-in Mealie kitchen', 'write', {}],
  'kitchen.recipes': ['List recipes in your kitchen', 'read', { page: 'integer' }],
  'kitchen.recipe': ['Read the ingredients and steps of a recipe', 'read', { slug: 'string' }],
  'kitchen.import': ['Import recipe text using the PC kitchen model', 'write', { source: 'string' }],
  'kitchen.plan': ['Add a recipe to a day in your meal plan', 'write', { recipeId: 'string', date: 'string' }],
  'kitchen.meals': ['Read the meals planned for a day', 'read', { date: 'string' }],
  'kitchen.lists': ['List your household shopping lists', 'read', {}],
  'kitchen.list': ['Read the items on a household shopping list', 'read', { listId: 'string' }],
  'kitchen.shop': ['Add a recipe’s ingredients to a shopping list', 'write', { recipeId: 'string', listId: 'string' }],
} as const;
type Op = keyof typeof rules;
const operations = Object.entries(rules).map(([name, [description, effect, fields]]) => ({ name, description, effect, supportsCancel: true, retryPolicy: 'none',
  inputSchemaJson: JSON.stringify({ type: 'object', properties: Object.fromEntries(Object.entries(fields).map(([k,type]) => [k,{ type }])), required: Object.keys(fields), additionalProperties: false }),
  outputSchemaJson: JSON.stringify({ type: 'object' }),
}));

/** Runtime grants select operations, never a Mealie account. Only an explicit action by a signed-in
 * Mealie user on the PC links that user to the Runtime-derived consumer. No login material is sent
 * in an Integration payload, retained by the provider or shared with a different consumer. */
export class KitchenCompanion {
  private readonly lifetime = new AbortController();
  private target?: string;
  private readonly pending = new Map<string, { code: string; expires: number }>();
  private readonly linked = new Map<string, string>();
  private readonly active = new Map<string, AbortController>();
  constructor(private integration: Integration, private kitchen: Kitchen, private currentToken: () => Promise<string | undefined>) {}
  async serve() {
    this.target = (await this.integration.registerProvider({ integrationId: id, displayName: 'Mealie kitchen on this PC', operations,
      skill: 'Read recipes, plan meals, shop for ingredients and import recipe text. Requires an explicit link to a signed-in kitchen user on the primary PC. Do not replay writes.' })).targetRef;
    try {
      while (!this.lifetime.signal.aborted) {
        const batch = await this.integration.pollProvider({ waitMs: 25000 });
        if (this.lifetime.signal.aborted) break;
        for (const canceled of batch.canceledCallIds) this.active.get(canceled)?.abort();
        for (const call of batch.calls) void this.handle(call).catch(() => { /* Invalidated sessions cannot send a completion. */ });
      }
    } finally { await this.integration.unregisterProvider({ targetRef: this.target }); }
  }
  stop() { this.lifetime.abort(); for (const ac of this.active.values()) ac.abort(); this.pending.clear(); this.linked.clear(); }
  revoke() {
    this.linked.clear(); this.pending.clear();
    for (const ac of this.active.values()) ac.abort('KITCHEN_LINK_REQUIRED');
  }
  async approve(code: string) {
    const request = [...this.pending].find(([, p]) => p.code === code && p.expires > Date.now());
    if (!request) throw new Error('No pending browser request matches that code.');
    const { user } = await this.account(this.lifetime.signal);
    this.lifetime.signal.throwIfAborted();
    if (this.pending.get(request[0]) !== request[1] || request[1].expires <= Date.now()) throw new Error('The link request expired.');
    this.linked.set(request[0], user); this.pending.delete(request[0]);
  }
  private async account(signal: AbortSignal) {
    const token = await this.currentToken();
    if (!token) throw new Error('KITCHEN_LOGIN_REQUIRED');
    const url = '/api/users/self';
    const response = await this.kitchen.request(url, '', new Request('http://localhost' + url, { headers: { authorization: 'Bearer ' + token }, signal }));
    if (!response.ok) throw new Error('KITCHEN_LOGIN_REQUIRED');
    const user = (await response.json()).id;
    if (typeof user !== 'string' || !user) throw new Error('KITCHEN_LOGIN_REQUIRED');
    return { user, token };
  }
  private async dispatch(call: NimiIntegrationProviderCall, signal: AbortSignal) {
    if (!call.consumerRef || !Object.hasOwn(rules, call.operation)) throw new Error('KITCHEN_OPERATION_UNAVAILABLE');
    const op = call.operation as Op, data = JSON.parse(call.inputJson), fields = rules[op][2];
    if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== Object.keys(fields).length || Object.entries(fields).some(([k, t]) => typeof data[k] !== (t === 'integer' ? 'number' : 'string'))) throw new Error('KITCHEN_INVALID_INPUT');
    const owner = call.consumerRef;
    if (op === 'kitchen.link') {
      if (this.linked.has(owner)) {
        const { user } = await this.account(signal);
        if (this.linked.get(owner) === user) return { linked: true };
        this.linked.delete(owner);
      }
      for (const [key, p] of this.pending) if (p.expires <= Date.now()) this.pending.delete(key);
      let p = this.pending.get(owner);
      if (!p) {
        if (this.pending.size >= 8) throw new Error('KITCHEN_LINK_BUSY');
        const code = String(randomInt(100000, 1000000));
        if ([...this.pending.values()].some(r => r.code === code)) throw new Error('KITCHEN_LINK_BUSY');
        p = { code, expires: Date.now() + 5 * 60_000 }; this.pending.set(owner, p);
      }
      return { linked: false, code: p.code };
    }
    if (!this.linked.has(owner)) throw new Error('KITCHEN_LINK_REQUIRED');
    const { user, token } = await this.account(signal);
    if (this.linked.get(owner) !== user) { this.linked.delete(owner); throw new Error('KITCHEN_LINK_REQUIRED'); }
    signal.throwIfAborted();
    const uuid = (s: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(s);
    if (('recipeId' in data && !uuid(data.recipeId)) || ('listId' in data && !uuid(data.listId)) || ('date' in data && !/^\d{4}-\d{2}-\d{2}$/.test(data.date))) throw new Error('KITCHEN_INVALID_INPUT');
    const api = async (pathname: string, query = '', body?: BodyInit, json = false) => {
      const response = await this.kitchen.request(pathname, query, new Request('http://localhost' + pathname, { method: body ? 'POST' : 'GET', signal, body,
        headers: { authorization: 'Bearer ' + token, ...(json ? { 'content-type': 'application/json' } : {}) } }));
      if (!response.ok) throw new Error(`KITCHEN_REQUEST_${response.status}`);
      return response.json();
    };
    switch (op) {
      case 'kitchen.recipes': {
        if (!Number.isSafeInteger(data.page) || data.page < 1) throw new Error('KITCHEN_INVALID_INPUT');
        const { items, totalPages } = await api('/api/recipes', `?page=${data.page}&perPage=24&orderBy=name&orderDirection=asc`);
        return { items: items.map((r: { id: string; slug: string; name: string }) => ({ id: r.id, slug: r.slug, name: r.name })), totalPages };
      }
      case 'kitchen.recipe': {
        if (!/^[\p{L}\p{N}_-]{1,255}$/u.test(data.slug)) throw new Error('KITCHEN_INVALID_INPUT');
        const r = await api('/api/recipes/' + encodeURIComponent(data.slug));
        return { id: r.id, name: r.name, ingredients: r.recipeIngredient.map((i: { display: string }) => i.display), steps: r.recipeInstructions.map((i: { text: string }) => i.text) };
      }
      case 'kitchen.import': {
        if (!data.source.trim() || data.source.length > 48000) throw new Error('KITCHEN_INVALID_INPUT');
        const form = new FormData(); form.set('content', data.source); return { slug: await api('/api/recipes/create/ai', '', form) };
      }
      case 'kitchen.plan': return { id: (await api('/api/households/mealplans', '', JSON.stringify({ recipeId: data.recipeId, date: data.date, entryType: 'dinner' }), true)).id };
      case 'kitchen.meals': return { meals: (await api('/api/households/mealplans', `?start_date=${data.date}&end_date=${data.date}`)).items.map((m: { title: string; recipe?: { name: string } }) => m.recipe?.name || m.title) };
      case 'kitchen.lists': return { lists: (await api('/api/households/shopping/lists', '?perPage=-1')).items.map((l: { id: string; name: string }) => ({ id: l.id, name: l.name })) };
      case 'kitchen.list': {
        const items = (await api(`/api/households/shopping/lists/${data.listId}`)).listItems;
        return { items: items.map((i: { display: string; checked: boolean }) => ({ text: i.display, checked: i.checked })) };
      }
      case 'kitchen.shop': return { name: (await api(`/api/households/shopping/lists/${data.listId}/recipe`, '', JSON.stringify([{ recipeId: data.recipeId, recipeIncrementQuantity: 1 }]), true)).name };
    }
  }
  private async handle(call: NimiIntegrationProviderCall) {
    const ac = new AbortController(); this.active.set(call.callId, ac);
    try {
      let resultJson = '', errorCode = '';
      try { resultJson = JSON.stringify(await this.dispatch(call, ac.signal)); }
      catch (e) { errorCode = e instanceof Error && /^KITCHEN_[A-Z0-9_]+$/.test(e.message) ? e.message : 'KITCHEN_REQUEST_FAILED'; }
      if (ac.signal.reason === 'KITCHEN_LINK_REQUIRED') {
        // Local unlink is not a Runtime cancellation. Settle the accepted call without its data.
        resultJson = ''; errorCode = 'KITCHEN_LINK_REQUIRED';
      } else if (ac.signal.aborted) return;
      await this.integration.completeProvider({ callId: call.callId, resultJson, errorCode });
    } finally { this.active.delete(call.callId); }
  }
}
