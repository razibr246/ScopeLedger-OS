"""Versioned YAML prompt package loader for ScopeLedger OS agents."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_PROMPTS_DIR = REPO_ROOT / "ai" / "prompts"


@dataclass(frozen=True)
class PromptPackage:
    """Validated versioned prompt definition loaded from YAML."""

    agent_name: str
    version: str
    model_tier: str
    system_prompt: str
    output_schema: dict[str, Any]
    safety_controls: tuple[str, ...]
    raw: dict[str, Any]


def load_prompt_package(
    agent_name: str,
    version: str = "v1",
    prompts_dir: Path | None = None,
) -> PromptPackage:
    """Load and validate a versioned prompt YAML file safely."""
    base = prompts_dir or DEFAULT_PROMPTS_DIR
    prompt_path = (base / agent_name / version / "prompt.yaml").resolve()
    base_resolved = base.resolve()
    if base_resolved not in prompt_path.parents:
        raise ValueError("Invalid prompt path traversal attempt")
    if not prompt_path.is_file():
        raise FileNotFoundError(f"Prompt package not found: {prompt_path}")

    with prompt_path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)

    if not isinstance(data, dict):
        raise ValueError(f"Prompt YAML must be a mapping: {prompt_path}")

    for required in ("agent", "version", "model_tier", "system_prompt"):
        if not data.get(required):
            raise ValueError(f"Missing required field '{required}' in {prompt_path}")

    return PromptPackage(
        agent_name=str(data["agent"]),
        version=str(data["version"]),
        model_tier=str(data["model_tier"]),
        system_prompt=str(data["system_prompt"]),
        output_schema=dict(data.get("output_schema") or {}),
        safety_controls=tuple(str(item) for item in (data.get("safety_controls") or ())),
        raw=data,
    )
