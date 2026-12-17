"""Rolling linear-regression plateau detection on e1RM trajectories."""

from dataclasses import dataclass

import numpy as np
from scipy import stats


@dataclass(frozen=True)
class PlateauResult:
    is_plateau: bool
    slope_per_session: float
    relative_slope_pct: float
    sessions_analyzed: int
    recommendation: str


def detect_plateau(
    e1rm_values: list[float],
    window: int = 5,
    min_relative_slope_pct: float = 0.25,
) -> PlateauResult:
    """Detect whether an exercise's strength progression has stalled.

    Method:
        1. If len(e1rm_values) < 4: not enough history -> is_plateau=False.
        2. Take the trailing `window` session best e1RMs.
        3. Fit OLS slope via scipy.stats.linregress(x=0..k-1, y=recent_e1rms).
        4. Compute relative_slope_pct = (slope / mean(recent_e1rms)) * 100.
        5. Check if a new overall PR occurred in the last 3 sessions.
        6. Flag is_plateau=True if relative_slope_pct < min_relative_slope_pct
           AND no new PR occurred in the last 3 sessions.
    """
    if window < 4:
        raise ValueError(f"window must be >= 4, got {window}.")

    n = len(e1rm_values)
    if n < 4:
        return PlateauResult(
            is_plateau=False,
            slope_per_session=0.0,
            relative_slope_pct=0.0,
            sessions_analyzed=n,
            recommendation="Log at least 4 sessions to establish a reliable strength trend.",
        )

    recent = np.asarray(e1rm_values[-window:], dtype=float)
    x = np.arange(len(recent), dtype=float)
    reg = stats.linregress(x, recent)
    slope = float(reg.slope)
    mean_e1rm = float(np.mean(recent))
    relative_slope_pct = (slope / mean_e1rm) * 100.0 if mean_e1rm > 0.0 else 0.0

    # Overall PR recency: did any of the last 3 sessions beat every earlier session?
    prior_best = max(e1rm_values[:-3])
    recent_3_best = max(e1rm_values[-3:])
    pr_in_last_3 = recent_3_best > (prior_best + 1e-6)

    is_plateau = (relative_slope_pct < min_relative_slope_pct) and (not pr_in_last_3)

    if is_plateau:
        recommendation = (
            f"Stall detected over the last {len(recent)} sessions "
            f"(slope {slope:+.2f} kg/session, {relative_slope_pct:+.2f}%/session, no PR in last 3). "
            "Consider a 1-week deload, shifting rep range, or swapping to a close variation."
        )
    elif pr_in_last_3:
        recommendation = (
            f"Progressing well — new PR achieved within the last 3 sessions "
            f"(trend {slope:+.2f} kg/session)."
        )
    else:
        recommendation = (
            f"Upward trend maintained ({slope:+.2f} kg/session, {relative_slope_pct:+.2f}%/session). "
            "Continue current progressive overload plan."
        )

    return PlateauResult(
        is_plateau=is_plateau,
        slope_per_session=round(slope, 3),
        relative_slope_pct=round(relative_slope_pct, 3),
        sessions_analyzed=len(recent),
        recommendation=recommendation,
    )
