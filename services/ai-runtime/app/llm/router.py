"""Provider-agnostic tiered LLM router configuration, circuit breaker, and token/cost tracker."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Callable


class ModelTier(str, Enum):
    """Logical routing tiers independent of any single model vendor."""

    FAST = "fast"          # Classification, extraction, guardrails, routing
    STANDARD = "standard"  # Scope audits, bilingual drafting, summaries
    REASONING = "reasoning"  # Complex verification, forecasting, multi-step analysis


class CircuitState(str, Enum):
    """Standard three-state circuit breaker."""

    CLOSED = "closed"
    OPEN = "open"
    HALF_OPEN = "half_open"


@dataclass(frozen=True)
class ModelEndpointConfig:
    """Configuration for a single provider-backed model endpoint."""

    provider: str
    model_id: str
    tier: ModelTier
    input_cost_per_1m_cents: int
    output_cost_per_1m_cents: int
    max_tokens: int = 4096
    timeout_seconds: float = 30.0
    priority: int = 1
    api_key_env: str = ""
    base_url_env: str = ""
    enabled: bool = True

    def estimate_cost_cents(self, input_tokens: int, output_tokens: int) -> float:
        """Estimate token cost in USD cents using integer rates."""
        safe_in = max(0, int(input_tokens))
        safe_out = max(0, int(output_tokens))
        in_cost = (safe_in * self.input_cost_per_1m_cents) / 1_000_000
        out_cost = (safe_out * self.output_cost_per_1m_cents) / 1_000_000
        return round(in_cost + out_cost, 6)


@dataclass(frozen=True)
class CircuitBreakerConfig:
    """Failure threshold and recovery timing for provider circuit breakers."""

    failure_threshold: int = 3
    recovery_timeout_seconds: float = 60.0
    half_open_max_probes: int = 1


class CircuitBreaker:
    """Thread-safe three-state circuit breaker keyed per endpoint."""

    def __init__(
        self,
        config: CircuitBreakerConfig | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._config = config or CircuitBreakerConfig()
        self._clock = clock
        self._state = CircuitState.CLOSED
        self._failure_count = 0
        self._opened_at: float | None = None
        self._half_open_probes = 0
        self._lock = threading.Lock()

    @property
    def state(self) -> CircuitState:
        with self._lock:
            self._maybe_transition_to_half_open()
            return self._state

    @property
    def failure_count(self) -> int:
        with self._lock:
            return self._failure_count

    def _maybe_transition_to_half_open(self) -> None:
        if self._state != CircuitState.OPEN or self._opened_at is None:
            return
        if self._clock() - self._opened_at >= self._config.recovery_timeout_seconds:
            self._state = CircuitState.HALF_OPEN
            self._half_open_probes = 0

    def allow_request(self) -> bool:
        with self._lock:
            self._maybe_transition_to_half_open()
            if self._state == CircuitState.CLOSED:
                return True
            if self._state == CircuitState.HALF_OPEN:
                if self._half_open_probes < self._config.half_open_max_probes:
                    self._half_open_probes += 1
                    return True
                return False
            return False

    def record_success(self) -> None:
        with self._lock:
            self._state = CircuitState.CLOSED
            self._failure_count = 0
            self._opened_at = None
            self._half_open_probes = 0

    def record_failure(self) -> None:
        with self._lock:
            self._failure_count += 1
            if self._state == CircuitState.HALF_OPEN:
                self._state = CircuitState.OPEN
                self._opened_at = self._clock()
                self._half_open_probes = 0
                return
            if self._failure_count >= self._config.failure_threshold:
                self._state = CircuitState.OPEN
                self._opened_at = self._clock()
                self._half_open_probes = 0


@dataclass(frozen=True)
class UsageRecord:
    """Single LLM invocation accounting entry."""

    tenant_id: str
    agent_name: str
    provider: str
    model_id: str
    tier: ModelTier
    input_tokens: int
    output_tokens: int
    cost_cents: float
    latency_ms: int
    timestamp: float = field(default_factory=time.time)


class TokenCostTracker:
    """Thread-safe in-memory token and cost aggregator scoped by tenant and agent."""

    def __init__(self) -> None:
        self._records: list[UsageRecord] = []
        self._lock = threading.Lock()

    def record(self, entry: UsageRecord) -> UsageRecord:
        if not entry.tenant_id or not entry.tenant_id.strip():
            raise ValueError("tenant_id is required for usage accounting")
        with self._lock:
            self._records.append(entry)
        return entry

    def summary(self, tenant_id: str | None = None) -> dict[str, object]:
        with self._lock:
            rows = (
                [r for r in self._records if r.tenant_id == tenant_id]
                if tenant_id is not None
                else list(self._records)
            )

        total_input = sum(r.input_tokens for r in rows)
        total_output = sum(r.output_tokens for r in rows)
        total_cost_cents = round(sum(r.cost_cents for r in rows), 6)
        by_provider: dict[str, dict[str, float | int]] = {}
        by_tier: dict[str, dict[str, float | int]] = {}

        for r in rows:
            p = by_provider.setdefault(
                r.provider,
                {"requests": 0, "input_tokens": 0, "output_tokens": 0, "cost_cents": 0.0},
            )
            p["requests"] = int(p["requests"]) + 1
            p["input_tokens"] = int(p["input_tokens"]) + r.input_tokens
            p["output_tokens"] = int(p["output_tokens"]) + r.output_tokens
            p["cost_cents"] = round(float(p["cost_cents"]) + r.cost_cents, 6)

            t = by_tier.setdefault(
                r.tier.value,
                {"requests": 0, "input_tokens": 0, "output_tokens": 0, "cost_cents": 0.0},
            )
            t["requests"] = int(t["requests"]) + 1
            t["input_tokens"] = int(t["input_tokens"]) + r.input_tokens
            t["output_tokens"] = int(t["output_tokens"]) + r.output_tokens
            t["cost_cents"] = round(float(t["cost_cents"]) + r.cost_cents, 6)

        return {
            "tenant_id": tenant_id,
            "total_requests": len(rows),
            "total_input_tokens": total_input,
            "total_output_tokens": total_output,
            "total_cost_cents": total_cost_cents,
            "by_provider": by_provider,
            "by_tier": by_tier,
        }


def default_tiered_endpoints() -> list[ModelEndpointConfig]:
    """Provider-agnostic default routing table with multi-vendor failover."""
    return [
        ModelEndpointConfig(
            provider="openai",
            model_id="gpt-4.1-mini",
            tier=ModelTier.FAST,
            input_cost_per_1m_cents=40,
            output_cost_per_1m_cents=160,
            max_tokens=4096,
            timeout_seconds=15.0,
            priority=1,
            api_key_env="OPENAI_API_KEY",
        ),
        ModelEndpointConfig(
            provider="anthropic",
            model_id="claude-haiku-4-5",
            tier=ModelTier.FAST,
            input_cost_per_1m_cents=80,
            output_cost_per_1m_cents=400,
            max_tokens=4096,
            timeout_seconds=15.0,
            priority=2,
            api_key_env="ANTHROPIC_API_KEY",
        ),
        ModelEndpointConfig(
            provider="google",
            model_id="gemini-2.5-flash",
            tier=ModelTier.FAST,
            input_cost_per_1m_cents=30,
            output_cost_per_1m_cents=250,
            max_tokens=4096,
            timeout_seconds=15.0,
            priority=3,
            api_key_env="GOOGLE_API_KEY",
        ),
        ModelEndpointConfig(
            provider="anthropic",
            model_id="claude-sonnet-4-5",
            tier=ModelTier.STANDARD,
            input_cost_per_1m_cents=300,
            output_cost_per_1m_cents=1500,
            max_tokens=8192,
            timeout_seconds=45.0,
            priority=1,
            api_key_env="ANTHROPIC_API_KEY",
        ),
        ModelEndpointConfig(
            provider="openai",
            model_id="gpt-4.1",
            tier=ModelTier.STANDARD,
            input_cost_per_1m_cents=200,
            output_cost_per_1m_cents=800,
            max_tokens=8192,
            timeout_seconds=45.0,
            priority=2,
            api_key_env="OPENAI_API_KEY",
        ),
        ModelEndpointConfig(
            provider="google",
            model_id="gemini-2.5-pro",
            tier=ModelTier.STANDARD,
            input_cost_per_1m_cents=125,
            output_cost_per_1m_cents=1000,
            max_tokens=8192,
            timeout_seconds=45.0,
            priority=3,
            api_key_env="GOOGLE_API_KEY",
        ),
        ModelEndpointConfig(
            provider="anthropic",
            model_id="claude-opus-4-1",
            tier=ModelTier.REASONING,
            input_cost_per_1m_cents=1500,
            output_cost_per_1m_cents=7500,
            max_tokens=16384,
            timeout_seconds=90.0,
            priority=1,
            api_key_env="ANTHROPIC_API_KEY",
        ),
        ModelEndpointConfig(
            provider="openai",
            model_id="o3",
            tier=ModelTier.REASONING,
            input_cost_per_1m_cents=1000,
            output_cost_per_1m_cents=4000,
            max_tokens=16384,
            timeout_seconds=90.0,
            priority=2,
            api_key_env="OPENAI_API_KEY",
        ),
    ]


class TieredLLMRouter:
    """Routes logical tiers to healthy model endpoints with failover and usage tracking."""

    def __init__(
        self,
        endpoints: list[ModelEndpointConfig] | None = None,
        breaker_config: CircuitBreakerConfig | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._endpoints = list(endpoints if endpoints is not None else default_tiered_endpoints())
        self._breaker_config = breaker_config or CircuitBreakerConfig()
        self._breakers: dict[str, CircuitBreaker] = {
            self._endpoint_key(ep): CircuitBreaker(self._breaker_config, clock=clock)
            for ep in self._endpoints
        }
        self.tracker = TokenCostTracker()

    @staticmethod
    def _endpoint_key(ep: ModelEndpointConfig) -> str:
        return f"{ep.provider}:{ep.model_id}:{ep.tier.value}"

    def candidates_for_tier(self, tier: ModelTier) -> list[ModelEndpointConfig]:
        return sorted(
            (ep for ep in self._endpoints if ep.enabled and ep.tier == tier),
            key=lambda ep: ep.priority,
        )

    def select_endpoint(self, tier: ModelTier) -> ModelEndpointConfig | None:
        """Select the highest-priority endpoint in tier whose circuit allows traffic."""
        for ep in self.candidates_for_tier(tier):
            breaker = self._breakers[self._endpoint_key(ep)]
            if breaker.allow_request():
                return ep
        return None

    def record_success(
        self,
        endpoint: ModelEndpointConfig,
        *,
        tenant_id: str,
        agent_name: str,
        input_tokens: int,
        output_tokens: int,
        latency_ms: int,
    ) -> UsageRecord:
        self._breakers[self._endpoint_key(endpoint)].record_success()
        cost_cents = endpoint.estimate_cost_cents(input_tokens, output_tokens)
        entry = UsageRecord(
            tenant_id=tenant_id,
            agent_name=agent_name,
            provider=endpoint.provider,
            model_id=endpoint.model_id,
            tier=endpoint.tier,
            input_tokens=max(0, int(input_tokens)),
            output_tokens=max(0, int(output_tokens)),
            cost_cents=cost_cents,
            latency_ms=max(0, int(latency_ms)),
        )
        return self.tracker.record(entry)

    def record_failure(self, endpoint: ModelEndpointConfig) -> None:
        self._breakers[self._endpoint_key(endpoint)].record_failure()

    def health_snapshot(self) -> dict[str, object]:
        tiers: dict[str, list[dict[str, object]]] = {}
        for ep in self._endpoints:
            key = self._endpoint_key(ep)
            breaker = self._breakers[key]
            tiers.setdefault(ep.tier.value, []).append(
                {
                    "provider": ep.provider,
                    "model_id": ep.model_id,
                    "priority": ep.priority,
                    "enabled": ep.enabled,
                    "circuit_state": breaker.state.value,
                    "failure_count": breaker.failure_count,
                }
            )
        return {"tiers": tiers}
