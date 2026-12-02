from unittest.mock import MagicMock
from uuid import uuid4

import pytest

from mealie.schema.group.ai_providers import AIPromptMode, AIPromptOverrideOut
from mealie.services.openai.openai import GLOBAL_PROMPT_NAME, OpenAIDataInjection, OpenAIService


def _make_mock_repos() -> MagicMock:
    provider_settings = MagicMock()
    provider_settings.ai_enabled = True
    provider_settings.default_provider_id = uuid4()
    provider_settings.audio_provider_id = None
    provider_settings.image_provider_id = None

    repos = MagicMock()
    repos.group_id = uuid4()
    repos.group_ai_provider_settings.get_one.return_value = provider_settings
    repos.group_ai_providers.get_one.return_value = MagicMock()
    return repos


@pytest.fixture()
def settings_stub(tmp_path, monkeypatch):
    prompts_dir = tmp_path / "prompts"
    (prompts_dir / "recipes").mkdir(parents=True)
    default_prompt = prompts_dir / "recipes" / "parse-recipe-ingredients.txt"
    default_prompt.write_text("DEFAULT PROMPT")

    monkeypatch.setattr(OpenAIService, "PROMPTS_DIR", prompts_dir)
    return prompts_dir


def test_get_prompt_default_only(settings_stub):
    svc = OpenAIService(_make_mock_repos())
    out = svc.get_prompt("recipes.parse-recipe-ingredients")
    assert out == "DEFAULT PROMPT"


def test_get_prompt_raises_when_no_files(settings_stub, monkeypatch):
    # Point PROMPTS_DIR to an empty temp folder (already done in fixture) but remove default file
    prompts_dir = OpenAIService.PROMPTS_DIR
    for p in prompts_dir.rglob("*.txt"):
        p.unlink()

    svc = OpenAIService(_make_mock_repos())
    with pytest.raises(OSError) as ei:
        svc.get_prompt("recipes.parse-recipe-ingredients")
    assert "Unable to load prompt" in str(ei.value)


def _make_override(name: str, mode: AIPromptMode, content: str) -> AIPromptOverrideOut:
    return AIPromptOverrideOut(id=uuid4(), name=name, mode=mode, content=content)


def _make_repos_with_overrides(*overrides: AIPromptOverrideOut) -> MagicMock:
    repos = _make_mock_repos()
    repos.group_ai_prompt_overrides.get_all.return_value = list(overrides)
    return repos


def test_get_prompt_append_adds_instructions_after_default(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override("recipes.parse-recipe-ingredients", AIPromptMode.append, "EXTRA"),
    )
    out = OpenAIService(repos).get_prompt("recipes.parse-recipe-ingredients")

    assert out.startswith("DEFAULT PROMPT\n")
    assert out.endswith("\nEXTRA")
    assert "take priority" in out


def test_get_prompt_override_replaces_default(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override("recipes.parse-recipe-ingredients", AIPromptMode.override, "OVERRIDE"),
    )
    out = OpenAIService(repos).get_prompt("recipes.parse-recipe-ingredients")
    assert out == "OVERRIDE"


def test_get_prompt_ignores_other_prompts_overrides(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override("recipes.build-recipe", AIPromptMode.override, "OVERRIDE"),
    )
    out = OpenAIService(repos).get_prompt("recipes.parse-recipe-ingredients")
    assert out == "DEFAULT PROMPT"


def test_get_prompt_global_instructions_come_before_prompt_instructions(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override("recipes.parse-recipe-ingredients", AIPromptMode.append, "PROMPT EXTRA"),
        _make_override(GLOBAL_PROMPT_NAME, AIPromptMode.append, "GLOBAL EXTRA"),
    )
    out = OpenAIService(repos).get_prompt("recipes.parse-recipe-ingredients")

    assert out.startswith("DEFAULT PROMPT\n")
    assert out.endswith("GLOBAL EXTRA\n\nPROMPT EXTRA")


def test_get_prompt_global_instructions_apply_to_overridden_prompt(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override("recipes.parse-recipe-ingredients", AIPromptMode.override, "OVERRIDE"),
        _make_override(GLOBAL_PROMPT_NAME, AIPromptMode.append, "GLOBAL EXTRA"),
    )
    out = OpenAIService(repos).get_prompt("recipes.parse-recipe-ingredients")

    assert out.startswith("OVERRIDE\n")
    assert out.endswith("\nGLOBAL EXTRA")
    assert "DEFAULT PROMPT" not in out


def test_get_prompt_data_injections_come_after_instructions(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override("recipes.parse-recipe-ingredients", AIPromptMode.override, "OVERRIDE"),
        _make_override(GLOBAL_PROMPT_NAME, AIPromptMode.append, "GLOBAL EXTRA"),
    )
    out = OpenAIService(repos).get_prompt(
        "recipes.parse-recipe-ingredients",
        data_injections=[OpenAIDataInjection(description="Units", value="cup")],
    )

    assert out.index("OVERRIDE") < out.index("GLOBAL EXTRA") < out.index("Units") < out.index("cup")


def test_get_prompt_system_prompt_skips_global_instructions(settings_stub):
    (OpenAIService.PROMPTS_DIR / "system").mkdir()
    (OpenAIService.PROMPTS_DIR / "system" / "compile-source.txt").write_text("SYSTEM PROMPT")
    repos = _make_repos_with_overrides(
        _make_override("system.compile-source", AIPromptMode.append, "PROMPT EXTRA"),
        _make_override(GLOBAL_PROMPT_NAME, AIPromptMode.append, "GLOBAL EXTRA"),
    )
    out = OpenAIService(repos).get_prompt("system.compile-source")

    assert out.startswith("SYSTEM PROMPT\n")
    assert out.endswith("\nPROMPT EXTRA")
    assert "GLOBAL EXTRA" not in out


def test_get_prompt_without_group_skips_overrides(settings_stub):
    repos = _make_repos_with_overrides(
        _make_override(GLOBAL_PROMPT_NAME, AIPromptMode.append, "GLOBAL EXTRA"),
    )
    repos.group_id = None
    out = OpenAIService(repos).get_prompt("recipes.parse-recipe-ingredients")

    assert out == "DEFAULT PROMPT"
    repos.group_ai_prompt_overrides.get_all.assert_not_called()
