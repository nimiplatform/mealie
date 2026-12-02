import pytest
from pydantic import ValidationError

from mealie.schema.group.ai_providers import AIProviderCreate, AIProviderSettingsOut
from mealie.services.nimi_kitchen import selections


class AIProviderCreateTests:
    """Legacy DB records may still exist in restored kitchens; never export their keys."""

    def test_valid_create(self):
        provider = AIProviderCreate(name="test", api_key="key", model="model")
        assert provider.name == "test"
        assert provider.timeout == 300
        assert provider.base_url is None

    @pytest.mark.parametrize("field", ["name", "api_key", "model"])
    def test_empty_field_raises(self, field: str):
        data = {"name": "test", "api_key": "key", "model": "model", field: ""}
        with pytest.raises(ValidationError):
            AIProviderCreate(**data)

    @pytest.mark.parametrize("timeout", [-1, -100])
    def test_negative_timeout_raises(self, timeout: int):
        with pytest.raises(ValidationError):
            AIProviderCreate(name="test", api_key="key", model="model", timeout=timeout)

    def test_zero_timeout_is_valid(self):
        assert AIProviderCreate(name="test", api_key="key", model="model", timeout=0).timeout == 0

    @pytest.mark.parametrize("base_url", ["", None])
    def test_base_url_empty_becomes_none(self, base_url: str | None):
        assert AIProviderCreate(name="test", api_key="key", model="model", base_url=base_url).base_url is None

    def test_api_key_excluded_from_serialization(self):
        provider = AIProviderCreate(name="test", api_key="secret", model="model")
        assert "api_key" not in provider.model_dump()
        assert "secret" not in provider.model_dump_json()


@pytest.mark.parametrize(
    ("selected", "text", "image", "audio"),
    [
        ([], False, False, False),
        (["text"], True, False, False),
        (["audio", "image"], False, False, False),
        (["text", "audio"], True, False, True),
        (["text", "image"], True, True, False),
    ],
)
def test_kitchen_reports_only_host_model_selections(selected, text, image, audio):
    settings = AIProviderSettingsOut(enrich_non_ai_imports=True)
    with selections.set(frozenset(selected)):
        assert settings.ai_enabled is text
        assert settings.image_provider_enabled is image
        assert settings.audio_provider_enabled is audio
        assert settings.enrich_non_ai_imports_enabled is text
