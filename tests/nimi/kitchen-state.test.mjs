import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SAMPLE_RECIPE,
  KitchenSessionState,
  buildSampleShoppingList,
  clampServings,
  formatSampleIngredient,
  formatScaledAmount,
  isExplicitSignedOutSnapshot,
  isRevocationSnapshot,
  resolveStableViewKey,
  toggleSampleShoppingItem,
} from '../../web/kitchen-state.ts';
import {
  createDesktopShellLifecycle,
  resolveStableViewKey as resolveDesktopStableViewKey,
} from '../../frontend/nimi/desktop-lifecycle.ts';
import { buildKitchenSpawnSpec } from '../../dist-electron/kitchen.js';

const EXPECTED_SIX_REVOCATION_CODES = [
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
];

function makeSnapshot(overrides = {}) {
  return {
    webView: null,
    pendingRevocation: false,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    busy: 'none',
    issue: null,
    revoked: false,
    view: null,
    ...overrides,
  };
}

function fakeScope(viewKey) {
  const controller = new AbortController();
  return {
    controller,
    scope: {
      viewKey,
      signal: controller.signal,
      client: {},
      features: { modelSettings: true },
    },
  };
}

const fullTarget = (targetRef, ops = ['recipes', 'recipe', 'import', 'plan', 'meals', 'lists', 'list', 'shop']) => ({
  targetRef,
  permittedOperations: ops.map((op) => `kitchen.${op}`),
});

test('guest sample recipe scales servings cleanly and preserves checked shopping items', () => {
  assert.equal(clampServings(0), SAMPLE_RECIPE.minServings);
  assert.equal(clampServings(99), SAMPLE_RECIPE.maxServings);
  assert.equal(formatScaledAmount(0.25), '¼');
  assert.equal(formatScaledAmount(0.5), '½');
  assert.equal(formatScaledAmount(1.5), '1½');
  assert.equal(formatScaledAmount(2), '2');

  const chickpeas = SAMPLE_RECIPE.ingredients[0];
  assert.equal(formatSampleIngredient(chickpeas, 2, 2, 'en'), '1 can chickpeas, rinsed and drained');
  assert.equal(formatSampleIngredient(chickpeas, 2, 4, 'en'), '2 cans chickpeas, rinsed and drained');
  assert.equal(formatSampleIngredient(chickpeas, 2, 1, 'en'), '½ can chickpeas, rinsed and drained');
  assert.equal(formatSampleIngredient(chickpeas, 2, 4, 'zh'), '2 罐鹰嘴豆（淘洗沥干）');

  const initialList = buildSampleShoppingList(SAMPLE_RECIPE, 2, 'en');
  assert.equal(initialList.length, SAMPLE_RECIPE.ingredients.length);
  assert.equal(initialList.every((item) => !item.checked), true);

  const afterCheck = toggleSampleShoppingItem(initialList, 'chickpeas');
  assert.equal(afterCheck.find((item) => item.id === 'chickpeas')?.checked, true);

  // Scaling servings updates quantities while keeping checked-off state intact.
  const scaledList = buildSampleShoppingList(SAMPLE_RECIPE, 4, 'en', afterCheck);
  const scaledChickpeas = scaledList.find((item) => item.id === 'chickpeas');
  assert.equal(scaledChickpeas?.checked, true);
  assert.match(scaledChickpeas?.text ?? '', /^2 cans /);
});

test('same-view transient disconnect preserves active draft and view across reconnect to same kitchen', () => {
  const state = new KitchenSessionState();
  const s1 = fakeScope('connection-1');

  const first = state.applyScopeChange({
    scope: s1.scope,
    viewKey: 'web-1-1',
    retained: false,
    reason: 'connected',
  });
  assert.equal(first.shouldRestore, true);
  // Writes are blocked until primaryKitchen reconciles the target.
  assert.equal(state.restoring, true);
  assert.equal(state.canWrite(s1.scope, 'web-1-1', 'kitchen-a', 'import'), false);

  assert.equal(state.reconcileTarget(s1.scope, 'web-1-1', fullTarget('kitchen-a')), true);
  state.rows = [{ id: 'r1', name: 'Pea Toast', slug: 'pea-toast' }];
  state.recipe = { id: 'r1', name: 'Pea Toast', ingredients: ['1 cup peas'], steps: ['Toast bread'] };
  state.lists = [{ id: 'l1', name: 'Weekend' }];
  state.listId = 'l1';
  state.setDraft('Grandma tomato soup');
  assert.equal(state.canWrite(s1.scope, 'web-1-1', 'kitchen-a', 'import'), true);

  // Transient disconnect on the same view (retained: true).
  s1.controller.abort();
  const dropped = state.applyScopeChange({
    scope: null,
    viewKey: 'web-1-1',
    retained: true,
    reason: 'transient-disconnect',
  });
  assert.equal(dropped.shouldRestore, false);
  assert.equal(state.hasKitchenView, true);
  assert.equal(state.target?.targetRef, 'kitchen-a');
  assert.equal(state.recipe?.id, 'r1');
  assert.equal(state.draft, 'Grandma tomato soup');

  // User keeps editing the draft while transiently disconnected.
  state.setDraft('Grandma tomato soup + fresh basil');
  assert.equal(state.draft, 'Grandma tomato soup + fresh basil');
  assert.equal(state.draftKitchen, 'kitchen-a');
  assert.equal(state.draftViewKey, 'web-1-1');

  // Reconnect on the same viewKey and same targetRef.
  const s2 = fakeScope('connection-2');
  const reconnected = state.applyScopeChange({
    scope: s2.scope,
    viewKey: 'web-1-1',
    retained: true,
    reason: 'connected',
  });
  assert.equal(reconnected.shouldRestore, true);
  assert.equal(state.restoring, true);
  // Still blocked until target reconciliation finishes.
  assert.equal(state.canWrite(s2.scope, 'web-1-1', 'kitchen-a', 'import'), false);

  assert.equal(state.reconcileTarget(s2.scope, 'web-1-1', fullTarget('kitchen-a')), true);
  assert.equal(state.draft, 'Grandma tomato soup + fresh basil');
  assert.equal(state.recipe?.id, 'r1');
  assert.equal(state.listId, 'l1');
  assert.equal(state.canWrite(s2.scope, 'web-1-1', 'kitchen-a', 'import'), true);
});

test('switching kitchen target on reconnect clears draft and prevents cross-target writes', () => {
  const state = new KitchenSessionState();
  const s1 = fakeScope('connection-1');
  state.applyScopeChange({ scope: s1.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' });
  state.reconcileTarget(s1.scope, 'web-1-1', fullTarget('kitchen-a'));
  state.recipe = { id: 'r1', name: 'Secret A', ingredients: [], steps: [] };
  state.setDraft('Draft belonging strictly to kitchen A');

  s1.controller.abort();
  state.applyScopeChange({ scope: null, viewKey: 'web-1-1', retained: true, reason: 'transient-disconnect' });

  const s2 = fakeScope('connection-2');
  state.applyScopeChange({ scope: s2.scope, viewKey: 'web-1-1', retained: true, reason: 'connected' });
  // Primary kitchen changed to kitchen-b.
  assert.equal(state.reconcileTarget(s2.scope, 'web-1-1', fullTarget('kitchen-b')), true);
  assert.equal(state.draft, '');
  assert.equal(state.recipe, null);
  assert.equal(state.rows.length, 0);
  assert.equal(state.canWrite(s2.scope, 'web-1-1', 'kitchen-a', 'import'), false);
  assert.equal(state.canWrite(s2.scope, 'web-1-1', 'kitchen-b', 'import'), true);
});

test('switching account viewKey immediately wipes draft and rejects stale in-flight reconciles', () => {
  const state = new KitchenSessionState();
  const sA = fakeScope('connection-1');
  state.applyScopeChange({ scope: sA.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' });
  state.reconcileTarget(sA.scope, 'web-1-1', fullTarget('kitchen-shared-name'));
  state.recipe = { id: 'r-a', name: 'Account A Recipe', ingredients: [], steps: [] };
  state.setDraft('Account A private notes');

  // Switch directly to account B (new viewKey).
  const sB = fakeScope('connection-2');
  state.applyScopeChange({ scope: sB.scope, viewKey: 'web-2-2', retained: false, reason: 'connected' });
  assert.equal(state.draft, '');
  assert.equal(state.draftViewKey, null);
  assert.equal(state.draftKitchen, null);
  assert.equal(state.recipe, null);
  assert.equal(state.target, null);

  // Stale async reconcile from account A must be rejected completely.
  assert.equal(state.reconcileTarget(sA.scope, 'web-1-1', fullTarget('kitchen-shared-name')), false);
  assert.equal(state.canWrite(sA.scope, 'web-1-1', 'kitchen-shared-name', 'import'), false);
  assert.equal(state.canWrite(sB.scope, 'web-1-1', 'kitchen-shared-name', 'import'), false);

  // Reconciling account B succeeds with clean empty state.
  assert.equal(state.reconcileTarget(sB.scope, 'web-2-2', fullTarget('kitchen-shared-name')), true);
  assert.equal(state.draft, '');
  assert.equal(state.canWrite(sB.scope, 'web-2-2', 'kitchen-shared-name', 'import'), true);
});

test('signed-out, revoked, and manual-disconnect clear all private household state and drafts', () => {
  for (const reason of ['signed-out', 'revoked', 'manual-disconnect']) {
    const state = new KitchenSessionState();
    const s = fakeScope('connection-1');
    state.applyScopeChange({ scope: s.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' });
    state.reconcileTarget(s.scope, 'web-1-1', fullTarget('kitchen-a'));
    state.rows = [{ id: 'r1', name: 'Soup', slug: 'soup' }];
    state.recipe = { id: 'r1', name: 'Soup', ingredients: ['Water'], steps: ['Boil'] };
    state.lists = [{ id: 'l1', name: 'Pantry' }];
    state.listId = 'l1';
    state.groceries = [{ text: 'Salt', checked: false }];
    state.setDraft('Unsaved recipe draft');

    state.applyScopeChange({ scope: null, viewKey: null, retained: false, reason });
    assert.equal(state.hasKitchenView, false, reason);
    assert.equal(state.viewKey, null, reason);
    assert.equal(state.target, null, reason);
    assert.equal(state.draft, '', reason);
    assert.equal(state.draftKitchen, null, reason);
    assert.equal(state.draftViewKey, null, reason);
    assert.deepEqual(state.rows, [], reason);
    assert.equal(state.recipe, null, reason);
    assert.deepEqual(state.lists, [], reason);
    assert.equal(state.listId, '', reason);
    assert.equal(state.groceries, null, reason);
  }
});

test('Host main.ts onSessionInvalidated resets unconditionally without gating on cause.retryable', () => {
  const mainSource = readFileSync(new URL('../../src-electron/main.ts', import.meta.url), 'utf8');
  const match = /onSessionInvalidated:\s*\(([^)]*)\)\s*=>\s*\{([^}]+)\}/u.exec(mainSource);
  assert.ok(match, 'src-electron/main.ts must define onSessionInvalidated');
  assert.equal(match[2].includes('retryable'), false, 'onSessionInvalidated must not gate reset on cause.retryable');
  assert.match(match[2], /\bcompanion\?\.stop\(\)/u);
  assert.match(match[2], /\bkitchen\?\.stop\(\)/u);
  assert.match(match[2], /\bresetAccountScopedRenderer\(\)/u);
});

test('resolveStableViewKey unifies Hosted Web and Desktop without comparing against identity.viewKey', () => {
  const webScope = fakeScope('connection-1').scope;
  const webSnap = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    revoked: false,
    identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
    runtime: { status: 'connected', scope: webScope },
    view: { viewKey: 'web-1-1', scope: webScope },
  });
  assert.equal(resolveStableViewKey('web-1-1', webSnap, webScope), 'web-1-1');
  assert.equal(resolveStableViewKey(undefined, webSnap, webScope), 'web-1-1');
  assert.equal(resolveDesktopStableViewKey(undefined, webSnap, webScope), 'web-1-1');

  const desktopScope = fakeScope('connection-7').scope;
  const desktopSnap = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    revoked: false,
    identity: { status: 'signed-in', user: null, viewKey: 'identity-7', signal: new AbortController().signal },
    runtime: { status: 'connected', scope: desktopScope },
    view: { viewKey: desktopScope.viewKey, scope: desktopScope },
  });
  // Desktop (scope-backed view) resolves scope.viewKey consistently across scope-change & state-change.
  assert.equal(resolveStableViewKey('connection-7', desktopSnap, desktopScope), 'connection-7');
  assert.equal(resolveStableViewKey(undefined, desktopSnap, desktopScope), 'connection-7');
  assert.equal(resolveDesktopStableViewKey('connection-7', desktopSnap, desktopScope), 'connection-7');
  assert.equal(resolveDesktopStableViewKey(undefined, desktopSnap, desktopScope), 'connection-7');

  // Disconnected Desktop has null viewKey.
  assert.equal(resolveStableViewKey(null, makeSnapshot(), null), null);
  assert.equal(resolveDesktopStableViewKey(null, makeSnapshot(), null), null);
});

test('same-tick nimi:scope-change + nimi:state-change stays consistent on Hosted Web and Desktop', () => {
  // Hosted Web
  const webState = new KitchenSessionState();
  const sWeb = fakeScope('connection-1');
  const webConnectedSnap = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    revoked: false,
    identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
    runtime: { status: 'connected', scope: sWeb.scope },
    view: { viewKey: 'web-1-1', scope: sWeb.scope },
  });
  const firstWeb = webState.applyScopeChange(
    { scope: sWeb.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' },
    webConnectedSnap,
  );
  assert.equal(firstWeb.shouldRestore, true);
  assert.equal(webState.reconcileTarget(sWeb.scope, 'web-1-1', fullTarget('kitchen-a')), true);
  webState.setDraft('Keep this draft');

  // Same-tick nimi:state-change must be a no-op (no duplicate restore, no draft loss).
  const webStateTick = webState.applyStateChange(webConnectedSnap);
  assert.deepEqual(webStateTick, { shouldRestore: false, cleared: false });
  assert.equal(webState.draft, 'Keep this draft');
  assert.equal(webState.restoring, false);

  // Same-tick transient disconnect: scope-change + state-change both preserve draft & view.
  sWeb.controller.abort();
  const webRecoverSnap = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    revoked: false,
    identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
    runtime: { status: 'recovering' },
    view: { viewKey: 'web-1-1', scope: null },
  });
  webState.applyScopeChange(
    { scope: null, viewKey: 'web-1-1', retained: true, reason: 'transient-disconnect' },
    webRecoverSnap,
  );
  const recoverTick = webState.applyStateChange(webRecoverSnap);
  assert.deepEqual(recoverTick, { shouldRestore: false, cleared: false });
  assert.equal(webState.hasKitchenView, true);
  assert.equal(webState.draft, 'Keep this draft');

  // Desktop (scope-backed view): scope-change + same-tick state-change must agree on connection-* key.
  const desktopState = new KitchenSessionState();
  const sDesk = fakeScope('connection-9');
  const deskSnap = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    revoked: false,
    identity: { status: 'signed-in', user: null, viewKey: 'identity-9', signal: new AbortController().signal },
    runtime: { status: 'connected', scope: sDesk.scope },
    view: { viewKey: sDesk.scope.viewKey, scope: sDesk.scope },
  });
  assert.equal(
    desktopState.applyScopeChange(
      { scope: sDesk.scope, viewKey: 'connection-9', retained: false, reason: 'connected' },
      deskSnap,
    ).shouldRestore,
    true,
  );
  assert.equal(desktopState.reconcileTarget(sDesk.scope, 'connection-9', fullTarget('kitchen-a')), true);
  desktopState.setDraft('Desktop draft');
  const deskTick = desktopState.applyStateChange(deskSnap);
  assert.deepEqual(deskTick, { shouldRestore: false, cleared: false });
  assert.equal(desktopState.viewKey, 'connection-9');
  assert.equal(desktopState.draft, 'Desktop draft');
});

test('Shell revocation are checked first and latch revocation', () => {

  // 1. revoked takes precedence even when runtime.reason === 'signed-out' or view is retained.
  const pendingSnap = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected', reason: 'signed-out' },
    revoked: true,
    view: { viewKey: 'web-1-1', scope: null },
  });
  assert.equal(isRevocationSnapshot(pendingSnap), true);
  assert.equal(isExplicitSignedOutSnapshot(pendingSnap), false);

  const state = new KitchenSessionState();
  const s = fakeScope('connection-1');
  state.applyScopeChange({ scope: s.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' });
  state.reconcileTarget(s.scope, 'web-1-1', fullTarget('kitchen-a'));
  state.setDraft('Private note');

  const pendingResult = state.applyStateChange(pendingSnap);
  assert.equal(pendingResult.cleared, true);
  assert.equal(state.revoked, true);
  assert.equal(state.hasKitchenView, false);
  assert.equal(state.draft, '');
  assert.equal(state.target, null);
  assert.equal(state.canWrite(s.scope, 'web-1-1', 'kitchen-a', 'import'), false);

  // 2. Shell revocation latch revocation & clear private state even when view is still present.
  for (const code of EXPECTED_SIX_REVOCATION_CODES) {
    const st = new KitchenSessionState();
    const sc = fakeScope('connection-1');
    st.applyScopeChange({ scope: sc.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' });
    st.reconcileTarget(sc.scope, 'web-1-1', fullTarget('kitchen-a'));
    st.setDraft(`Draft before ${code}`);
    const revSnap = makeSnapshot({
      webView: null,
      pendingRevocation: false,
      identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
      runtime: { status: 'recovering' },
      issue: { area: 'runtime', message: 'Revoked', reasonCode: code },
      revoked: true,
      view: { viewKey: 'web-1-1', scope: null },
    });
    const res = st.applyStateChange(revSnap);
    assert.equal(res.cleared, true, code);
    assert.equal(st.revoked, true, code);
    assert.equal(st.draft, '', code);
    assert.equal(st.target, null, code);
    assert.equal(st.hasKitchenView, false, code);
  }
});

test('nimi:state-change-only explicit signed-out after manual-disconnect or revoked clears revocation latch and private state', () => {
  // Case A: After revoked (and unexpected signed-out without runtime.reason keeps latch until explicit signed-out).
  const state = new KitchenSessionState();
  const s = fakeScope('connection-1');
  state.applyScopeChange({ scope: s.scope, viewKey: 'web-1-1', retained: false, reason: 'connected' });
  state.reconcileTarget(s.scope, 'web-1-1', fullTarget('kitchen-a'));
  state.setDraft('Secret soup');

  // Unexpected sign-out emits nimi:revoked + scope-change('revoked') + state-change(identity: signed-out, no runtime.reason).
  state.applyRevoked();
  assert.equal(state.revoked, true);
  assert.equal(state.draft, '');
  state.applyStateChange(makeSnapshot({
    webView: null,
    pendingRevocation: false,
    view: null,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected' },
    revoked: false,
  }));
  // Still latched because it was NOT an explicit signed-out.
  assert.equal(state.revoked, true);

  // Now user explicitly signs out -> nimi:state-change ONLY (scope was already null, viewKey already null).
  const explicitSignOut = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected', reason: 'signed-out' },
    revoked: false,
    issue: null,
    view: null,
  });
  const afterSignOut = state.applyStateChange(explicitSignOut);
  assert.equal(afterSignOut.cleared, true);
  assert.equal(state.revoked, false);
  assert.equal(state.hasKitchenView, false);
  assert.equal(state.draft, '');

  // Case B: After manual-disconnect -> nimi:state-change-only explicit signed-out.
  const s2 = fakeScope('connection-2');
  state.applyScopeChange({ scope: s2.scope, viewKey: 'web-2-1', retained: false, reason: 'connected' });
  state.reconcileTarget(s2.scope, 'web-2-1', fullTarget('kitchen-a'));
  state.setDraft('Draft 2');
  state.applyScopeChange({ scope: null, viewKey: null, retained: false, reason: 'manual-disconnect' });
  assert.equal(state.draft, '');
  assert.equal(state.target, null);
  state.applyStateChange(explicitSignOut);
  assert.equal(state.revoked, false);
  assert.equal(state.hasKitchenView, false);
});

test('Desktop shell lifecycle keeps view=null consistent across scope-change + state-change and enforces revocation/sign-out', () => {
  let refreshes = 0;
  let resets = 0;
  const lifecycle = createDesktopShellLifecycle({
    refreshModelAvailability: () => { refreshes++; },
    resetGroupSelf: () => { resets++; },
  });

  const s1 = fakeScope('connection-1').scope;
  const deskConnected = makeSnapshot({
    webView: null,
    pendingRevocation: false,
    revoked: false,
    identity: { status: 'signed-in', user: null, viewKey: 'identity-1', signal: new AbortController().signal },
    runtime: { status: 'connected', scope: s1 },
    view: { viewKey: s1.viewKey, scope: s1 },
  });
  lifecycle.onScopeChange(
    { scope: s1, viewKey: 'connection-1', retained: false, reason: 'connected' },
    deskConnected,
  );
  // Same-tick nimi:state-change on Desktop (scope-backed view) must NOT double-refresh or reset.
  lifecycle.onStateChange(deskConnected);
  assert.equal(refreshes, 1);
  assert.equal(resets, 0);
  assert.equal(lifecycle.activeViewKey, 'connection-1');

  // Slot change refreshes while active.
  lifecycle.onSlotChange('main', s1);
  assert.equal(refreshes, 2);

  // Revocation via state-change (all 6 codes + revoked) latches revoked & resets group cache.
  lifecycle.onStateChange(makeSnapshot({
    webView: null,
    pendingRevocation: false,
    view: null,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected', reason: 'signed-out' },
    revoked: true,
    issue: { area: 'runtime', message: 'Paused', reasonCode: 'RUNTIME_CLIENT_SOURCE_PAUSED' },
  }));
  assert.equal(lifecycle.revoked, true);
  assert.equal(lifecycle.activeScope, null);
  assert.equal(lifecycle.activeViewKey, null);
  assert.equal(resets, 1);

  // Slot change is ignored while revoked.
  lifecycle.onSlotChange('main', s1);
  assert.equal(refreshes, 2);

  // nimi:state-change-only explicit signed-out clears revocation latch and resets cleanly.
  lifecycle.onStateChange(makeSnapshot({
    webView: null,
    pendingRevocation: false,
    view: null,
    identity: { status: 'signed-out' },
    runtime: { status: 'disconnected', reason: 'signed-out' },
    revoked: false,
    issue: null,
  }));
  assert.equal(lifecycle.revoked, false);
  assert.equal(resets, 2);
});

test('Kitchen worker spawn spec enforces -I -B -X utf8 in dev and ignores env overrides when packaged', () => {
  const poisonedEnv = {
    HOME: '/home/user',
    SYSTEMROOT: 'C:\\Windows',
    TEMP: 'C:\\Temp',
    TMPDIR: '/tmp',
    PATH: 'C:\\evil\\bin',
    PYTHONPATH: 'C:\\evil\\site',
    PYTHONHOME: 'C:\\evil\\python',
    NLTK_DATA: 'C:\\evil\\nltk',
    DATA_DIR: 'C:\\evil\\data',
    MEALIE_HOST_KEY: 'evil-key',
    ALLOW_PASSWORD_LOGIN: 'true',
  };

  const devSpec = buildKitchenSpawnSpec({
    root: 'D:\\repo\\mealie',
    data: 'D:\\data\\k1',
    packaged: false,
    key: 'secret-1',
    platform: 'win32',
    resourcesPath: 'D:\\resources',
    baseEnv: poisonedEnv,
  });
  assert.deepEqual(devSpec.args.slice(0, 4), ['-I', '-B', '-X', 'utf8']);
  assert.match(devSpec.args[4], /dev[\\/]kitchen-entry\.py$/u);
  assert.equal(devSpec.env.PYTHONDONTWRITEBYTECODE, '1');
  assert.equal(devSpec.env.PYTHONUTF8, '1');
  assert.equal(devSpec.env.PYTHONNOUSERSITE, '1');
  assert.equal(devSpec.env.PYTHONPATH, undefined);
  assert.equal(devSpec.env.PYTHONHOME, undefined);

  const prodSpec = buildKitchenSpawnSpec({
    root: 'D:\\repo\\mealie',
    data: 'D:\\data\\k1',
    packaged: true,
    key: 'secret-2',
    platform: 'win32',
    resourcesPath: 'D:\\app\\resources',
    baseEnv: poisonedEnv,
  });
  assert.match(prodSpec.bin, /resources[\\/]mealie-kitchen[\\/]mealie-kitchen\.exe$/u);
  assert.deepEqual(prodSpec.args, []);
  assert.equal(prodSpec.cwd, 'D:\\data\\k1');
  assert.match(prodSpec.env.PATH ?? '', /resources[\\/]mealie-kitchen$/u);
  assert.equal(prodSpec.env.PATH?.includes('evil'), false);
  assert.match(prodSpec.env.NLTK_DATA ?? '', /resources[\\/]mealie-kitchen[\\/]_internal[\\/]nltk_data$/u);
  assert.equal(prodSpec.env.DATA_DIR, 'D:\\data\\k1');
  assert.equal(prodSpec.env.MEALIE_HOST_KEY, 'secret-2');
  assert.equal(prodSpec.env.ALLOW_PASSWORD_LOGIN, 'false');
  assert.equal(prodSpec.env.PYTHONDONTWRITEBYTECODE, '1');
  assert.equal(prodSpec.env.PYTHONPATH, undefined);
  assert.equal(prodSpec.env.PYTHONHOME, undefined);
});
