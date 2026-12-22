import type { NimiShellElement } from "@nimiplatform/app-shell";
import { onScopeDispose, watch } from "vue";
import { useGlobalI18n } from "~/composables/use-global-i18n";
import { ensureNimiShellMounted } from "@nimiplatform/app-shell/runtime";
import { resetGroupSelf, useGroupSelf } from "~/composables/use-groups";
import { createDesktopShellLifecycle } from "./desktop-lifecycle";

export default defineNuxtPlugin({
  name: "mealie-nimi",
  enforce: "pre",
  setup(nuxtApp) {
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

    const shell: NimiShellElement | null = ensureNimiShellMounted(document);
    nuxtApp.hook("vue:setup", () => {
      const i18n = useGlobalI18n();
      const { actions } = useGroupSelf();
      watch(i18n.locale, (lang) => {
        document.documentElement.lang = lang;
        const slots = shell?.bootstrap.aiSlots;
        if (slots) {
          const labels: Record<string, string> = {
            main: i18n.t("nimi.recipe-parsing"),
            transcribe: i18n.t("nimi.audio-transcription"),
          };
          shell.setDeclaredSlots(slots.map(slot => ({ ...slot, label: labels[slot.slotId] ?? slot.label })));
        }
      }, { immediate: true });
      const controller = new AbortController();
      const { signal } = controller;
      const lifecycle = createDesktopShellLifecycle({
        refreshModelAvailability: () => actions.refreshModelAvailability(),
        resetGroupSelf,
      });
      if (shell) {
        lifecycle.hydrate(shell.snapshot);
      }
      shell?.addEventListener("nimi:slot-change", ({ detail }) => {
        lifecycle.onSlotChange(detail.slotId, shell.scope);
      }, { signal });
      shell?.addEventListener("nimi:scope-change", ({ detail }) => {
        lifecycle.onScopeChange(detail, shell.snapshot);
      }, { signal });
      shell?.addEventListener("nimi:state-change", ({ detail }) => {
        lifecycle.onStateChange(detail.snapshot);
      }, { signal });
      shell?.addEventListener("nimi:revoked", () => {
        lifecycle.onRevoked();
      }, { signal });
      onScopeDispose(() => controller.abort());
    });
  },
});
