import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiScopeChangeReason,
} from '@nimiplatform/app-shell';

/**
 * Exact 6 revocation / pause reason codes emitted by @nimiplatform/app-shell@0.27.0.
 */
export const REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  'RUNTIME_CLIENT_SOURCE_PAUSED',
  'RUNTIME_CLIENT_NOT_ADMITTED',
  'SOURCE_NOT_ALLOWED',
  'RUNTIME_CLIENT_CONTEXT_INVALID',
  'PRIMARY_RUNTIME_BINDING_CHANGED',
  'RUNTIME_CLIENT_SOURCE_CHANGED',
]);

export function isRevocationReasonCode(reasonCode: string | null | undefined): boolean {
  return typeof reasonCode === 'string' && REVOCATION_REASON_CODES.has(reasonCode);
}

export function isRevocationSnapshot(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  if (!snapshot) return false;
  return Boolean(snapshot.pendingRevocation || isRevocationReasonCode(snapshot.issue?.reasonCode));
}

export function isExplicitSignedOutSnapshot(snapshot: NimiAppSessionSnapshot | null | undefined): boolean {
  if (!snapshot || isRevocationSnapshot(snapshot)) return false;
  return (
    snapshot.identity.status === 'signed-out'
    && snapshot.runtime.status === 'disconnected'
    && snapshot.runtime.reason === 'signed-out'
  );
}

export function resolveSnapshotScope(snapshot: NimiAppSessionSnapshot | null | undefined): NimiAppScope | null {
  if (!snapshot) return null;
  return snapshot.runtime.status === 'connected'
    ? snapshot.runtime.scope
    : (snapshot.webView?.scope ?? null);
}

/**
 * Unified stable view-key resolver for @nimiplatform/app-shell@0.27.0.
 *
 * Always resolves `detailViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`
 * so Hosted Web (`web-*-*`) and Desktop (`webView === null`, `connection-*`) stay
 * consistent across `nimi:scope-change` and same-tick `nimi:state-change` without ever
 * comparing `scope.viewKey` against `webView.viewKey` or `identity.viewKey`.
 */
export function resolveStableViewKey(
  detailViewKey: string | null | undefined,
  snapshot: NimiAppSessionSnapshot | null | undefined,
  scope: NimiAppScope | null | undefined,
): string | null {
  return detailViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null;
}

export interface KitchenTarget {
  readonly targetRef: string;
  readonly permittedOperations: readonly string[];
}

export interface KitchenScopeChangeDetail {
  readonly scope: NimiAppScope | null;
  readonly viewKey: string | null;
  readonly retained: boolean;
  readonly reason: NimiScopeChangeReason;
}

export interface KitchenRecipeRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
}

export interface KitchenRecipeDetail {
  readonly id: string;
  readonly name: string;
  readonly ingredients: readonly string[];
  readonly steps: readonly string[];
}

export interface KitchenShoppingList {
  readonly id: string;
  readonly name: string | null;
}

export interface KitchenGroceryItem {
  readonly text: string;
  readonly checked: boolean;
}

export type KitchenLocale = 'en' | 'zh';

export interface SampleIngredient {
  readonly id: string;
  readonly amount: number;
  readonly unit: Readonly<Record<KitchenLocale, string>>;
  readonly pluralUnit?: Readonly<Record<KitchenLocale, string>>;
  readonly name: Readonly<Record<KitchenLocale, string>>;
}

export interface SampleRecipe {
  readonly id: string;
  readonly baseServings: number;
  readonly minServings: number;
  readonly maxServings: number;
  readonly title: Readonly<Record<KitchenLocale, string>>;
  readonly summary: Readonly<Record<KitchenLocale, string>>;
  readonly ingredients: readonly SampleIngredient[];
  readonly steps: Readonly<Record<KitchenLocale, readonly string[]>>;
}

export interface SampleShoppingItem {
  readonly id: string;
  readonly text: string;
  readonly checked: boolean;
}

export const SAMPLE_RECIPE: SampleRecipe = {
  id: 'sample-lemon-chickpea-salad',
  baseServings: 2,
  minServings: 1,
  maxServings: 12,
  title: {
    en: 'Lemon Chickpea Salad',
    zh: '柠檬鹰嘴豆沙拉',
  },
  summary: {
    en: 'Try scaling servings and checking off groceries on this sample recipe before connecting your PC kitchen.',
    zh: '在连接 PC 厨房之前，可以先在这份示例食谱上调整份量并勾选采购清单。',
  },
  ingredients: [
    {
      id: 'chickpeas',
      amount: 1,
      unit: { en: 'can', zh: '罐' },
      pluralUnit: { en: 'cans', zh: '罐' },
      name: { en: 'chickpeas, rinsed and drained', zh: '鹰嘴豆（淘洗沥干）' },
    },
    {
      id: 'cucumber',
      amount: 0.5,
      unit: { en: 'large', zh: '根' },
      name: { en: 'cucumber, diced', zh: '黄瓜（切丁）' },
    },
    {
      id: 'tomatoes',
      amount: 1,
      unit: { en: 'cup', zh: '杯' },
      pluralUnit: { en: 'cups', zh: '杯' },
      name: { en: 'cherry tomatoes, halved', zh: '圣女果（对半切）' },
    },
    {
      id: 'olive-oil',
      amount: 2,
      unit: { en: 'tbsp', zh: '汤匙' },
      name: { en: 'extra-virgin olive oil', zh: '特级初榨橄榄油' },
    },
    {
      id: 'lemon',
      amount: 0.5,
      unit: { en: 'whole', zh: '颗' },
      name: { en: 'lemon, juiced and zested', zh: '柠檬（挤汁并擦皮屑）' },
    },
    {
      id: 'parsley',
      amount: 0.25,
      unit: { en: 'cup', zh: '杯' },
      name: { en: 'fresh flat-leaf parsley, chopped', zh: '新鲜欧芹（切碎）' },
    },
  ],
  steps: {
    en: [
      'Pat the rinsed chickpeas dry and combine them in a wide bowl with the diced cucumber, halved tomatoes, and chopped parsley.',
      'Whisk the olive oil, lemon juice, lemon zest, and a pinch of flaky salt until glossy.',
      'Toss the salad gently with the dressing and rest for 5 minutes so the chickpeas absorb the lemon.',
    ],
    zh: [
      '将沥干的鹰嘴豆吸干表面水分，与黄瓜丁、对半切的圣女果和欧芹碎一起放入大碗。',
      '将橄榄油、柠檬汁、柠檬皮屑与少许海盐拌匀至微稠。',
      '淋入沙拉轻拌均匀，静置 5 分钟让鹰嘴豆充分吸收柠檬清香即可。',
    ],
  },
};

const FRACTIONS: ReadonlyArray<readonly [number, string]> = [
  [0.25, '¼'],
  [0.333, '⅓'],
  [0.5, '½'],
  [0.667, '⅔'],
  [0.75, '¾'],
];

export function clampServings(value: number, recipe: SampleRecipe = SAMPLE_RECIPE): number {
  if (!Number.isFinite(value)) return recipe.baseServings;
  return Math.max(recipe.minServings, Math.min(recipe.maxServings, Math.round(value)));
}

export function formatScaledAmount(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const whole = Math.floor(rounded);
  const remainder = rounded - whole;
  for (const [fraction, glyph] of FRACTIONS) {
    if (Math.abs(remainder - fraction) < 0.03) {
      return whole > 0 ? `${whole}${glyph}` : glyph;
    }
  }
  if (Math.abs(remainder) < 0.01) return String(whole);
  return String(Number(rounded.toFixed(2)));
}

export function formatSampleIngredient(
  ingredient: SampleIngredient,
  baseServings: number,
  servings: number,
  locale: KitchenLocale,
): string {
  const scaled = (ingredient.amount * servings) / baseServings;
  const amountText = formatScaledAmount(scaled);
  const unit = scaled > 1 && ingredient.pluralUnit ? ingredient.pluralUnit[locale] : ingredient.unit[locale];
  const name = ingredient.name[locale];
  return locale === 'zh' ? `${amountText} ${unit}${name}` : `${amountText} ${unit} ${name}`;
}

export function buildSampleShoppingList(
  recipe: SampleRecipe,
  servings: number,
  locale: KitchenLocale,
  previous: readonly SampleShoppingItem[] = [],
): SampleShoppingItem[] {
  const checkedById = new Map(previous.map((item) => [item.id, item.checked]));
  return recipe.ingredients.map((ingredient) => ({
    id: ingredient.id,
    text: formatSampleIngredient(ingredient, recipe.baseServings, servings, locale),
    checked: checkedById.get(ingredient.id) ?? false,
  }));
}

export function toggleSampleShoppingItem(
  items: readonly SampleShoppingItem[],
  itemId: string,
): SampleShoppingItem[] {
  return items.map((item) => (item.id === itemId ? { ...item, checked: !item.checked } : item));
}

const FATAL_RESTORE_ERRORS = new Set([
  'KITCHEN_PROVIDER_UNAVAILABLE',
  'KITCHEN_MULTIPLE_PROVIDERS',
  'INTEGRATION_PERMISSION_REQUIRED',
]);

/**
 * Pure session & cross-target isolation state machine for Mealie Web.
 *
 * Guarantees:
 * - Same-view transient disconnect (`retained: true`) keeps the active draft and
 *   loaded view intact so the user can keep editing until reconnect.
 * - Reconnect to the same `viewKey` and same `targetRef` (with `kitchen.import`
 *   still granted) preserves the draft and allows submitting after verification.
 * - Switching accounts/views (`viewKey` change), switching PC targets (`targetRef`
 *   change), or non-retained sign-out/revocation/manual-disconnect (`retained: false`)
 *   clears all private household state and drafts so data can never cross-write.
 */
export interface KitchenTransitionResult {
  readonly shouldRestore: boolean;
  readonly cleared: boolean;
}

export class KitchenSessionState {
  scope: NimiAppScope | null = null;
  viewKey: string | null = null;
  restoring = false;
  revoked = false;
  target: KitchenTarget | null = null;
  targetViewKey: string | null = null;
  draft = '';
  draftKitchen: string | null = null;
  draftViewKey: string | null = null;
  rows: KitchenRecipeRow[] = [];
  page = 1;
  pages = 1;
  recipe: KitchenRecipeDetail | null = null;
  meals: string[] = [];
  lists: KitchenShoppingList[] = [];
  listId = '';
  groceries: KitchenGroceryItem[] | null = null;

  get hasKitchenView(): boolean {
    if (this.revoked) return false;
    return this.viewKey !== null && (this.scope !== null || this.target !== null);
  }

  hasPrivateState(): boolean {
    return (
      this.scope !== null
      || this.viewKey !== null
      || this.restoring
      || this.target !== null
      || this.draft !== ''
      || this.draftKitchen !== null
      || this.draftViewKey !== null
      || this.rows.length > 0
      || this.recipe !== null
      || this.meals.length > 0
      || this.lists.length > 0
      || this.listId !== ''
      || this.groceries !== null
    );
  }

  can(operation: string): boolean {
    if (this.revoked || !this.target || this.targetViewKey !== this.viewKey) return false;
    return this.target.permittedOperations.includes(`kitchen.${operation}`);
  }

  forgetKitchen(): void {
    this.target = null;
    this.targetViewKey = null;
    this.rows = [];
    this.recipe = null;
    this.page = 1;
    this.pages = 1;
    this.meals = [];
    this.lists = [];
    this.listId = '';
    this.groceries = null;
  }

  clearDraft(): void {
    this.draft = '';
    this.draftKitchen = null;
    this.draftViewKey = null;
  }

  resetAll(): void {
    this.scope = null;
    this.viewKey = null;
    this.restoring = false;
    this.forgetKitchen();
    this.clearDraft();
  }

  setDraft(next: string): void {
    this.draft = next;
    if (!this.revoked && this.target && this.viewKey !== null && this.targetViewKey === this.viewKey) {
      this.draftKitchen = this.target.targetRef;
      this.draftViewKey = this.viewKey;
    }
  }

  applyRevoked(): KitchenTransitionResult {
    const hadState = this.hasPrivateState();
    this.revoked = true;
    this.resetAll();
    return { shouldRestore: false, cleared: hadState };
  }

  applyScopeChange(
    detail: KitchenScopeChangeDetail,
    snapshot?: NimiAppSessionSnapshot | null,
  ): KitchenTransitionResult {
    if (detail.reason === 'revoked' || isRevocationSnapshot(snapshot)) {
      return this.applyRevoked();
    }

    if (detail.reason === 'signed-out') {
      const hadState = this.hasPrivateState() || this.revoked;
      this.revoked = false;
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    const nextViewKey = resolveStableViewKey(detail.viewKey, snapshot, detail.scope);

    if (detail.scope === null) {
      if (
        !this.revoked
        && detail.retained
        && detail.reason === 'transient-disconnect'
        && nextViewKey !== null
        && nextViewKey === this.viewKey
      ) {
        // Same-view transient disconnect: keep draft and loaded view intact.
        this.scope = null;
        this.restoring = false;
        return { shouldRestore: false, cleared: false };
      }
      // Manual disconnect, session change, or non-retained loss.
      const hadState = this.hasPrivateState();
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    this.revoked = false;
    if (nextViewKey === null) {
      const hadState = this.hasPrivateState();
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    const sameView = this.viewKey !== null && this.viewKey === nextViewKey;
    if (this.scope === detail.scope && sameView) {
      return { shouldRestore: false, cleared: false };
    }

    let cleared = false;
    if (!sameView) {
      cleared = this.hasPrivateState();
      this.forgetKitchen();
      this.clearDraft();
    }
    this.scope = detail.scope;
    this.viewKey = nextViewKey;
    this.restoring = true;
    return { shouldRestore: true, cleared };
  }

  applyStateChange(snapshot: NimiAppSessionSnapshot): KitchenTransitionResult {
    // 1. Check snapshot.pendingRevocation and all 6 revocation reason codes FIRST.
    if (isRevocationSnapshot(snapshot)) {
      return this.applyRevoked();
    }

    // 2. Explicit signed-out (including nimi:state-change-only after manual-disconnect or revoked)
    //    clears the revocation latch and wipes all private state and drafts.
    if (isExplicitSignedOutSnapshot(snapshot)) {
      const hadState = this.hasPrivateState() || this.revoked;
      this.revoked = false;
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    // 3. Any other signed-out state clears private state while preserving an active revocation latch.
    if (snapshot.identity.status === 'signed-out') {
      const hadState = this.hasPrivateState();
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    // 4. Explicit manual disconnect clears all private state immediately.
    if (snapshot.runtime.status === 'disconnected' && snapshot.runtime.reason === 'manual-disconnect') {
      const hadState = this.hasPrivateState();
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    // 5. Unavailable identity/runtime with no retained webView clears private state.
    if (
      (snapshot.identity.status === 'unavailable' || snapshot.runtime.status === 'unavailable')
      && snapshot.webView === null
    ) {
      const hadState = this.hasPrivateState();
      this.resetAll();
      return { shouldRestore: false, cleared: hadState };
    }

    const nextScope = resolveSnapshotScope(snapshot);
    const nextViewKey = resolveStableViewKey(undefined, snapshot, nextScope);

    // 6. Signed-in and connected with a live scope.
    if (snapshot.identity.status === 'signed-in' && nextScope !== null && nextViewKey !== null) {
      this.revoked = false;
      const sameView = this.viewKey !== null && this.viewKey === nextViewKey;
      if (this.scope === nextScope && sameView) {
        // Same-tick nimi:state-change following nimi:scope-change (both Web and Desktop): no-op.
        return { shouldRestore: false, cleared: false };
      }
      let cleared = false;
      if (!sameView) {
        cleared = this.hasPrivateState();
        this.forgetKitchen();
        this.clearDraft();
      }
      this.scope = nextScope;
      this.viewKey = nextViewKey;
      this.restoring = true;
      return { shouldRestore: true, cleared };
    }

    // 7. Retained same-view transient disconnect on Hosted Web.
    if (
      !this.revoked
      && snapshot.identity.status === 'signed-in'
      && snapshot.webView !== null
      && nextViewKey !== null
      && nextViewKey === this.viewKey
    ) {
      this.scope = null;
      this.restoring = false;
      return { shouldRestore: false, cleared: false };
    }

    // 8. Checking/connecting before any private view existed.
    if (!this.hasPrivateState()) {
      this.scope = null;
      this.viewKey = null;
      this.restoring = false;
      return { shouldRestore: false, cleared: false };
    }

    // 9. Non-retained loss, viewKey change, or active revocation latch.
    this.resetAll();
    return { shouldRestore: false, cleared: true };
  }

  reconcileTarget(scope: NimiAppScope, viewKey: string, available: KitchenTarget): boolean {
    if (this.revoked || scope !== this.scope || viewKey !== this.viewKey || scope.signal.aborted) {
      return false;
    }
    const sameDraftOwner =
      this.draftKitchen === available.targetRef
      && this.draftViewKey === viewKey
      && available.permittedOperations.includes('kitchen.import');
    if (!sameDraftOwner) {
      this.draft = '';
    }
    this.draftKitchen = available.targetRef;
    this.draftViewKey = viewKey;

    const sameTarget = this.target?.targetRef === available.targetRef && this.targetViewKey === viewKey;
    if (!sameTarget) {
      this.forgetKitchen();
    } else {
      if (!available.permittedOperations.includes('kitchen.recipe')) {
        this.recipe = null;
      }
      if (!available.permittedOperations.includes('kitchen.recipes')) {
        this.rows = [];
        this.page = 1;
        this.pages = 1;
      }
      if (!available.permittedOperations.includes('kitchen.lists')) {
        this.lists = [];
        this.listId = '';
        this.groceries = null;
      } else if (!available.permittedOperations.includes('kitchen.list')) {
        this.groceries = null;
      }
      if (!available.permittedOperations.includes('kitchen.meals')) {
        this.meals = [];
      }
    }

    this.target = available;
    this.targetViewKey = viewKey;
    this.restoring = false;
    return true;
  }

  failRestore(scope: NimiAppScope, viewKey: string, errorCode: string): boolean {
    if (scope !== this.scope || viewKey !== this.viewKey || scope.signal.aborted) {
      return false;
    }
    this.restoring = false;
    this.forgetKitchen();
    if (FATAL_RESTORE_ERRORS.has(errorCode)) {
      this.clearDraft();
    }
    return true;
  }

  matches(scope: NimiAppScope, viewKey: string, targetRef: string): boolean {
    return (
      !this.revoked
      && scope === this.scope
      && !scope.signal.aborted
      && this.viewKey !== null
      && this.viewKey === viewKey
      && this.target !== null
      && this.targetViewKey === viewKey
      && this.target.targetRef === targetRef
    );
  }

  canWrite(scope: NimiAppScope | null, viewKey: string | null, targetRef: string | null, operation: string): boolean {
    if (this.revoked || !scope || !viewKey || !targetRef || this.restoring) return false;
    if (!this.matches(scope, viewKey, targetRef)) return false;
    if (!this.target!.permittedOperations.includes(`kitchen.${operation}`)) return false;
    if (operation === 'import') {
      return this.draftKitchen === targetRef && this.draftViewKey === viewKey;
    }
    return true;
  }
}
