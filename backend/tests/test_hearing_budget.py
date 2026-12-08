from concurrent.futures import ThreadPoolExecutor

import pytest

from services.hearing_budget import HearingBudgetLimits, HearingBudgetRegistry


def limits() -> HearingBudgetLimits:
    return HearingBudgetLimits(
        messages=3,
        transcript_chars=10,
        audio_bytes=20,
        analysis_calls=4,
        analysis_input_chars=100,
        tts_chars=12,
        ttl_seconds=60,
    )


def test_budget_enforces_cumulative_limits_and_keeps_reconnect_usage() -> None:
    registry = HearingBudgetRegistry(limits=limits())

    assert registry.consume("user:h1", "messages", 2, owner="user")
    assert registry.consume("user:h1", "messages", 1, owner="user")
    assert not registry.consume("user:h1", "messages", 1, owner="user")
    assert registry.consume("user:h2", "messages", 3, owner="user")

    # The same stable user/hearing key retains usage across socket reconnects.
    assert not registry.consume("user:h1", "messages", 1, owner="user")


def test_concurrent_budget_reservations_cannot_overspend() -> None:
    registry = HearingBudgetRegistry(limits=limits())

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(
            pool.map(
                lambda _index: registry.consume("user:h1", "analysis_calls", 1, owner="user"),
                range(10),
            )
        )

    assert sum(results) == 4


def test_tts_exhaustion_can_degrade_without_blocking_other_metrics() -> None:
    registry = HearingBudgetRegistry(limits=limits())

    assert registry.consume("user:h1", "tts_chars", 12, owner="user")
    assert not registry.consume("user:h1", "tts_chars", 1, owner="user")
    assert registry.consume("user:h1", "transcript_chars", 10, owner="user")
    assert registry.consume("user:h1", "analysis_input_chars", 100, owner="user")
    assert not registry.consume("user:h1", "analysis_input_chars", 1, owner="user")


def test_owner_is_required() -> None:
    registry = HearingBudgetRegistry(limits=limits())

    with pytest.raises(ValueError):
        registry.consume("user:h1", "messages", 1, owner="")

    with pytest.raises(TypeError):
        registry.consume("user:h1", "messages", 1)  # ty: ignore[missing-argument]


def test_user_cap_evicts_only_that_users_oldest_sessions() -> None:
    registry = HearingBudgetRegistry(limits=limits(), max_sessions_per_user=2)

    assert registry.consume("user:old", "messages", 1, owner="user")
    assert registry.consume("user:mid", "messages", 1, owner="user")
    assert registry.consume("user:new", "messages", 1, owner="user")

    # The oldest of the user's own three entries was reclaimed; the newest two
    # keep their accumulated spend.
    assert "user:old" not in registry._usage
    assert registry.consume("user:mid", "messages", 2, owner="user")
    assert not registry.consume("user:mid", "messages", 1, owner="user")


def test_attacker_session_flood_cannot_reset_another_users_budget() -> None:
    registry = HearingBudgetRegistry(limits=limits(), max_sessions=64, max_sessions_per_user=2)

    # Victim has already spent 3 of 4 analysis calls.
    assert registry.consume("victim:h1", "analysis_calls", 3, owner="victim")
    assert not registry.consume("victim:h1", "analysis_calls", 2, owner="victim")

    # Six flood sessions: the attacker's own per-user cap reclaims their oldest
    # entries, so the global cap is never reached and the victim stays intact.
    for i in range(6):
        assert registry.consume(f"attacker:h{i}", "messages", 1, owner="attacker")

    assert "victim:h1" in registry._usage
    assert not registry.consume("victim:h1", "analysis_calls", 2, owner="victim")


def test_global_cap_evicts_globally_oldest_non_current_entry() -> None:
    registry = HearingBudgetRegistry(limits=limits(), max_sessions=2, max_sessions_per_user=8)

    assert registry.consume("a:h1", "messages", 1, owner="a")
    assert registry.consume("b:h1", "messages", 1, owner="b")
    assert registry.consume("a:h2", "messages", 1, owner="a")

    assert "a:h1" not in registry._usage
    assert "b:h1" in registry._usage
