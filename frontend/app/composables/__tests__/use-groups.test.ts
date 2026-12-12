import { afterEach, expect, test, vi } from "vitest";
import { resetGroupSelf, useGroupSelf } from "../use-groups";

const getCurrentUserGroup = vi.fn();
vi.mock("~/composables/api", () => ({
  useUserApi: () => ({ groups: { getCurrentUserGroup } }),
}));

function result(enabled: boolean) {
  return { data: {
    id: "kitchen",
    preferences: { showAnnouncements: true },
    aiProviderSettings: {
      aiEnabled: enabled,
      imageProviderEnabled: enabled,
      audioProviderEnabled: false,
      enrichNonAiImports: false,
      enrichNonAiImportsEnabled: false,
    },
  } };
}

afterEach(() => {
  resetGroupSelf();
  getCurrentUserGroup.mockReset();
  vi.unstubAllGlobals();
});

test("slot changes refresh the current kitchen without overwriting unsaved family settings", async () => {
  vi.stubGlobal("useMealieAuth", () => ({ user: ref({ id: "owner" }) }));
  getCurrentUserGroup.mockImplementation(async () => result(false));
  const { group, actions } = useGroupSelf();
  await vi.waitFor(() => expect(group.value?.id).toBe("kitchen"));
  group.value!.preferences!.showAnnouncements = false;
  group.value!.aiProviderSettings!.enrichNonAiImports = true;
  const late = Promise.withResolvers<ReturnType<typeof result>>();
  getCurrentUserGroup.mockReturnValueOnce(late.promise).mockResolvedValueOnce(result(true));
  const previous = actions.refreshModelAvailability();
  await actions.refreshModelAvailability();
  late.resolve(result(false));
  await previous;
  expect(group.value?.preferences?.showAnnouncements).toBe(false);
  expect(group.value?.aiProviderSettings).toMatchObject({
    aiEnabled: true, imageProviderEnabled: true, audioProviderEnabled: false, enrichNonAiImports: true,
  });
  await actions.refreshModelAvailability();
  expect(group.value?.aiProviderSettings?.aiEnabled).toBe(false);
});

test("model read failures disable import without losing the group and can be checked again", async () => {
  vi.stubGlobal("useMealieAuth", () => ({ user: ref({ id: "owner" }) }));
  getCurrentUserGroup.mockImplementation(async () => result(true));
  const { group, actions, modelReadFailed } = useGroupSelf();
  await vi.waitFor(() => expect(group.value?.aiProviderSettings?.aiEnabled).toBe(true));
  getCurrentUserGroup.mockResolvedValueOnce({ data: null, error: new Error("offline") });
  await actions.refreshModelAvailability();
  expect(modelReadFailed.value).toBe(true);
  expect(group.value?.id).toBe("kitchen");
  expect(group.value?.aiProviderSettings?.aiEnabled).toBe(false);
  await actions.refreshModelAvailability();
  expect(modelReadFailed.value).toBe(false);
  expect(group.value?.aiProviderSettings?.aiEnabled).toBe(true);
});

test("a revoked group cannot be restored by a late model refresh", async () => {
  vi.stubGlobal("useMealieAuth", () => ({ user: ref({ id: "owner" }) }));
  getCurrentUserGroup.mockImplementation(async () => result(true));
  const { group, actions } = useGroupSelf();
  const pending = actions.refreshModelAvailability();
  resetGroupSelf();
  await pending;
  expect(group.value).toBeNull();
});
