import assert from 'node:assert/strict';
import test from 'node:test';
import { KitchenCompanion } from '../../dist-electron/companion.js';
import { kitchenCall, primaryKitchen } from '../../web/kitchen.ts';
import { kitchenWorkspace } from '../../dist-electron/kitchen.js';
import { createHash } from 'node:crypto';

// Drive the provider through its public poll/completion protocol, never through dispatch().
async function kitchenFixture(t) {
  let next = Promise.withResolvers(), polled = Promise.withResolvers(), nextId = 0;
  const replies = new Map(), reads = [];
  const api = {
    async registerProvider({ operations }) {
      // Runtime App providers accept bounded handlers with no operation-level cancellation or retries.
      assert.deepEqual(operations.map(op => op.name).sort(), ['import','list','lists','meals','plan','recipe','recipes','shop'].map(op => 'kitchen.' + op));
      for (const operation of operations) {
        assert.equal(operation.supportsCancel, false, operation.name);
        assert.equal(operation.retryPolicy, 'none', operation.name);
      }
      return { targetRef: 'primary' };
    },
    async pollProvider() { polled.resolve(); const batch = await next.promise; next = Promise.withResolvers(); return batch; },
    async completeProvider(result) { replies.get(result.callId).resolve(result); },
    async unregisterProvider() {},
  };
  const kitchen = {
    async request(path, query, req) {
      req.signal.throwIfAborted();
      assert.equal(req.headers.has('authorization'), false);
      reads.push(path);
      if (path.startsWith('/api/households/shopping/lists/')) return Response.json({ listItems: [{ checked: false, display: '2 limes' }] });
      assert.fail('Unexpected kitchen request: ' + path);
    },
  };
  const pc = new KitchenCompanion(api, kitchen);
  const serving = pc.serve();
  await polled.promise;
  t.after(async () => { pc.stop(); next.resolve({ calls: [], canceledCallIds: [] }); await serving; });
  async function send(consumerRef, operation, input = {}, targetRef = 'primary') {
    const callId = String(++nextId), reply = Promise.withResolvers(); replies.set(callId, reply);
    next.resolve({ calls: [{ consumerRef, targetRef, operation: 'kitchen.' + operation, callId, inputJson: JSON.stringify(input) }], canceledCallIds: [] });
    const { errorCode, resultJson } = await reply.promise;
    return errorCode || JSON.parse(resultJson);
  }
  return { pc, send, reads, kitchen };
}
const listId = '00000001-0000-4000-8000-000000000001';

test('an admitted operation uses the scoped kitchen directly', async t => {
  const { send, reads } = await kitchenFixture(t);
  assert.deepEqual(await send('web', 'list', { listId }), { items: [{ text: '2 limes', checked: false }] });
  assert.equal(await send('web', 'link'), 'KITCHEN_OPERATION_UNAVAILABLE');
  assert.equal(await send('', 'list', { listId }), 'KITCHEN_OPERATION_UNAVAILABLE');
  assert.equal(await send('web', 'list', { listId }, 'previous-kitchen'), 'KITCHEN_OPERATION_UNAVAILABLE');
  assert.equal(reads.length, 1);
});

test('a failed poll cancels a write waiting for kitchen startup before unregistering', async () => {
  const ready = Promise.withResolvers(), writes = [], replies = [];
  let request, abortedAtUnregister, polls = 0;
  const kitchen = {
    async request(path, query, req) {
      request = req;
      await ready.promise;
      req.signal.throwIfAborted();
      writes.push(path);
      return Response.json({ id: 'plan' });
    },
  };
  const pc = new KitchenCompanion({
    async registerProvider() { return { targetRef: 'primary' }; },
    async pollProvider() {
      if (++polls > 1) throw new Error('poll interrupted');
      return {
        calls: [{ callId: 'plan', targetRef: 'primary', consumerRef: 'web', operation: 'kitchen.plan',
          inputJson: JSON.stringify({ recipeId: listId, date: '2026-12-01' }) }],
        canceledCallIds: [],
      };
    },
    async completeProvider(reply) { replies.push(reply); },
    async unregisterProvider() {
      abortedAtUnregister = request.signal.aborted;
      ready.resolve();
    },
  }, kitchen);
  await assert.rejects(pc.serve(), /poll interrupted/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(request.method, 'POST');
  assert.equal(abortedAtUnregister, true);
  assert.deepEqual(writes, []);
  assert.deepEqual(replies, []);
});

test('a write-only Home grant can discover the kitchen without granting reads', async () => {
  const target = { kind: 'app', integrationId: 'io.github.nimiplatform.mealie.kitchen.v2', available: true, permittedOperations: ['kitchen.import'] };
  const scope = { signal: new AbortController().signal, client: { integration: { listCatalog: async () => [target] } } };
  assert.equal(await primaryKitchen(scope), target);
  target.permittedOperations = [];
  await assert.rejects(primaryKitchen(scope), /KITCHEN_PROVIDER_UNAVAILABLE/);
});

test('workspace creation converges within one scope and separates different scopes', async () => {
  const missing = () => Object.assign(new Error('not found'), { reasonCode: 'APP_STORAGE_ENTRY_NOT_FOUND' });
  function assetPartition() {
    let asset;
    return {
      async stat() { if (!asset) throw missing(); return asset; },
      async write({ body, overwrite, mediaType }) {
        assert.equal(mediaType, 'application/octet-stream');
        assert.equal(overwrite, false);
        if (asset) throw Object.assign(new Error('exists'), { reasonCode: 'APP_STORAGE_ENTRY_ALREADY_EXISTS' });
        asset = { sha256: 'sha256:' + createHash('sha256').update(body).digest('hex') };
        return asset;
      },
    };
  }
  const a = assetPartition(), b = assetPartition();
  const [first, concurrent] = await Promise.all([kitchenWorkspace(a), kitchenWorkspace(a)]);
  assert.equal(first, concurrent);
  assert.equal(await kitchenWorkspace(a), first);
  assert.notEqual(await kitchenWorkspace(b), first);
});

test('an interrupted accepted write is canceled, not replayed on reconnect', async () => {
  const ac = new AbortController(); let writes = 0; const canceled = [];
  const client = { integration: {
    async invoke() { writes++; return { callId: 'one-write', status: 'accepted' }; },
    async getCall() { ac.abort(); return { callId: 'one-write', status: 'accepted' }; },
    async cancelCall({ callId }) { canceled.push(callId); },
  } };
  await assert.rejects(kitchenCall({ signal: ac.signal, client }, 'primary', 'shop', { listId }), { name: 'AbortError' });
  assert.equal(writes, 1); assert.deepEqual(canceled, ['one-write']);
});
