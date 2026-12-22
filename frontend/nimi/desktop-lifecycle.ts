export interface DesktopScopeLike {
  readonly viewKey: string;
}

export interface DesktopSnapshotLike {
  readonly identity: {
    readonly status: "checking" | "signed-out" | "unavailable" | "signed-in";
    readonly viewKey?: string;
  };
  readonly runtime:
    | {
      readonly status: "disconnected" | "unavailable";
      readonly reason?: "manual-disconnect" | "signed-out";
    }
    | {
      readonly status: "recovering" | "connecting";
    }
    | {
      readonly status: "connected";
      readonly scope: DesktopScopeLike;
    };
  readonly issue: { readonly reasonCode: string } | null;
  readonly pendingRevocation: boolean;
  readonly webView: {
    readonly viewKey: string;
    readonly scope: DesktopScopeLike | null;
  } | null;
}

export interface DesktopScopeChangeDetail {
  readonly scope: DesktopScopeLike | null;
  readonly viewKey: string | null;
  readonly retained: boolean;
  readonly reason: "connected" | "transient-disconnect" | "manual-disconnect" | "signed-out" | "revoked" | "session-changed";
}

/**
 * Exact 6 revocation / pause reason codes emitted by @nimiplatform/app-shell@0.27.0.
 */
export const DESKTOP_REVOCATION_REASON_CODES: ReadonlySet<string> = new Set([
  "RUNTIME_CLIENT_SOURCE_PAUSED",
  "RUNTIME_CLIENT_NOT_ADMITTED",
  "SOURCE_NOT_ALLOWED",
  "RUNTIME_CLIENT_CONTEXT_INVALID",
  "PRIMARY_RUNTIME_BINDING_CHANGED",
  "RUNTIME_CLIENT_SOURCE_CHANGED",
]);

export function isDesktopRevocationSnapshot(snapshot: DesktopSnapshotLike | null | undefined): boolean {
  if (!snapshot) return false;
  return Boolean(
    snapshot.pendingRevocation
    || (snapshot.issue?.reasonCode && DESKTOP_REVOCATION_REASON_CODES.has(snapshot.issue.reasonCode)),
  );
}

export function isDesktopExplicitSignedOutSnapshot(snapshot: DesktopSnapshotLike | null | undefined): boolean {
  if (!snapshot || isDesktopRevocationSnapshot(snapshot)) return false;
  return (
    snapshot.identity.status === "signed-out"
    && snapshot.runtime.status === "disconnected"
    && snapshot.runtime.reason === "signed-out"
  );
}

export function resolveDesktopSnapshotScope(snapshot: DesktopSnapshotLike | null | undefined): DesktopScopeLike | null {
  if (!snapshot) return null;
  return snapshot.runtime.status === "connected"
    ? snapshot.runtime.scope
    : (snapshot.webView?.scope ?? null);
}

/**
 * Unified stable view-key resolver for @nimiplatform/app-shell@0.27.0.
 *
 * Always resolves `detailViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null`
 * so Desktop (`webView === null`) stays consistent across `nimi:scope-change` and
 * same-tick `nimi:state-change` without comparing against `identity.viewKey`.
 */
export function resolveStableViewKey(
  detailViewKey: string | null | undefined,
  snapshot: DesktopSnapshotLike | null | undefined,
  scope: DesktopScopeLike | null | undefined,
): string | null {
  return detailViewKey ?? snapshot?.webView?.viewKey ?? scope?.viewKey ?? null;
}

export interface DesktopShellLifecycleCallbacks {
  readonly refreshModelAvailability: () => unknown;
  readonly resetGroupSelf: () => void;
}

export function createDesktopShellLifecycle(callbacks: DesktopShellLifecycleCallbacks) {
  let activeScope: DesktopScopeLike | null = null;
  let activeViewKey: string | null = null;
  let revoked = false;

  function clearPrivate(nextRevoked?: boolean): void {
    if (nextRevoked !== undefined) revoked = nextRevoked;
    activeScope = null;
    activeViewKey = null;
    callbacks.resetGroupSelf();
  }

  function onRevoked(): void {
    clearPrivate(true);
  }

  function onScopeChange(
    detail: DesktopScopeChangeDetail,
    snapshot?: DesktopSnapshotLike | null,
  ): void {
    // 1. Check revocation FIRST (reason === 'revoked', pendingRevocation, or any of the 6 codes).
    if (detail.reason === "revoked" || isDesktopRevocationSnapshot(snapshot)) {
      clearPrivate(true);
      return;
    }

    // 2. Explicit signed-out clears revocation latch and private group cache.
    if (detail.reason === "signed-out") {
      clearPrivate(false);
      return;
    }

    const nextViewKey = resolveStableViewKey(detail.viewKey, snapshot, detail.scope);

    if (detail.scope === null) {
      if (
        !revoked
        && detail.retained
        && detail.reason === "transient-disconnect"
        && nextViewKey !== null
        && nextViewKey === activeViewKey
      ) {
        activeScope = null;
        return;
      }
      clearPrivate();
      return;
    }

    revoked = false;
    if (nextViewKey === null) {
      clearPrivate();
      return;
    }

    if (activeScope === detail.scope && activeViewKey === nextViewKey) {
      return;
    }
    if (activeViewKey !== null && activeViewKey !== nextViewKey) {
      callbacks.resetGroupSelf();
    }
    activeScope = detail.scope;
    activeViewKey = nextViewKey;
    void callbacks.refreshModelAvailability();
  }

  function onStateChange(snapshot: DesktopSnapshotLike): void {
    // 1. Check snapshot.pendingRevocation & all 6 revocation reason codes FIRST.
    if (isDesktopRevocationSnapshot(snapshot)) {
      clearPrivate(true);
      return;
    }

    // 2. Explicit signed-out (including nimi:state-change-only after manual-disconnect or revoked).
    if (isDesktopExplicitSignedOutSnapshot(snapshot)) {
      clearPrivate(false);
      return;
    }

    // 3. Any other signed-out clears private cache while preserving any active revocation latch.
    if (snapshot.identity.status === "signed-out") {
      if (activeScope !== null || activeViewKey !== null) clearPrivate();
      return;
    }

    // 4. Explicit manual disconnect clears private cache immediately.
    if (snapshot.runtime.status === "disconnected" && snapshot.runtime.reason === "manual-disconnect") {
      clearPrivate();
      return;
    }

    // 5. Unavailable identity/runtime with no retained webView clears private cache.
    if (
      (snapshot.identity.status === "unavailable" || snapshot.runtime.status === "unavailable")
      && snapshot.webView === null
    ) {
      if (activeScope !== null || activeViewKey !== null) clearPrivate();
      return;
    }

    const nextScope = resolveDesktopSnapshotScope(snapshot);
    const nextViewKey = resolveStableViewKey(undefined, snapshot, nextScope);

    // 6. Connected with a live scope.
    if (snapshot.identity.status === "signed-in" && nextScope !== null && nextViewKey !== null) {
      revoked = false;
      if (activeScope === nextScope && activeViewKey === nextViewKey) {
        // Same-tick nimi:state-change immediately following nimi:scope-change on Desktop (webView === null): no-op.
        return;
      }
      if (activeViewKey !== null && activeViewKey !== nextViewKey) {
        callbacks.resetGroupSelf();
      }
      activeScope = nextScope;
      activeViewKey = nextViewKey;
      void callbacks.refreshModelAvailability();
      return;
    }

    // 7. Retained same-view transient disconnect.
    if (
      !revoked
      && snapshot.identity.status === "signed-in"
      && snapshot.webView !== null
      && nextViewKey !== null
      && nextViewKey === activeViewKey
    ) {
      activeScope = null;
      return;
    }

    // 8. Non-retained loss or mismatch clears private cache.
    if (activeScope !== null || activeViewKey !== null) {
      clearPrivate();
    }
  }

  function onSlotChange(slotId: string, scope: DesktopScopeLike | null): void {
    if (!revoked && scope && (slotId === "main" || slotId === "transcribe")) {
      void callbacks.refreshModelAvailability();
    }
  }

  return {
    get activeScope() { return activeScope; },
    get activeViewKey() { return activeViewKey; },
    get revoked() { return revoked; },
    hydrate: onStateChange,
    onRevoked,
    onScopeChange,
    onStateChange,
    onSlotChange,
  };
}
