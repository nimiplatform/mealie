import type { NimiShellElement } from "@nimiplatform/app-shell";
import { watch } from "vue";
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
    nuxtApp.hook("app:mounted", async () => {
      const { actions } = await nuxtApp.runWithContext(useGroupSelf);
      const stop = watch(nuxtApp.$i18n.locale, (lang) => {
        document.documentElement.lang = lang;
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
      nuxtApp.vueApp.onUnmount(() => {
        stop();
        controller.abort();
      });
    });
  },
});
