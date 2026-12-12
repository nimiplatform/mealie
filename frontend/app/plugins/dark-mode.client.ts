import { useDark } from "@vueuse/core";

export default defineNuxtPlugin((nuxtApp) => {
  const { nimiDesktop } = useRuntimeConfig().public;
  const isDark = useDark({
    onChanged: (v) => {
      if (nimiDesktop) document.documentElement.dataset.nimiScheme = v ? "dark" : "light";
      const $vuetify = nuxtApp.vueApp.$nuxt.$vuetify;
      if ($vuetify)
        $vuetify.theme.change(v ? "dark" : "light");
    },
  });

  nuxtApp.hook("vuetify:ready", (vuetify) => {
    const scheme = isDark.value ? "dark" : "light";
    vuetify.theme.change(scheme);
    if (nimiDesktop) document.documentElement.dataset.nimiScheme = scheme;
  });

  return {
    provide: {},
  };
});
