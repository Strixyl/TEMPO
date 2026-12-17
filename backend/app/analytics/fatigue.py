"""Fatigue modeling: Acute:Chronic Workload Ratio (ACWR) & intra-session rep drop-off.

Note for calisthenics:
    - Compute daily_tonnage using `effective_load_kg * reps` (not raw `weight_kg`) so
      bodyweight pull-ups/dips/push-ups contribute accurate workload.
    - For isometric/duration sets, routers can include `effective_load_kg * (duration_sec / 3)`
      or equivalent work units so holds also register in daily load.
"""

from typing import Literal, Optional

import pandas as pd

FatigueBand = Literal["deload", "sweet_spot", "elevated", "spike_risk", "insufficient_data"]

ACWR_OUTPUT_COLUMNS = [
    "date",
    "daily_tonnage",
    "acute_7d",
    "chronic_28d_weekly_avg",
    "acwr",
    "band",
]


def classify_acwr(acwr: Optional[float]) -> FatigueBand:
    """Map ACWR score into interpretable training-load bands.

    Bands:
        - None       -> 'insufficient_data'
        - < 0.8      -> 'deload'
        - 0.8 - 1.3  -> 'sweet_spot'
        - 1.3 - 1.5  -> 'elevated'
        - > 1.5      -> 'spike_risk'
    """
    if acwr is None or pd.isna(acwr):
        return "insufficient_data"
    if acwr < 0.8:
        return "deload"
    if acwr <= 1.3:
        return "sweet_spot"
    if acwr <= 1.5:
        return "elevated"
    return "spike_risk"


def compute_acwr_timeline(daily_tonnage_df: pd.DataFrame) -> pd.DataFrame:
    """Compute rolling 7-day acute vs 28-day chronic weekly workload ratio.

    Expected input columns:
        ['date', 'daily_tonnage']  (missing rest days are automatically filled with 0.0)

    Returns DataFrame with columns:
        ['date', 'daily_tonnage', 'acute_7d', 'chronic_28d_weekly_avg', 'acwr', 'band']
    """
    if daily_tonnage_df.empty:
        return pd.DataFrame(columns=ACWR_OUTPUT_COLUMNS)

    df = daily_tonnage_df[["date", "daily_tonnage"]].copy()
    df["date"] = pd.to_datetime(df["date"]).dt.normalize()
    df["daily_tonnage"] = pd.to_numeric(df["daily_tonnage"], errors="coerce").fillna(0.0)

    daily = df.groupby("date", as_index=True)["daily_tonnage"].sum().sort_index()
    full_range = pd.date_range(start=daily.index.min(), end=daily.index.max(), freq="D")
    daily = daily.reindex(full_range, fill_value=0.0)

    acute_7d = daily.rolling(window=7, min_periods=1).sum()
    chronic_28d_weekly_avg = daily.rolling(window=28, min_periods=14).sum() / 4.0

    acwr_values: list[Optional[float]] = []
    bands: list[FatigueBand] = []
    for acute, chronic in zip(acute_7d, chronic_28d_weekly_avg):
        if pd.isna(chronic) or chronic <= 0.0:
            ratio = None
        else:
            ratio = round(float(acute / chronic), 3)
        acwr_values.append(ratio)
        bands.append(classify_acwr(ratio))

    return pd.DataFrame(
        {
            "date": [d.strftime("%Y-%m-%d") for d in daily.index],
            "daily_tonnage": daily.round(1).values,
            "acute_7d": acute_7d.round(1).values,
            "chronic_28d_weekly_avg": chronic_28d_weekly_avg.fillna(0.0).round(1).values,
            "acwr": acwr_values,
            "band": bands,
        },
        columns=ACWR_OUTPUT_COLUMNS,
    )


def compute_rep_dropoff(reps_at_same_weight: list[int]) -> float:
    """Compute fractional rep drop-off from first working set to last working set.

    Formula:
        (first_reps - last_reps) / first_reps

    Example:
        [10, 9, 7] -> (10 - 7) / 10 = 0.30 (30% intra-session rep drop-off)
    """
    if len(reps_at_same_weight) < 2:
        raise ValueError("At least 2 working sets are required to compute rep drop-off.")
    first = reps_at_same_weight[0]
    if first <= 0:
        raise ValueError(f"First set reps must be > 0, got {first}.")
    return (first - reps_at_same_weight[-1]) / first
