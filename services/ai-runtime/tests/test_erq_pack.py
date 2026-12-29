"""Unit tests for Bangladesh Bank July 2026 50% ERQ split calculator & SHA-256 manifest."""

from __future__ import annotations

import unittest

from app.compliance.erq_pack import (
    CIRCULAR_REFERENCE,
    compute_erq_split,
    generate_erq_proof_pack,
    verify_manifest_hash,
)


class ERQPackTests(unittest.TestCase):
    def test_exact_even_minor_unit_split(self) -> None:
        # $10,000.00 = 1_000_000 cents -> 500_000 USD ERQ + 500_000 converted @ 122.50 = 61_250_000 poisha (৳612,500.00)
        split = compute_erq_split(1_000_000, fx_rate_bdt_per_usd="122.50")
        self.assertEqual(split.erq_retained_usd_cents, 500_000)
        self.assertEqual(split.bdt_conversion_source_usd_cents, 500_000)
        self.assertEqual(
            split.erq_retained_usd_cents + split.bdt_conversion_source_usd_cents,
            split.gross_amount_usd_cents,
        )
        self.assertEqual(split.rounding_remainder_usd_cents, 0)
        self.assertEqual(split.bdt_encashed_poisha, 61_250_000)
        self.assertEqual(split.policy_reference, CIRCULAR_REFERENCE)

    def test_exact_odd_minor_unit_split_conserves_every_cent(self) -> None:
        # 101 cents -> 50 cents ERQ + 51 cents BDT source (1 cent remainder preserved)
        split = compute_erq_split(101, fx_rate_bdt_per_usd="122.00")
        self.assertEqual(split.erq_retained_usd_cents, 50)
        self.assertEqual(split.bdt_conversion_source_usd_cents, 51)
        self.assertEqual(split.rounding_remainder_usd_cents, 1)
        self.assertEqual(
            split.erq_retained_usd_cents + split.bdt_conversion_source_usd_cents,
            101,
        )
        self.assertEqual(split.bdt_encashed_poisha, 6_222)

    def test_zero_amount_split(self) -> None:
        split = compute_erq_split(0, fx_rate_bdt_per_usd="120.00")
        self.assertEqual(split.erq_retained_usd_cents, 0)
        self.assertEqual(split.bdt_conversion_source_usd_cents, 0)
        self.assertEqual(split.bdt_encashed_poisha, 0)

    def test_rejects_float_or_negative_amounts(self) -> None:
        with self.assertRaises(ValueError):
            compute_erq_split(100.5)  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            compute_erq_split(-1)
        with self.assertRaises(ValueError):
            compute_erq_split(True)  # type: ignore[arg-type]
        with self.assertRaises(ValueError):
            compute_erq_split(1000, fx_rate_bdt_per_usd="0")

    def test_manifest_sha256_is_deterministic_and_tamper_evident(self) -> None:
        common = dict(
            tenant_id="tenant-bd-001",
            invoice_id="INV-2026-0042",
            milestone_id="MS-02",
            exporter_name="Dhaka Cloud Systems Ltd.",
            importer_name="Acme Corp US",
            gross_amount_usd_cents=250_005,
            fx_rate_bdt_per_usd="122.25",
            export_date="2026-07-15",
            evidence_hashes={"sow": "abc123", "invoice": "def456"},
            generated_at="2026-07-15T10:00:00Z",
        )
        pack_a = generate_erq_proof_pack(**common)
        # Same evidence hashes passed in different insertion order -> identical SHA-256!
        common_reordered = dict(common)
        common_reordered["evidence_hashes"] = {"invoice": "def456", "sow": "abc123"}
        pack_b = generate_erq_proof_pack(**common_reordered)

        self.assertEqual(pack_a.pack_id, pack_b.pack_id)
        self.assertEqual(pack_a.manifest_sha256, pack_b.manifest_sha256)
        self.assertEqual(len(pack_a.manifest_sha256), 64)

        pack_dict = pack_a.to_dict()
        self.assertTrue(verify_manifest_hash(pack_dict))

        # Tampering with a single minor unit breaks hash verification.
        tampered = dict(pack_dict)
        tampered["split"] = dict(pack_dict["split"])
        tampered["split"]["erq_retained_usd_cents"] += 1
        self.assertFalse(verify_manifest_hash(tampered))


if __name__ == "__main__":
    unittest.main()
