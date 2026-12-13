import type { NimiShellElement } from "@nimiplatform/app-shell";
import { onScopeDispose, watch } from "vue";
import { useGlobalI18n } from "~/composables/use-global-i18n";
import { ensureNimiShellMounted } from "@nimiplatform/app-shell/runtime";
import { resetGroupSelf, useGroupSelf } from "~/composables/use-groups";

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
      shell?.addEventListener("nimi:slot-change", ({ detail }) => {
        if (shell.scope && (detail.slotId === "main" || detail.slotId === "transcribe")) {
          void actions.refreshModelAvailability();
        }
      }, { signal });
      shell?.addEventListener("nimi:scope-change", ({ detail }) => {
        if (detail.scope) void actions.refreshModelAvailability();
        else resetGroupSelf();
      }, { signal });
      onScopeDispose(() => controller.abort());
    });
  },
});
