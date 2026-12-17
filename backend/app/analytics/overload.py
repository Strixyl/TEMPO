"""Double-progression overload recommender for both weights and calisthenics."""

from dataclasses import dataclass
from typing import Literal, Optional

OverloadAction = Literal[
    "increase_weight",
    "increase_reps",
    "advance_progression",
    "hold",
    "deload",
]


@dataclass(frozen=True)
class WorkingSet:
    weight_kg: float
    reps: Optional[int] = None
    duration_sec: Optional[int] = None
    rir: Optional[int] = None


@dataclass(frozen=True)
class OverloadDecision:
    action: OverloadAction
    suggested_weight_kg: float
    suggested_reps: Optional[int]
    suggested_duration_sec: Optional[int]
    rationale: str


def recommend_next_target(
    last_session_sets: list[WorkingSet],
    rep_min: Optional[int] = 8,
    rep_max: Optional[int] = 12,
    target_duration_sec: Optional[int] = None,
    load_increment_kg: float = 2.5,
    min_rir_for_bump: int = 2,
    next_progression: Optional[str] = None,
) -> OverloadDecision:
    """Recommend next session's target using double progression (weights & calisthenics).

    Rep-based decision rules:
        1. If ALL working sets hit reps >= rep_max AND (RIR is None or mean RIR >= min_rir_for_bump):
           - If next_progression is provided and load_increment_kg == 0:
             -> action='advance_progression' (suggest skill/variation upgrade)
           - Else:
             -> action='increase_weight', weight = top_weight + load_increment_kg, reps = rep_min
        2. Else if mean reps >= rep_min:
           -> action='increase_reps', hold weight, target min(rep_max, min_set_reps + 1)
        3. Else (fell below rep_min):
           -> action='deload' if mean reps <= rep_min - 2 and mean RIR == 0, else 'hold'

    Duration-based (isometric hold) rules when target_duration_sec is set:
        1. If ALL sets hit duration_sec >= target_duration_sec AND RIR >= min_rir_for_bump:
           - If next_progression and load_increment_kg == 0 -> action='advance_progression'
           - Else if load_increment_kg > 0 -> action='increase_weight'
           - Else -> bump target hold by +5s
        2. Else -> hold weight and aim for +3s to +5s on shortest hold (or deload if failing badly).
    """
    if not last_session_sets:
        raise ValueError("last_session_sets cannot be empty.")

    top_weight = float(max(s.weight_kg for s in last_session_sets))
    rirs = [s.rir for s in last_session_sets if s.rir is not None]
    mean_rir = (sum(rirs) / len(rirs)) if rirs else None
    rir_ok = (mean_rir is None) or (mean_rir >= min_rir_for_bump)

    # --- Duration-based (isometric calisthenics holds) ---
    if target_duration_sec is not None:
        if target_duration_sec < 1:
            raise ValueError(f"target_duration_sec must be >= 1, got {target_duration_sec}.")
        durations = [s.duration_sec for s in last_session_sets if s.duration_sec is not None]
        if not durations:
            raise ValueError("Duration-based recommendation requires sets with duration_sec.")

        min_dur = min(durations)
        mean_dur = sum(durations) / len(durations)

        if all(d >= target_duration_sec for d in durations) and rir_ok:
            if next_progression and load_increment_kg == 0:
                return OverloadDecision(
                    action="advance_progression",
                    suggested_weight_kg=top_weight,
                    suggested_reps=None,
                    suggested_duration_sec=target_duration_sec,
                    rationale=(
                        f"All {len(durations)} sets hit {target_duration_sec}s+ with reserve. "
                        f"Advance skill variation to: {next_progression}."
                    ),
                )
            if load_increment_kg > 0:
                new_weight = round(top_weight + load_increment_kg, 2)
                return OverloadDecision(
                    action="increase_weight",
                    suggested_weight_kg=new_weight,
                    suggested_reps=None,
                    suggested_duration_sec=target_duration_sec,
                    rationale=(
                        f"All sets met {target_duration_sec}s target. "
                        f"Add +{load_increment_kg:g} kg -> {new_weight:g} kg."
                    ),
                )
            next_dur = target_duration_sec + 5
            return OverloadDecision(
                action="increase_reps",
                suggested_weight_kg=top_weight,
                suggested_reps=None,
                suggested_duration_sec=next_dur,
                rationale=(
                    f"All sets hit {target_duration_sec}s+ with reserve. "
                    f"Extend target hold to {next_dur}s."
                ),
            )

        if mean_dur < target_duration_sec * 0.65 and mean_rir is not None and mean_rir == 0:
            return OverloadDecision(
                action="deload",
                suggested_weight_kg=top_weight,
                suggested_reps=None,
                suggested_duration_sec=max(5, int(round(mean_dur))),
                rationale=(
                    f"Average hold ({mean_dur:.0f}s) fell well below {target_duration_sec}s at 0 RIR. "
                    "Consolidate or regress slightly to restore clean isometric form."
                ),
            )

        next_dur = min(target_duration_sec, min_dur + 4)
        return OverloadDecision(
            action="increase_reps",
            suggested_weight_kg=top_weight,
            suggested_reps=None,
            suggested_duration_sec=next_dur,
            rationale=(
                f"Shortest hold was {min_dur}s (target {target_duration_sec}s). "
                f"Hold load steady and push shortest set to {next_dur}s."
            ),
        )

    # --- Rep-based (weights & rep calisthenics) ---
    if rep_min is None or rep_max is None or rep_min < 1 or rep_min > rep_max:
        raise ValueError(f"Valid rep_min <= rep_max required, got [{rep_min}, {rep_max}].")

    reps_list = [s.reps for s in last_session_sets if s.reps is not None]
    if not reps_list:
        raise ValueError("Rep-based recommendation requires sets with reps.")

    min_reps = min(reps_list)
    mean_reps = sum(reps_list) / len(reps_list)

    if all(r >= rep_max for r in reps_list) and rir_ok:
        if next_progression and load_increment_kg == 0:
            return OverloadDecision(
                action="advance_progression",
                suggested_weight_kg=top_weight,
                suggested_reps=rep_min,
                suggested_duration_sec=None,
                rationale=(
                    f"All {len(reps_list)} sets hit {rep_max}+ reps with reserve. "
                    f"Advance progression to: {next_progression}."
                ),
            )
        new_weight = round(top_weight + load_increment_kg, 2)
        return OverloadDecision(
            action="increase_weight",
            suggested_weight_kg=new_weight,
            suggested_reps=rep_min,
            suggested_duration_sec=None,
            rationale=(
                f"All {len(reps_list)} sets hit {rep_max}+ reps with reserve. "
                f"Increase load by +{load_increment_kg:g} kg -> {new_weight:g} kg and reset to {rep_min} reps."
            ),
        )

    if mean_reps >= rep_min:
        next_reps = min(rep_max, min_reps + 1)
        return OverloadDecision(
            action="increase_reps",
            suggested_weight_kg=top_weight,
            suggested_reps=next_reps,
            suggested_duration_sec=None,
            rationale=(
                f"Average {mean_reps:.1f} reps inside [{rep_min}–{rep_max}]. "
                f"Keep {top_weight:g} kg and aim for {next_reps} reps on your lowest set."
            ),
        )

    if mean_reps <= rep_min - 2 and mean_rir is not None and mean_rir == 0:
        deload_step = max(load_increment_kg, 2.5)
        reduced_weight = round(top_weight - deload_step, 2) if top_weight > 0 else top_weight
        return OverloadDecision(
            action="deload",
            suggested_weight_kg=reduced_weight,
            suggested_reps=rep_min,
            suggested_duration_sec=None,
            rationale=(
                f"Average reps ({mean_reps:.1f}) dropped >= 2 below target {rep_min} at 0 RIR. "
                f"Deload to {reduced_weight:g} kg and rebuild clean reps."
            ),
        )

    return OverloadDecision(
        action="hold",
        suggested_weight_kg=top_weight,
        suggested_reps=rep_min,
        suggested_duration_sec=None,
        rationale=(
            f"Average reps ({mean_reps:.1f}) fell just short of {rep_min}. "
            f"Hold {top_weight:g} kg until all sets reach {rep_min}+ reps."
        ),
    )
