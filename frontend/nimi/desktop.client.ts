import { ensureNimiShellMounted } from "@nimiplatform/app-shell/runtime";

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

    ensureNimiShellMounted(document);
  },
});
