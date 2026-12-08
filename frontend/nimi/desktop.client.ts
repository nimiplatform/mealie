import { shallowRef, readonly } from "vue";
import {
  ensureNimiShellMounted,
  openDesktopIntent,
  type NimiAppSessionSnapshot,
} from "@nimiplatform/app-shell/runtime";

export default defineNuxtPlugin({
  name: "mealie-nimi",
  enforce: "pre",
  setup() {
    if (
      typeof document !== "undefined"
      && !document.getElementById("nimi-shell-bootstrap")
      && typeof __NIMI_APP_SHELL_BOOTSTRAP__ !== "undefined"
    ) {
      const script = document.createElement("script");
      script.type = "application/json";
      script.id = "nimi-shell-bootstrap";
      script.textContent = JSON.stringify(__NIMI_APP_SHELL_BOOTSTRAP__);
      document.head.appendChild(script);
    }

    const shell = ensureNimiShellMounted(document);
    const state = shallowRef<NimiAppSessionSnapshot>(
      shell?.snapshot ?? {
        identity: { status: "checking" },
        runtime: { status: "disconnected" },
        busy: "none",
        issue: null,
        pendingRevocation: false,
        webView: null,
      },
    );
    const sync = () => {
      if (shell) state.value = shell.snapshot;
    };
    shell?.addEventListener("nimi:state-change", sync);
    shell?.addEventListener("nimi:scope-change", sync);
    if (import.meta.hot) {
      import.meta.hot.dispose(() => {
        shell?.removeEventListener("nimi:state-change", sync);
        shell?.removeEventListener("nimi:scope-change", sync);
      });
    }
    return {
      provide: {
        kitchenSession: readonly(state),
        kitchenModels: async (slotId = "main") => {
          if (shell) {
            shell.openModelDrawer(slotId);
            return;
          }
          const r = await openDesktopIntent({
            intent: { kind: "open-apps", appId: "io.github.nimiplatform.mealie", section: "ai-models" },
          });
          if (r.status === "rejected") throw new Error(`${r.reasonCode}: ${r.actionHint}`);
        },
      },
    };
  },
});
