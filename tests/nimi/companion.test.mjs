import assert from 'node:assert/strict';
import test from 'node:test';
import { KitchenCompanion } from '../../dist-electron/companion.js';
import { kitchenCall } from '../../web/kitchen.ts';

// Drive the provider through its public poll/completion protocol, never through dispatch().
async function kitchenFixture(t) {
  let next = Promise.withResolvers(), polled = Promise.withResolvers(), user = 'cook-a', nextId = 0;
  const replies = new Map(), reads = [];
  const api = {
    async registerProvider() { return { targetRef: 'primary' }; },
    async pollProvider() { polled.resolve(); const batch = await next.promise; next = Promise.withResolvers(); return batch; },
    async completeProvider(result) { replies.get(result.callId).resolve(result); },
    async unregisterProvider() {},
  };
  const kitchen = {
    async request(path, query, req) {
      req.signal.throwIfAborted();
      assert.equal(req.headers.get('authorization'), `Bearer local-${user}`);
      if (path === '/api/users/self') return Response.json({ id: user });
      reads.push(path);
      if (path.startsWith('/api/households/shopping/lists/')) return Response.json({ listItems: [{ checked: false, display: '2 limes' }] });
      assert.fail('Unexpected kitchen request: ' + path);
    },
  };
  const pc = new KitchenCompanion(api, kitchen, async () => user && `local-${user}`);
  const serving = pc.serve();
  await polled.promise;
  t.after(async () => { pc.stop(); next.resolve({ calls: [], canceledCallIds: [] }); await serving; });
  async function send(consumerRef, operation, input = {}) {
    const callId = String(++nextId), reply = Promise.withResolvers(); replies.set(callId, reply);
    next.resolve({ calls: [{ consumerRef, operation: 'kitchen.' + operation, callId, inputJson: JSON.stringify(input) }], canceledCallIds: [] });
    const { errorCode, resultJson } = await reply.promise;
    return errorCode || JSON.parse(resultJson);
  }
  return { pc, send, reads, kitchen, setUser: name => { user = name; } };
}
const listId = '00000001-0000-4000-8000-000000000001';

test('a link grants only its requesting consumer access as the signed-in Mealie user', async t => {
  const { pc, send, reads, setUser } = await kitchenFixture(t);
  assert.equal(await send('browser-a', 'list', { listId }), 'KITCHEN_LINK_REQUIRED');
  const a = await send('browser-a', 'link'); assert.match(a.code, /^\d{6}$/); assert.equal(a.linked, false);
  setUser(''); await assert.rejects(pc.approve(a.code), /LOGIN_REQUIRED/);
  setUser('cook-a'); await pc.approve(a.code);
  assert.deepEqual(await send('browser-a', 'link'), { linked: true });
  assert.equal(await send('browser-b', 'list', { listId }), 'KITCHEN_LINK_REQUIRED');
  assert.deepEqual(await send('browser-a', 'list', { listId }), { items: [{ text: '2 limes', checked: false }] });
  setUser('cook-b'); assert.equal(await send('browser-a', 'list', { listId }), 'KITCHEN_LINK_REQUIRED');
  assert.equal(reads.length, 1);
  const b = await send('browser-b', 'link'); pc.revoke(); await assert.rejects(pc.approve(b.code), /No pending/);
});

test('PC unlink settles a pending browser read without returning kitchen data', async t => {
  const { pc, send, kitchen } = await kitchenFixture(t);
  await pc.approve((await send('browser', 'link')).code);
  const started = Promise.withResolvers(), body = Promise.withResolvers(), orig = kitchen.request;
  kitchen.request = async (...args) => { if (args[0] === '/api/users/self') return orig(...args); started.resolve(); return body.promise; };
  const reading = send('browser', 'list', { listId }); await started.promise;
  pc.revoke(); body.resolve(Response.json({ listItems: [{ display: 'old kitchen', checked: true }] }));
  assert.equal(await reading, 'KITCHEN_LINK_REQUIRED');
  assert.equal(await send('browser', 'list', { listId }), 'KITCHEN_LINK_REQUIRED');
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
