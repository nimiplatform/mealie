from fastapi.testclient import TestClient

from tests.utils.fixture_schemas import TestUser


def test_admin_has_no_private_inference_route(api_client: TestClient, admin_user: TestUser):
    for path in (
        f"/api/admin/groups/{admin_user.group_id}/ai-providers/providers",
        f"/api/admin/debug/openai/{admin_user.group_id}",
    ):
        response = api_client.post(path, headers=admin_user.token, json={"apiKey": "unused"})
        assert response.status_code in {404, 405}
