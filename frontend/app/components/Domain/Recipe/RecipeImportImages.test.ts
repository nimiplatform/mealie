import { mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import AppButtonUpload from "~/components/global/AppButtonUpload.vue";
import RecipeImportImages from "./RecipeImportImages.vue";

vi.mock("~/composables/api", () => ({ useUserApi: () => ({}) }));

it("offers documents until the kitchen has image input", async () => {
  vi.stubGlobal("useNuxtApp", () => ({ $globals: { icons: { upload: "" } } }));
  const wrapper = mount(RecipeImportImages, {
    props: { imagesEnabled: false },
    shallow: true,
    global: {
      components: { AppButtonUpload },
      stubs: {
        AppButtonUpload: false,
        VForm: { template: "<form><slot /></form>" },
        VBtn: { template: "<button><slot /></button>" },
        VIcon: true, VRow: true, VCol: true, ImageCropper: true,
      },
    },
  });
  try {
    const accept = () => wrapper.get("input[type=file]").attributes("accept")?.split(",");
    expect(accept()).toContain(".md");
    expect(accept()).not.toContain("image/*");
    expect(wrapper.get("button").text()).toBe("Upload recipe documents");
    expect(wrapper.text()).not.toMatch(/photos/i);

    await wrapper.setProps({ imagesEnabled: true });
    expect(accept()).toContain(".md");
    expect(accept()).toContain("image/*");
    expect(wrapper.text()).toMatch(/photos/i);
  }
  finally {
    wrapper.unmount();
    vi.unstubAllGlobals();
  }
});
