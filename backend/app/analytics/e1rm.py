"""Estimated 1-Rep Max (e1RM), effective bodyweight load, and strength progression."""

from typing import Literal, Optional

import pandas as pd

FormulaName = Literal["epley", "brzycki"]

E1RM_OUTPUT_COLUMNS = [
    "session_id",
    "date",
    "best_e1rm",
    "rolling_pr",
    "top_effective_load_kg",
    "top_reps",
]


def compute_effective_load(
    weight_kg: float,
    bodyweight_kg: Optional[float] = None,
    bw_load_factor: float = 0.0,
) -> float:
    """Compute true resistance moved in kg for both weighted and calisthenics sets.

    Formula:
        effective_load = (bodyweight_kg * bw_load_factor) + weight_kg

    Examples:
        - Barbell Bench (bw_load_factor=0.0, weight_kg=80) -> 80.0 kg
        - Pure Pull-Up (bw_load_factor=1.0, bw=75, weight_kg=0) -> 75.0 kg
        - Weighted Dip (bw_load_factor=1.0, bw=75, weight_kg=+15) -> 90.0 kg
        - Band-Assisted Pull-Up (bw_load_factor=1.0, bw=75, weight_kg=-15) -> 60.0 kg
        - Push-Up (bw_load_factor=0.65, bw=75, weight_kg=0) -> 48.75 kg

    Raises:
        ValueError: if bw_load_factor is outside [0, 1], bodyweight_kg is missing/non-positive
            when bw_load_factor > 0, or resulting effective load is negative.
    """
    if not (0.0 <= bw_load_factor <= 1.0):
        raise ValueError(f"bw_load_factor must be within [0.0, 1.0], got {bw_load_factor}.")

    bw_component = 0.0
    if bw_load_factor > 0.0:
        if bodyweight_kg is None or pd.isna(bodyweight_kg) or bodyweight_kg <= 0.0:
            raise ValueError(
                "bodyweight_kg (> 0) is required when bw_load_factor > 0."
            )
        bw_component = float(bodyweight_kg) * float(bw_load_factor)

    effective_load = bw_component + float(weight_kg)
    if effective_load < 0.0:
        raise ValueError(
            f"Computed effective load cannot be negative ({effective_load:.2f} kg). "
            "Check assistance offset vs. bodyweight."
        )
    return effective_load


def estimate_1rm(effective_load_kg: float, reps: int, formula: FormulaName = "epley") -> float:
    """Estimate 1-rep max from a single working set using effective load.

    Formulas:
        - If reps == 1: return effective_load_kg directly.
        - Epley:   effective_load_kg * (1 + reps / 30)
        - Brzycki: effective_load_kg * (36 / (37 - reps))  [falls back to Epley if reps > 12]

    Raises:
        ValueError: if effective_load_kg < 0, reps < 1, or formula is unsupported.
    """
    if effective_load_kg < 0.0:
        raise ValueError(f"effective_load_kg must be >= 0, got {effective_load_kg}.")
    if reps < 1:
        raise ValueError(f"reps must be >= 1, got {reps}.")
    if formula not in ("epley", "brzycki"):
        raise ValueError(f"Unsupported formula '{formula}'. Choose 'epley' or 'brzycki'.")

    if reps == 1:
        return float(effective_load_kg)

    if formula == "brzycki" and reps <= 12:
        return float(effective_load_kg) * (36.0 / (37.0 - reps))

    return float(effective_load_kg) * (1.0 + reps / 30.0)


def compute_e1rm_series(
    sets_df: pd.DataFrame,
    bw_load_factor: float = 0.0,
    formula: FormulaName = "epley",
) -> pd.DataFrame:
    """Compute per-session best e1RM and cumulative rolling PR for one rep-based exercise.

    Expected input columns:
        ['session_id', 'date', 'set_type', 'weight_kg', 'reps', 'bodyweight_kg']

    Returns DataFrame ordered chronologically by 'date' with columns:
        ['session_id', 'date', 'best_e1rm', 'rolling_pr', 'top_effective_load_kg', 'top_reps']
    """
    if sets_df.empty:
        return pd.DataFrame(columns=E1RM_OUTPUT_COLUMNS)

    working = sets_df[
        (sets_df["set_type"] != "warmup") & sets_df["reps"].notna()
    ].copy()
    if working.empty:
        return pd.DataFrame(columns=E1RM_OUTPUT_COLUMNS)

    working["reps"] = working["reps"].astype(int)
    working = working[working["reps"] >= 1]
    if working.empty:
        return pd.DataFrame(columns=E1RM_OUTPUT_COLUMNS)

    working["effective_load_kg"] = [
        compute_effective_load(
            weight_kg=w,
            bodyweight_kg=None if pd.isna(bw) else float(bw),
            bw_load_factor=bw_load_factor,
        )
        for w, bw in zip(working["weight_kg"], working["bodyweight_kg"])
    ]
    working["e1rm"] = [
        estimate_1rm(eff, int(r), formula=formula)
        for eff, r in zip(working["effective_load_kg"], working["reps"])
    ]

    # Pick highest-e1RM set per session (deterministic tie-break: load desc, reps desc).
    best_per_session = (
        working.sort_values(
            by=["session_id", "e1rm", "effective_load_kg", "reps"],
            ascending=[True, False, False, False],
        )
        .drop_duplicates(subset=["session_id"], keep="first")
        .sort_values(by=["date", "session_id"], ascending=[True, True])
        .reset_index(drop=True)
    )

    result = pd.DataFrame(
        {
            "session_id": best_per_session["session_id"].astype(int),
            "date": best_per_session["date"],
            "best_e1rm": best_per_session["e1rm"].round(2),
            "rolling_pr": best_per_session["e1rm"].cummax().round(2),
            "top_effective_load_kg": best_per_session["effective_load_kg"].round(2),
            "top_reps": best_per_session["reps"].astype(int),
        },
        columns=E1RM_OUTPUT_COLUMNS,
    )
    return result
