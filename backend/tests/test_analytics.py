"""TDD unit test skeletons for Milestone 2 (pure Data Science modules).

Run from backend/:
    pytest
"""

import pandas as pd
import pytest

from app.analytics.e1rm import compute_e1rm_series, compute_effective_load, estimate_1rm
from app.analytics.fatigue import classify_acwr, compute_acwr_timeline, compute_rep_dropoff
from app.analytics.overload import WorkingSet, recommend_next_target
from app.analytics.plateau import detect_plateau
from app.analytics.volume import classify_volume_zone, compute_weekly_muscle_volume


def test_effective_load_for_weights_and_calisthenics():
    # Barbell (bw_load_factor=0.0) works even without bodyweight_kg
    assert compute_effective_load(80.0, bodyweight_kg=None, bw_load_factor=0.0) == pytest.approx(80.0)
    # Weighted Pull-Up (+10kg belt at 75kg BW)
    assert compute_effective_load(10.0, bodyweight_kg=75.0, bw_load_factor=1.0) == pytest.approx(85.0)
    # Band-Assisted Pull-Up (-15kg assistance at 75kg BW)
    assert compute_effective_load(-15.0, bodyweight_kg=75.0, bw_load_factor=1.0) == pytest.approx(60.0)
    # Standard Push-Up (~65% BW at 75kg BW)
    assert compute_effective_load(0.0, bodyweight_kg=75.0, bw_load_factor=0.65) == pytest.approx(48.75)

    # Validation guards
    with pytest.raises(ValueError, match="bodyweight_kg"):
        compute_effective_load(0.0, bodyweight_kg=None, bw_load_factor=1.0)
    with pytest.raises(ValueError, match="negative"):
        compute_effective_load(-80.0, bodyweight_kg=75.0, bw_load_factor=1.0)


def test_estimate_1rm_epley_brzycki_and_high_rep_fallback():
    assert estimate_1rm(100.0, 1) == pytest.approx(100.0)
    # Epley: 100 * (1 + 5/30) = 116.6667
    assert estimate_1rm(100.0, 5, formula="epley") == pytest.approx(116.67, abs=0.01)
    # Brzycki: 100 * (36 / (37 - 5)) = 112.5
    assert estimate_1rm(100.0, 5, formula="brzycki") == pytest.approx(112.5, abs=0.01)
    # High-rep guard (> 12 reps): Brzycki falls back to Epley instead of blowing up
    assert estimate_1rm(50.0, 15, formula="brzycki") == pytest.approx(
        estimate_1rm(50.0, 15, formula="epley")
    )


def test_compute_e1rm_series_excludes_warmups_and_tracks_rolling_pr():
    df = pd.DataFrame(
        [
            {"session_id": 1, "date": "2026-09-01", "set_type": "warmup", "weight_kg": 40.0, "reps": 10, "bodyweight_kg": 75.0},
            {"session_id": 1, "date": "2026-09-01", "set_type": "working", "weight_kg": 0.0, "reps": 8, "bodyweight_kg": 75.0},
            {"session_id": 2, "date": "2026-09-08", "set_type": "working", "weight_kg": 5.0, "reps": 8, "bodyweight_kg": 75.0},
            {"session_id": 3, "date": "2026-09-15", "set_type": "working", "weight_kg": 5.0, "reps": 6, "bodyweight_kg": 75.0},
        ]
    )
    series = compute_e1rm_series(df, bw_load_factor=1.0, formula="epley")
    assert list(series["session_id"]) == [1, 2, 3]
    # Session 1: 75 * (1 + 8/30) = 95.0; Session 2: 80 * (1 + 8/30) = 101.33; Session 3: 80 * (1 + 6/30) = 96.0
    assert list(series["best_e1rm"]) == [95.0, 101.33, 96.0]
    assert list(series["rolling_pr"]) == [95.0, 101.33, 101.33]


def test_weekly_muscle_volume_excludes_warmups_and_applies_fractional_credit():
    df = pd.DataFrame(
        [
            {"set_type": "warmup", "primary_muscle": "chest", "secondary_muscles": ["triceps"]},
            {"set_type": "working", "primary_muscle": "chest", "secondary_muscles": ["triceps"]},
            {"set_type": "working", "primary_muscle": "chest", "secondary_muscles": ["triceps"]},
        ]
    )
    summary = {row["muscle"]: row for row in compute_weekly_muscle_volume(df, weeks=1)}
    assert summary["chest"]["effective_sets"] == pytest.approx(2.0)
    assert summary["chest"]["zone"] == "under_mev"
    assert summary["triceps"]["effective_sets"] == pytest.approx(1.0)
    assert classify_volume_zone(5.5) == "under_mev"
    assert classify_volume_zone(12.0) == "optimal_mav"
    assert classify_volume_zone(19.0) == "high_mrv"


def test_double_progression_triggers_weight_increase():
    sets = [
        WorkingSet(weight_kg=80.0, reps=12, rir=2),
        WorkingSet(weight_kg=80.0, reps=12, rir=2),
        WorkingSet(weight_kg=80.0, reps=12, rir=2),
    ]
    decision = recommend_next_target(sets, rep_min=8, rep_max=12, load_increment_kg=2.5)
    assert decision.action == "increase_weight"
    assert decision.suggested_weight_kg == pytest.approx(82.5)
    assert decision.suggested_reps == 8


def test_calisthenics_progression_upgrade_and_isometric_hold():
    sets = [
        WorkingSet(weight_kg=0.0, reps=15, rir=2),
        WorkingSet(weight_kg=0.0, reps=15, rir=2),
        WorkingSet(weight_kg=0.0, reps=15, rir=2),
    ]
    decision = recommend_next_target(
        sets,
        rep_min=10,
        rep_max=15,
        load_increment_kg=0.0,
        next_progression="Archer Push-Up",
    )
    assert decision.action == "advance_progression"
    assert "Archer Push-Up" in decision.rationale

    # Isometric hold not yet at target -> push shortest hold +4s
    holds = [
        WorkingSet(weight_kg=0.0, duration_sec=24, rir=2),
        WorkingSet(weight_kg=0.0, duration_sec=22, rir=2),
        WorkingSet(weight_kg=0.0, duration_sec=20, rir=1),
    ]
    hold_decision = recommend_next_target(
        holds,
        rep_min=None,
        rep_max=None,
        target_duration_sec=30,
        load_increment_kg=0.0,
        next_progression="V-Sit Progression",
    )
    assert hold_decision.action == "increase_reps"
    assert hold_decision.suggested_duration_sec == 24


def test_detect_plateau_flags_flat_window_and_clears_rising_trend():
    flat_series = [100.0, 102.5, 105.0, 105.0, 104.5, 105.0, 104.8]
    result = detect_plateau(flat_series, window=5)
    assert result.is_plateau is True

    rising_series = [100.0, 102.5, 105.0, 107.5, 110.0, 112.5]
    rising = detect_plateau(rising_series, window=5)
    assert rising.is_plateau is False
    assert rising.slope_per_session > 0


def test_fatigue_helpers_and_acwr_timeline():
    assert classify_acwr(None) == "insufficient_data"
    assert classify_acwr(0.65) == "deload"
    assert classify_acwr(1.05) == "sweet_spot"
    assert classify_acwr(1.40) == "elevated"
    assert classify_acwr(1.65) == "spike_risk"
    assert compute_rep_dropoff([10, 9, 7]) == pytest.approx(0.30)

    # 35 days of steady training (1000 kg every other day) followed by 7 days of deload (300 kg)
    rows = []
    start = pd.Timestamp("2026-09-01")
    for day in range(0, 28, 2):
        rows.append({"date": start + pd.Timedelta(days=day), "daily_tonnage": 1000.0})
    for day in range(28, 35, 2):
        rows.append({"date": start + pd.Timedelta(days=day), "daily_tonnage": 300.0})
    tl = compute_acwr_timeline(pd.DataFrame(rows))
    assert len(tl) == 35
    assert tl.iloc[0]["band"] == "insufficient_data"
    assert tl.iloc[27]["band"] == "sweet_spot"
    assert tl.iloc[-1]["band"] == "deload"
