"""Fractional weekly muscle-group volume & hypertrophy zone classification."""

from collections import defaultdict
from typing import Literal, Optional

import pandas as pd

VolumeZone = Literal["under_mev", "optimal_mav", "high_mrv"]

# Default hypertrophy set-volume landmarks (effective sets per week).
DEFAULT_MEV_SETS = 6.0
DEFAULT_MRV_SETS = 18.0


def classify_volume_zone(
    effective_sets: float,
    mev: float = DEFAULT_MEV_SETS,
    mrv: float = DEFAULT_MRV_SETS,
) -> VolumeZone:
    """Classify weekly effective sets into under_mev, optimal_mav, or high_mrv."""
    if effective_sets < 0.0:
        raise ValueError(f"effective_sets must be >= 0, got {effective_sets}.")
    if mev > mrv:
        raise ValueError(f"mev ({mev}) cannot exceed mrv ({mrv}).")

    if effective_sets < mev:
        return "under_mev"
    if effective_sets > mrv:
        return "high_mrv"
    return "optimal_mav"


def compute_weekly_muscle_volume(
    sets_df: pd.DataFrame,
    weeks: int = 1,
    secondary_weight: float = 0.5,
    all_muscles: Optional[list[str]] = None,
) -> list[dict]:
    """Aggregate fractional effective working sets per muscle group.

    Expected input columns:
        ['set_type', 'primary_muscle', 'secondary_muscles']
        where 'secondary_muscles' is a list[str] per row.

    Rules:
        - Exclude set_type == 'warmup'.
        - Add +1.0 set to primary_muscle.
        - Add +secondary_weight (0.5) to each distinct muscle in secondary_muscles
          (excluding primary_muscle to avoid double-counting).
        - Divide totals by `weeks` to get average weekly effective sets.

    Returns:
        List of dicts sorted by effective_sets desc:
        [{'muscle': str, 'effective_sets': float, 'zone': VolumeZone}, ...]
    """
    if weeks < 1:
        raise ValueError(f"weeks must be >= 1, got {weeks}.")
    if not (0.0 <= secondary_weight <= 1.0):
        raise ValueError(f"secondary_weight must be within [0.0, 1.0], got {secondary_weight}.")

    totals: dict[str, float] = defaultdict(float)
    if all_muscles:
        for muscle in all_muscles:
            totals[muscle] = 0.0

    if not sets_df.empty:
        working = sets_df[sets_df["set_type"] != "warmup"]
        for primary, secondaries in zip(working["primary_muscle"], working["secondary_muscles"]):
            if primary:
                totals[str(primary)] += 1.0
            if isinstance(secondaries, (list, tuple, set)):
                for sec in dict.fromkeys(secondaries):
                    sec_str = str(sec)
                    if sec_str and sec_str != str(primary):
                        totals[sec_str] += secondary_weight

    results = []
    for muscle, total_sets in totals.items():
        weekly_avg = round(total_sets / weeks, 2)
        results.append(
            {
                "muscle": muscle,
                "effective_sets": weekly_avg,
                "zone": classify_volume_zone(weekly_avg),
            }
        )

    results.sort(key=lambda item: (-item["effective_sets"], item["muscle"]))
    return results
