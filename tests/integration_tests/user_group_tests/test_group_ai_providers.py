import pytest
from fastapi.testclient import TestClient

from tests.utils import api_routes
from tests.utils.fixture_schemas import TestUser


@pytest.mark.parametrize("path", ["/api/groups/ai-providers/providers", "/api/groups/ai-providers/providers/test"])
def test_group_cannot_create_or_test_a_private_model(path: str, api_client: TestClient, unique_user: TestUser):
    response = api_client.post(path, headers=unique_user.token, json={"name": "not a route", "apiKey": "unused"})
    assert response.status_code in {404, 405}


def test_enrichment_setting_is_separate_from_model_availability(
    api_client: TestClient, unique_user_fn_scoped: TestUser
):
    headers = unique_user_fn_scoped.token
    route = api_routes.groups_ai_providers_settings
    settings = api_client.get(route, headers=headers).json()
    assert not settings["aiEnabled"]
    assert api_client.put(route, json={"defaultProviderId": None}, headers=headers).status_code == 422
    saved = api_client.put(route, json={"enrichNonAiImports": True}, headers=headers)
    assert saved.status_code == 200
    result = api_client.get(route, headers=headers).json()
    assert result["enrichNonAiImports"] and not result["enrichNonAiImportsEnabled"]
