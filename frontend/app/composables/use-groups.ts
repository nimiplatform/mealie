import { useUserApi } from "~/composables/api";
import type { GroupBase, GroupOut, GroupSummary } from "~/lib/api/types/user";

const groupSelfRef = ref<GroupSummary | null>(null);
const modelReadFailed = ref(false);
let groupRequest = 0;
const loading = ref(false);

export function resetGroupSelf() {
  groupRequest++;
  modelReadFailed.value = false;
  groupSelfRef.value = null;
  loading.value = false;
}

export const useGroupSelf = function () {
  const api = useUserApi();
  const auth = useMealieAuth();
  async function refreshGroupSelf(capabilitiesOnly = false) {
    const owner = auth.user.value;
    if (!owner) {
      resetGroupSelf();
      return;
    }
    const request = ++groupRequest;
    loading.value = true;
    try {
      const { data, error } = await api.groups.getCurrentUserGroup();
      if (request !== groupRequest || auth.user.value !== owner) return;
      modelReadFailed.value = !!error;

      const current = groupSelfRef.value;
      if (!capabilitiesOnly || !current || (data && data.id !== current.id)) {
        groupSelfRef.value = data;
        return;
      }
      const settings = current.aiProviderSettings;
      if (!settings) {
        current.aiProviderSettings = data?.aiProviderSettings ?? null;
        return;
      }
      // Keep unsaved group preferences, including the import-enrichment checkbox.
      const flags = data?.aiProviderSettings;
      settings.aiEnabled = !!flags?.aiEnabled;
      settings.imageProviderEnabled = !!flags?.imageProviderEnabled;
      settings.audioProviderEnabled = !!flags?.audioProviderEnabled;
      settings.enrichNonAiImportsEnabled = settings.aiEnabled && settings.enrichNonAiImports;
    }
    finally {
      if (request === groupRequest) loading.value = false;
    }
  }

  const actions = {
    get() {
      if (!(groupSelfRef.value || loading.value)) {
        refreshGroupSelf();
      }

      return groupSelfRef;
    },
    async updatePreferences() {
      if (!groupSelfRef.value) {
        await refreshGroupSelf();
      }
      if (!groupSelfRef.value?.preferences) {
        return;
      }

      const { data } = await api.groups.setPreferences(groupSelfRef.value.preferences);

      if (data) {
        groupSelfRef.value.preferences = data;
      }

      return data || undefined;
    },
    async updateAIProviderSettings() {
      if (!groupSelfRef.value) {
        await refreshGroupSelf();
      }
      if (!groupSelfRef.value?.aiProviderSettings) {
        return;
      }

      const { enrichNonAiImports } = groupSelfRef.value.aiProviderSettings;
      const { data } = await api.groups.setAIProviderSettings({ enrichNonAiImports });

      if (data) {
        groupSelfRef.value.aiProviderSettings = data;
      }

      return data || undefined;
    },
    refreshModelAvailability() {
      return refreshGroupSelf(true);
    },
    async refresh() {
      await refreshGroupSelf();
    },
  };

  const group = actions.get();

  return { actions, group, modelReadFailed };
};

export const useGroups = function () {
  const api = useUserApi();
  const loading = ref(false);
  const groups = ref<GroupOut[] | null>(null);

  async function getAllGroups() {
    loading.value = true;
    const { data } = await api.groups.getAll(1, -1, { orderBy: "name", orderDirection: "asc" });

    if (data) {
      groups.value = data.items;
    }
    else {
      groups.value = null;
    }

    loading.value = false;
  }

  async function refreshAllGroups() {
    await getAllGroups();
  }

  async function deleteGroup(id: string | number) {
    loading.value = true;
    const { data } = await api.groups.deleteOne(id);
    loading.value = false;
    await refreshAllGroups();
    return data;
  }

  async function createGroup(payload: GroupBase) {
    loading.value = true;
    const { data } = await api.groups.createOne(payload);

    if (data && groups.value) {
      groups.value.push(data);
    }
    loading.value = false;
  }

  // Initialize data on first call
  if (!groups.value) {
    getAllGroups();
  }

  return { groups, getAllGroups, refreshAllGroups, deleteGroup, createGroup };
};
