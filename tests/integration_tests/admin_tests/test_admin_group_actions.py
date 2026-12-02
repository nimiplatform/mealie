from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from mealie.core.config import get_app_settings
from mealie.repos.repository_factory import AllRepositories
from mealie.schema.user.user import GroupOut
from tests.fixtures.fixture_users import build_unique_user
from tests.utils import api_routes
from tests.utils.assertion_helpers import assert_ignore_keys
from tests.utils.factories import random_bool, random_string
from tests.utils.fixture_schemas import TestUser


def test_home_group_not_deletable(api_client: TestClient, admin_user: TestUser):
    response = api_client.delete(api_routes.admin_groups_item_id(admin_user.group_id), headers=admin_user.token)
    assert response.status_code == 400


def test_admin_group_routes_are_restricted(api_client: TestClient, unique_user: TestUser, admin_user: TestUser):
    response = api_client.get(api_routes.admin_groups, headers=unique_user.token)
    assert response.status_code == 403

    response = api_client.post(api_routes.admin_groups, json={}, headers=unique_user.token)
    assert response.status_code == 403

    response = api_client.get(api_routes.admin_groups_item_id(admin_user.group_id), headers=unique_user.token)
    assert response.status_code == 403

    response = api_client.get(api_routes.admin_users_item_id(admin_user.group_id), headers=unique_user.token)
    assert response.status_code == 403


def test_admin_create_group(api_client: TestClient, admin_user: TestUser):
    response = api_client.post(api_routes.admin_groups, json={"name": random_string()}, headers=admin_user.token)
    assert response.status_code == 201

    # verify preferences are set and the default household is created
    group = GroupOut.model_validate(response.json())
    assert group.preferences and len(group.households) == 1
    created_household = group.households[0]
    assert created_household.name == get_app_settings().DEFAULT_HOUSEHOLD

    response = api_client.get(api_routes.admin_households_item_id(created_household.id), headers=admin_user.token)
    assert response.status_code == 200
    assert response.json()["id"] == str(created_household.id)

    # verify no extra households are created
    response = api_client.get(api_routes.admin_households, headers=admin_user.token, params={"page": 1, "perPage": -1})
    assert response.status_code == 200
    items = response.json()["items"]
    filtered_item_ids: list[str] = []
    for item in items:
        if item["groupId"] == str(group.id):
            filtered_item_ids.append(item["id"])

    assert len(filtered_item_ids) == 1
    assert filtered_item_ids[0] == str(created_household.id)


def test_admin_update_group(api_client: TestClient, admin_user: TestUser, unique_user: TestUser):
    update_payload = {
        "id": unique_user.group_id,
        "name": "New Name",
        "preferences": {
            "privateGroup": random_bool(),
            "showAnnouncements": random_bool(),
        },
    }

    response = api_client.put(
        api_routes.admin_groups_item_id(unique_user.group_id),
        json=update_payload,
        headers=admin_user.token,
    )

    assert response.status_code == 200

    as_json = response.json()

    assert as_json["name"] == update_payload["name"]
    assert_ignore_keys(as_json["preferences"], update_payload["preferences"])  # type: ignore


def test_admin_update_group_name_only(api_client: TestClient, admin_user: TestUser, unique_user: TestUser):
    """Updating only the name leaves preferences and ai_provider_settings untouched."""
    new_name = random_string()
    response = api_client.put(
        api_routes.admin_groups_item_id(unique_user.group_id),
        json={"id": unique_user.group_id, "name": new_name},
        headers=admin_user.token,
    )
    assert response.status_code == 200
    assert response.json()["name"] == new_name


def test_admin_can_change_group_enrichment_but_cannot_select_models(
    api_client: TestClient, admin_user: TestUser, unique_user_fn_scoped: TestUser
):
    route = api_routes.admin_groups_item_id(unique_user_fn_scoped.group_id)
    group = api_client.get(route, headers=admin_user.token).json()
    payload = {"id": group["id"], "name": group["name"], "aiProviderSettings": {"defaultProviderId": None}}
    assert api_client.put(route, json=payload, headers=admin_user.token).status_code == 422
    for enabled in (True, False):
        payload["aiProviderSettings"] = {"enrichNonAiImports": enabled}
        assert api_client.put(route, json=payload, headers=admin_user.token).status_code == 200
        settings = api_client.get(route, headers=admin_user.token).json()["aiProviderSettings"]
        assert settings["enrichNonAiImports"] is enabled
        assert "defaultProviderId" not in settings and "providers" not in settings


def test_admin_delete_group(unfiltered_database: AllRepositories, api_client: TestClient, admin_user: TestUser):
    group = unfiltered_database.groups.create({"name": random_string()})
    response = api_client.delete(api_routes.admin_groups_item_id(group.id), headers=admin_user.token)
    assert response.status_code == 200

    response = api_client.get(api_routes.admin_groups_item_id(group.id), headers=admin_user.token)
    assert response.status_code == 404


def test_admin_delete_group_with_recipes(session: Session, api_client: TestClient, admin_user: TestUser):
    """https://github.com/mealie-recipes/mealie/issues/5007"""
    user = build_unique_user(session, random_string(), api_client)

    response = api_client.post(api_routes.recipes, json={"name": random_string()}, headers=user.token)
    assert response.status_code == 201

    response = api_client.delete(api_routes.admin_users_item_id(user.user_id), headers=admin_user.token)
    assert response.status_code == 200

    response = api_client.delete(api_routes.admin_groups_item_id(user.group_id), headers=admin_user.token)
    assert response.status_code == 200

    response = api_client.get(api_routes.admin_groups_item_id(user.group_id), headers=admin_user.token)
    assert response.status_code == 404
