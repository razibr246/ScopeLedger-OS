"""Bangladesh Bank July 2026 FEPD-1 Circular No. 22 ERQ Proof-Pack generator.

Implements exact integer minor-unit arithmetic for the 50% USD Exporter's
Retention Quota (ERQ) / 50% BDT encashment split, plus a canonical SHA-256
hash manifest over the pack contents for tamper-evident auditability.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

CIRCULAR_REFERENCE = "Bangladesh Bank FEPD-1 Circular No. 22 (July 2026)"
ERQ_RETENTION_BPS = 5000  # 50.00%
BDT_ENCASHMENT_BPS = 5000  # 50.00%
BPS_DENOMINATOR = 10_000


@dataclass(frozen=True)
class ERQSplitBreakdown:
    """Exact integer minor-unit split for export proceeds under 50/50 ERQ policy."""

    gross_amount_usd_cents: int
    erq_retained_usd_cents: int
    bdt_conversion_source_usd_cents: int
    fx_rate_bdt_per_usd: str
    bdt_encashed_poisha: int
    rounding_remainder_usd_cents: int
    policy_reference: str = CIRCULAR_REFERENCE

    def to_dict(self) -> dict[str, Any]:
        return {
            "gross_amount_usd_cents": self.gross_amount_usd_cents,
            "erq_retained_usd_cents": self.erq_retained_usd_cents,
            "bdt_conversion_source_usd_cents": self.bdt_conversion_source_usd_cents,
            "fx_rate_bdt_per_usd": self.fx_rate_bdt_per_usd,
            "bdt_encashed_poisha": self.bdt_encashed_poisha,
            "rounding_remainder_usd_cents": self.rounding_remainder_usd_cents,
            "erq_ratio_bps": ERQ_RETENTION_BPS,
            "bdt_ratio_bps": BDT_ENCASHMENT_BPS,
            "policy_reference": self.policy_reference,
        }


@dataclass(frozen=True)
class ERQProofPack:
    """Immutable ERQ compliance proof pack with deterministic SHA-256 manifest hash."""

    manifest_version: str
    pack_id: str
    tenant_id: str
    invoice_id: str
    milestone_id: str | None
    exporter_name: str
    importer_name: str
    export_date: str
    purpose_code: str
    generated_at: str
    split: ERQSplitBreakdown
    evidence_hashes: dict[str, str]
    manifest_payload: dict[str, Any]
    manifest_sha256: str

    def to_dict(self) -> dict[str, Any]:
        return {
            **self.manifest_payload,
            "manifest_sha256": self.manifest_sha256,
        }


def compute_erq_split(
    gross_amount_usd_cents: int,
    fx_rate_bdt_per_usd: str | int | Decimal = "122.0000",
) -> ERQSplitBreakdown:
    """Calculate the exact 50% USD ERQ / 50% BDT split using integer minor units.

    Odd cent rule (deterministic, conservation-preserving):
    - `erq_retained_usd_cents = gross_amount_usd_cents // 2`
    - `bdt_conversion_source_usd_cents = gross_amount_usd_cents - erq_retained_usd_cents`
    So `erq_retained_usd_cents + bdt_conversion_source_usd_cents == gross_amount_usd_cents`
    ALWAYS holds with zero lost cents.
    """
    if isinstance(gross_amount_usd_cents, bool) or not isinstance(gross_amount_usd_cents, int):
        raise ValueError("gross_amount_usd_cents must be an integer in USD minor units (cents)")
    if gross_amount_usd_cents < 0:
        raise ValueError("gross_amount_usd_cents must be non-negative")

    rate = Decimal(str(fx_rate_bdt_per_usd))
    if rate <= 0:
        raise ValueError("fx_rate_bdt_per_usd must be positive")

    # Floor half to USD ERQ; any 1-cent remainder flows into BDT encashment so sum is exact.
    erq_retained_usd_cents = (gross_amount_usd_cents * ERQ_RETENTION_BPS) // BPS_DENOMINATOR
    bdt_source_usd_cents = gross_amount_usd_cents - erq_retained_usd_cents
    remainder = bdt_source_usd_cents - erq_retained_usd_cents

    # 1 USD cent == 1 BDT poisha * FX rate (both currencies have 100 minor units).
    bdt_encashed_poisha = int(
        (Decimal(bdt_source_usd_cents) * rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    )

    return ERQSplitBreakdown(
        gross_amount_usd_cents=gross_amount_usd_cents,
        erq_retained_usd_cents=erq_retained_usd_cents,
        bdt_conversion_source_usd_cents=bdt_source_usd_cents,
        fx_rate_bdt_per_usd=f"{rate.normalize():f}" if rate == rate.to_integral() else str(rate),
        bdt_encashed_poisha=bdt_encashed_poisha,
        rounding_remainder_usd_cents=remainder,
    )


def canonical_manifest_json(payload: dict[str, Any]) -> str:
    """Serialize manifest deterministically with sorted keys and compact separators."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def compute_manifest_sha256(payload: dict[str, Any]) -> str:
    """Return the hex SHA-256 digest of the canonical manifest JSON."""
    serialized = canonical_manifest_json(payload).encode("utf-8")
    return hashlib.sha256(serialized).hexdigest()


def verify_manifest_hash(pack_dict: dict[str, Any]) -> bool:
    """Verify that a proof pack dict matches its embedded SHA-256 manifest digest."""
    expected = pack_dict.get("manifest_sha256")
    if not isinstance(expected, str) or len(expected) != 64:
        return False
    body = {k: v for k, v in pack_dict.items() if k != "manifest_sha256"}
    actual = compute_manifest_sha256(body)
    return hmac.compare_digest(expected.lower(), actual.lower())


def generate_erq_proof_pack(
    *,
    tenant_id: str,
    invoice_id: str,
    exporter_name: str,
    importer_name: str,
    gross_amount_usd_cents: int,
    fx_rate_bdt_per_usd: str | int | Decimal = "122.0000",
    export_date: str,
    milestone_id: str | None = None,
    purpose_code: str = "SOFTWARE_EXPORT_ITES",
    evidence_hashes: dict[str, str] | None = None,
    generated_at: str | None = None,
) -> ERQProofPack:
    """Build a deterministic ERQ Proof Pack and sign its canonical manifest with SHA-256."""
    for field_name, value in (
        ("tenant_id", tenant_id),
        ("invoice_id", invoice_id),
        ("exporter_name", exporter_name),
        ("importer_name", importer_name),
        ("export_date", export_date),
    ):
        if not value or not value.strip():
            raise ValueError(f"{field_name} is required and cannot be blank")

    split = compute_erq_split(gross_amount_usd_cents, fx_rate_bdt_per_usd)
    ts = generated_at or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    sorted_evidence = dict(sorted((evidence_hashes or {}).items()))

    seed = f"{tenant_id}:{invoice_id}:{milestone_id or ''}:{export_date}:{gross_amount_usd_cents}"
    pack_id = "erq_" + hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16]

    manifest_payload: dict[str, Any] = {
        "manifest_version": "1.0",
        "pack_id": pack_id,
        "regulatory_framework": CIRCULAR_REFERENCE,
        "tenant_id": tenant_id.strip(),
        "invoice_id": invoice_id.strip(),
        "milestone_id": milestone_id.strip() if milestone_id else None,
        "exporter_name": exporter_name.strip(),
        "importer_name": importer_name.strip(),
        "export_date": export_date.strip(),
        "purpose_code": purpose_code.strip(),
        "generated_at": ts,
        "split": split.to_dict(),
        "evidence_hashes": sorted_evidence,
    }
    digest = compute_manifest_sha256(manifest_payload)

    return ERQProofPack(
        manifest_version="1.0",
        pack_id=pack_id,
        tenant_id=tenant_id.strip(),
        invoice_id=invoice_id.strip(),
        milestone_id=milestone_id.strip() if milestone_id else None,
        exporter_name=exporter_name.strip(),
        importer_name=importer_name.strip(),
        export_date=export_date.strip(),
        purpose_code=purpose_code.strip(),
        generated_at=ts,
        split=split,
        evidence_hashes=sorted_evidence,
        manifest_payload=manifest_payload,
        manifest_sha256=digest,
    )
