import { shallowRef, readonly } from "vue";
import { createDesktopNimiAppSession } from "@nimiplatform/kit/auth/app/desktop";
import type { NimiAppSessionSnapshot } from "@nimiplatform/kit/core/app-session";
import { installNimiShellRuntimeBridge, invoke, openDesktopIntent } from "@nimiplatform/kit/shell/renderer/bridge";

export default defineNuxtPlugin({
  name: "mealie-nimi",
  enforce: "pre",
  setup() {
    installNimiShellRuntimeBridge();
    const session = createDesktopNimiAppSession();
    const state = shallowRef<NimiAppSessionSnapshot>(session.getSnapshot());
    const unsubscribe = session.subscribe(() => { state.value = session.getSnapshot(); });
    void session.start();
    if (import.meta.hot) import.meta.hot.dispose(() => { unsubscribe(); session.dispose(); });
    return { provide: { kitchenSession: readonly(state), kitchenLink: (approve: boolean, code: string) => approve ? invoke("kitchen.approve", { code }) : invoke("kitchen.revoke", {}), kitchenModels: async () => {
      const r = await openDesktopIntent({ intent: { kind: "open-apps", appId: "io.github.nimiplatform.mealie", section: "ai-models" } });
      if (r.status === "rejected") throw new Error(`${r.reasonCode}: ${r.actionHint}`);
    } } };
  },
});
