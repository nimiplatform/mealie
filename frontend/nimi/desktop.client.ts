import { shallowRef, readonly } from "vue";
import {
  ensureNimiShellMounted,
  openDesktopIntent,
  type NimiAppSessionSnapshot,
  type NimiShellBootstrap,
} from "@nimiplatform/app-shell/runtime";

const DESKTOP_BOOTSTRAP: NimiShellBootstrap = {
  appId: "io.github.nimiplatform.mealie",
  slug: "mealie",
  displayName: "Mealie",
  description: "Keep recipes in your PC kitchen, plan what to cook and take the ingredients to your shopping list.",
  surfaceTone: "auto",
  accessMode: "auth-required",
  carrier: "native",
  aiSlots: [
    {
      slotId: "main",
      capabilityContract: "text.generate",
      label: "Recipe Parsing",
      description: "Primary text and image model for structuring imported recipes from notes, photos, and pages.",
      required: true,
    },
    {
      slotId: "transcribe",
      capabilityContract: "audio.transcribe",
      label: "Audio Transcription",
      description: "Optional speech-to-text model for transcribing video or audio recipes without captions.",
      required: false,
    },
  ],
};

export default defineNuxtPlugin({
  name: "mealie-nimi",
  enforce: "pre",
  setup() {
    if (typeof document !== "undefined" && !document.getElementById("nimi-shell-bootstrap")) {
      const script = document.createElement("script");
      script.type = "application/json";
      script.id = "nimi-shell-bootstrap";
      script.textContent = JSON.stringify(DESKTOP_BOOTSTRAP);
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
