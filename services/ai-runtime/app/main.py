"""FastAPI entrypoint for the ScopeLedger OS AI Runtime.

Exposes:
- GET  /healthz                 Liveness probe
- GET  /readyz                  Readiness probe (router & prompt packages)
- POST /v1/policy/evaluate      Deterministic fail-closed release policy gate
- POST /v1/scope-guard/check    Untrusted-data delimited scope-creep classifier
- POST /v1/compliance/erq-pack  Bangladesh Bank July 2026 50% ERQ proof-pack generator
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.agents.scope_guard import SOWClause, check_scope_creep
from app.compliance.erq_pack import generate_erq_proof_pack
from app.llm.router import TieredLLMRouter
from app.policy.release_gate import (
    MIN_WEIGHTED_SCORE_PERCENT,
    CriterionPriority,
    LockedCriterion,
    evaluate_release_gate,
)
from app.prompts import DEFAULT_PROMPTS_DIR

router = TieredLLMRouter()

app = FastAPI(
    title="ScopeLedger OS AI Runtime",
    version="0.1.0",
    description=(
        "Deterministic release policy gate, prompt-injection-resilient scope-guard classifier, "
        "Bangladesh Bank July 2026 50% ERQ compliance pack generator, and tiered LLM router."
    ),
)


class LockedCriterionInput(BaseModel):
    criterion_id: str = Field(..., min_length=1, max_length=128)
    title: str = Field(..., min_length=1, max_length=500)
    priority: Literal["MUST", "OPTIONAL"] = "MUST"


class PolicyEvaluateRequest(BaseModel):
    locked_criteria: list[LockedCriterionInput]
    verdicts: dict[str, Any] | list[dict[str, Any]]
    min_weighted_score_percent: float = Field(
        default=MIN_WEIGHTED_SCORE_PERCENT,
        ge=0.0,
        le=100.0,
    )


class SOWClauseInput(BaseModel):
    clause_id: str = Field(..., min_length=1, max_length=128)
    section: str = Field(..., min_length=1, max_length=128)
    text: str = Field(..., min_length=1, max_length=4000)
    is_exclusion: bool = False


class ScopeGuardCheckRequest(BaseModel):
    request_text: str = Field(..., min_length=1, max_length=8000)
    sow_clauses: list[SOWClauseInput] = Field(..., min_length=1)


class ERQPackRequest(BaseModel):
    tenant_id: str = Field(..., min_length=1, max_length=128)
    invoice_id: str = Field(..., min_length=1, max_length=128)
    exporter_name: str = Field(..., min_length=1, max_length=256)
    importer_name: str = Field(..., min_length=1, max_length=256)
    gross_amount_usd_cents: int = Field(..., ge=0)
    fx_rate_bdt_per_usd: str = Field(default="122.0000", min_length=1, max_length=32)
    export_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    milestone_id: str | None = Field(default=None, max_length=128)
    purpose_code: str = Field(default="SOFTWARE_EXPORT_ITES", min_length=1, max_length=64)
    evidence_hashes: dict[str, str] = Field(default_factory=dict)
    generated_at: str | None = None


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok", "service": "scopeledger-ai-runtime"}


@app.get("/readyz")
def readyz() -> dict[str, Any]:
    required_agents = (
        "supervisor",
        "scope_auditor",
        "verifier",
        "forecaster",
        "bilingual_comms",
    )
    prompts_ready = {
        agent: (DEFAULT_PROMPTS_DIR / agent / "v1" / "prompt.yaml").is_file()
        for agent in required_agents
    }
    ready = all(prompts_ready.values())
    return {
        "status": "ready" if ready else "degraded",
        "prompts_ready": prompts_ready,
        "llm_router": router.health_snapshot(),
    }


@app.post("/v1/policy/evaluate")
def policy_evaluate(payload: PolicyEvaluateRequest) -> dict[str, Any]:
    criteria = [
        LockedCriterion(
            criterion_id=c.criterion_id,
            title=c.title,
            priority=CriterionPriority(c.priority),
        )
        for c in payload.locked_criteria
    ]
    decision = evaluate_release_gate(
        criteria,
        payload.verdicts,
        min_weighted_score_percent=payload.min_weighted_score_percent,
    )
    return decision.to_dict()


@app.post("/v1/scope-guard/check")
def scope_guard_check(payload: ScopeGuardCheckRequest) -> dict[str, Any]:
    clauses = [
        SOWClause(
            clause_id=c.clause_id,
            section=c.section,
            text=c.text,
            is_exclusion=c.is_exclusion,
        )
        for c in payload.sow_clauses
    ]
    result = check_scope_creep(payload.request_text, clauses)
    return result.to_dict()


@app.post("/v1/compliance/erq-pack")
def compliance_erq_pack(payload: ERQPackRequest) -> dict[str, Any]:
    try:
        pack = generate_erq_proof_pack(
            tenant_id=payload.tenant_id,
            invoice_id=payload.invoice_id,
            exporter_name=payload.exporter_name,
            importer_name=payload.importer_name,
            gross_amount_usd_cents=payload.gross_amount_usd_cents,
            fx_rate_bdt_per_usd=payload.fx_rate_bdt_per_usd,
            export_date=payload.export_date,
            milestone_id=payload.milestone_id,
            purpose_code=payload.purpose_code,
            evidence_hashes=payload.evidence_hashes,
            generated_at=payload.generated_at,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return pack.to_dict()
