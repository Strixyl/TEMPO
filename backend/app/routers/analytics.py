from datetime import timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
import pandas as pd
from sqlmodel import Session, select

from app.analytics.e1rm import compute_e1rm_series, compute_effective_load
from app.analytics.fatigue import compute_acwr_timeline
from app.analytics.overload import WorkingSet, recommend_next_target
from app.analytics.plateau import detect_plateau
from app.analytics.volume import compute_weekly_muscle_volume
from app.database import get_session
from app.models import (
    Equipment,
    Exercise,
    MuscleGroup,
    SetLog,
    SetType,
    TemplateExercise,
    TrackingType,
    WorkoutSession,
    utc_now,
)
from app.schemas import (
    E1RMPoint,
    FatiguePoint,
    MuscleVolumeSummary,
    OverloadSuggestion,
    PlateauStatus,
)

router = APIRouter()

DEFAULT_FALLBACK_BW_KG = 75.0


def _infer_load_increment(exercise: Exercise, working_sets: list[WorkingSet]) -> float:
    """Choose sensible load increment (0.0 for pure calisthenics skill progressions)."""
    max_added = max((s.weight_kg for s in working_sets), default=0.0)
    if exercise.equipment in (Equipment.BODYWEIGHT, Equipment.RINGS):
        has_skill_upgrade = bool(
            exercise.next_progression and "weighted" not in exercise.next_progression.lower()
        )
        if max_added <= 0.0 and has_skill_upgrade:
            return 0.0
        return 2.5
    if exercise.equipment == Equipment.DUMBBELL:
        return 2.0
    return 2.5


def _latest_known_bodyweight(db: Session, is_demo: Optional[bool]) -> float:
    stmt = (
        select(WorkoutSession.bodyweight_kg)
        .where(WorkoutSession.bodyweight_kg.is_not(None))
        .order_by(WorkoutSession.started_at.desc())
    )
    if is_demo is not None:
        stmt = stmt.where(WorkoutSession.is_demo == is_demo)
    val = db.exec(stmt).first()
    return float(val) if val is not None else DEFAULT_FALLBACK_BW_KG


def _exercise_e1rm_dataframe(
    db: Session,
    exercise: Exercise,
    is_demo: Optional[bool],
    formula: Literal["epley", "brzycki"] = "epley",
) -> pd.DataFrame:
    stmt = (
        select(
            WorkoutSession.id,
            WorkoutSession.started_at,
            WorkoutSession.bodyweight_kg,
            SetLog.set_type,
            SetLog.weight_kg,
            SetLog.reps,
        )
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .where(SetLog.exercise_id == exercise.id)
        .order_by(WorkoutSession.started_at, SetLog.set_number)
    )
    if is_demo is not None:
        stmt = stmt.where(WorkoutSession.is_demo == is_demo)

    rows = db.exec(stmt).all()
    if not rows:
        return pd.DataFrame()

    fallback_bw = _latest_known_bodyweight(db, is_demo)
    records = [
        {
            "session_id": sid,
            "date": started_at,
            "set_type": st.value if isinstance(st, SetType) else str(st),
            "weight_kg": w,
            "reps": reps,
            "bodyweight_kg": bw if bw is not None else fallback_bw,
        }
        for sid, started_at, bw, st, w, reps in rows
    ]
    return compute_e1rm_series(
        pd.DataFrame(records),
        bw_load_factor=exercise.bw_load_factor,
        formula=formula,
    )


def compute_overload_for_exercise(
    db: Session,
    exercise: Exercise,
    is_demo: Optional[bool] = None,
    template_exercise: Optional[TemplateExercise] = None,
) -> OverloadSuggestion:
    """Shared thin helper used by both /analytics/overload and /sessions/{id}/ghost."""
    stmt = (
        select(WorkoutSession.id)
        .join(SetLog, SetLog.session_id == WorkoutSession.id)
        .where(
            SetLog.exercise_id == exercise.id,
            SetLog.set_type != SetType.WARMUP,
        )
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
    )
    if is_demo is not None:
        stmt = stmt.where(WorkoutSession.is_demo == is_demo)

    latest_session_id = db.exec(stmt).first()

    if template_exercise is None:
        template_exercise = db.exec(
            select(TemplateExercise).where(TemplateExercise.exercise_id == exercise.id)
        ).first()

    if exercise.tracking_type == TrackingType.DURATION:
        target_dur = (
            template_exercise.target_duration_sec
            if template_exercise and template_exercise.target_duration_sec
            else 30
        )
        rep_min, rep_max = None, None
    else:
        target_dur = None
        rep_min = template_exercise.rep_min if template_exercise and template_exercise.rep_min else 8
        rep_max = template_exercise.rep_max if template_exercise and template_exercise.rep_max else 12

    if latest_session_id is None:
        return OverloadSuggestion(
            exercise_id=exercise.id,
            action="hold",
            suggested_weight_kg=0.0,
            suggested_reps=rep_min,
            suggested_duration_sec=target_dur,
            rationale="No previous working sets logged yet. Establish a clean baseline session.",
        )

    last_sets = db.exec(
        select(SetLog)
        .where(
            SetLog.session_id == latest_session_id,
            SetLog.exercise_id == exercise.id,
            SetLog.set_type != SetType.WARMUP,
        )
        .order_by(SetLog.set_number)
    ).all()

    working_sets = [
        WorkingSet(
            weight_kg=s.weight_kg,
            reps=s.reps,
            duration_sec=s.duration_sec,
            rir=s.rir,
        )
        for s in last_sets
    ]
    increment = _infer_load_increment(exercise, working_sets)
    decision = recommend_next_target(
        last_session_sets=working_sets,
        rep_min=rep_min,
        rep_max=rep_max,
        target_duration_sec=target_dur,
        load_increment_kg=increment,
        next_progression=exercise.next_progression,
    )
    return OverloadSuggestion(
        exercise_id=exercise.id,
        action=decision.action,
        suggested_weight_kg=decision.suggested_weight_kg,
        suggested_reps=decision.suggested_reps,
        suggested_duration_sec=decision.suggested_duration_sec,
        rationale=decision.rationale,
    )


@router.get("/e1rm/{exercise_id}", response_model=list[E1RMPoint])
def get_e1rm_progression(
    exercise_id: int,
    formula: Literal["epley", "brzycki"] = Query(default="epley"),
    is_demo: Optional[bool] = Query(default=None),
    db: Session = Depends(get_session),
) -> list[E1RMPoint]:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Exercise {exercise_id} not found.",
        )
    if exercise.tracking_type == TrackingType.DURATION:
        return []

    series = _exercise_e1rm_dataframe(db, exercise, is_demo=is_demo, formula=formula)
    if series.empty:
        return []

    return [
        E1RMPoint(
            session_id=int(row["session_id"]),
            date=row["date"],
            best_e1rm=float(row["best_e1rm"]),
            rolling_pr=float(row["rolling_pr"]),
            top_effective_load_kg=float(row["top_effective_load_kg"]),
            top_reps=int(row["top_reps"]),
        )
        for _, row in series.iterrows()
    ]


@router.get("/volume", response_model=list[MuscleVolumeSummary])
def get_weekly_muscle_volume(
    weeks: int = Query(default=1, ge=1, le=52),
    is_demo: Optional[bool] = Query(default=None),
    db: Session = Depends(get_session),
) -> list[MuscleVolumeSummary]:
    cutoff = utc_now() - timedelta(days=weeks * 7)
    stmt = (
        select(SetLog.set_type, Exercise.primary_muscle, Exercise.secondary_muscles)
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .join(Exercise, SetLog.exercise_id == Exercise.id)
        .where(WorkoutSession.started_at >= cutoff)
    )
    if is_demo is not None:
        stmt = stmt.where(WorkoutSession.is_demo == is_demo)

    rows = db.exec(stmt).all()
    df = pd.DataFrame(
        [
            {
                "set_type": st.value if isinstance(st, SetType) else str(st),
                "primary_muscle": pm.value if isinstance(pm, MuscleGroup) else str(pm),
                "secondary_muscles": sec or [],
            }
            for st, pm, sec in rows
        ]
    )
    summary = compute_weekly_muscle_volume(
        df,
        weeks=weeks,
        all_muscles=[m.value for m in MuscleGroup],
    )
    return [MuscleVolumeSummary(**item) for item in summary]


@router.get("/overload/{exercise_id}", response_model=OverloadSuggestion)
def get_overload_suggestion(
    exercise_id: int,
    is_demo: Optional[bool] = Query(default=None),
    db: Session = Depends(get_session),
) -> OverloadSuggestion:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Exercise {exercise_id} not found.",
        )
    return compute_overload_for_exercise(db, exercise, is_demo=is_demo)


@router.get("/plateaus", response_model=list[PlateauStatus])
def get_plateau_alerts(
    window_sessions: int = Query(default=5, ge=4, le=12),
    is_demo: Optional[bool] = Query(default=None),
    db: Session = Depends(get_session),
) -> list[PlateauStatus]:
    exercises = db.exec(
        select(Exercise)
        .where(Exercise.tracking_type == TrackingType.REPS)
        .order_by(Exercise.name)
    ).all()

    statuses: list[PlateauStatus] = []
    for ex in exercises:
        series = _exercise_e1rm_dataframe(db, ex, is_demo=is_demo)
        if series.empty:
            continue
        result = detect_plateau(series["best_e1rm"].tolist(), window=window_sessions)
        statuses.append(
            PlateauStatus(
                exercise_id=ex.id,
                exercise_name=ex.name,
                is_plateau=result.is_plateau,
                slope_per_session=result.slope_per_session,
                sessions_analyzed=result.sessions_analyzed,
                recommendation=result.recommendation,
            )
        )

    statuses.sort(key=lambda item: (not item.is_plateau, item.slope_per_session))
    return statuses


@router.get("/fatigue", response_model=list[FatiguePoint])
def get_fatigue_timeline(
    days: int = Query(default=28, ge=7, le=180),
    is_demo: Optional[bool] = Query(default=None),
    db: Session = Depends(get_session),
) -> list[FatiguePoint]:
    # Look back an extra 35 days so the 28-day chronic rolling window is warm from day 1 of output.
    cutoff = utc_now() - timedelta(days=days + 35)
    stmt = (
        select(
            WorkoutSession.started_at,
            WorkoutSession.bodyweight_kg,
            SetLog.set_type,
            SetLog.weight_kg,
            SetLog.reps,
            SetLog.duration_sec,
            Exercise.bw_load_factor,
        )
        .join(WorkoutSession, SetLog.session_id == WorkoutSession.id)
        .join(Exercise, SetLog.exercise_id == Exercise.id)
        .where(
            WorkoutSession.started_at >= cutoff,
            SetLog.set_type != SetType.WARMUP,
        )
        .order_by(WorkoutSession.started_at)
    )
    if is_demo is not None:
        stmt = stmt.where(WorkoutSession.is_demo == is_demo)

    rows = db.exec(stmt).all()
    if not rows:
        return []

    fallback_bw = _latest_known_bodyweight(db, is_demo)
    daily_records: list[dict] = []
    for started_at, bw, _st, weight_kg, reps, dur_sec, bw_factor in rows:
        eff_load = compute_effective_load(
            weight_kg=weight_kg,
            bodyweight_kg=bw if bw is not None else fallback_bw,
            bw_load_factor=bw_factor,
        )
        if reps is not None:
            tonnage = eff_load * reps
        elif dur_sec is not None:
            # Normalize isometric holds (~3s tension ≈ 1 rep equivalent) so holds register in ACWR.
            tonnage = eff_load * (dur_sec / 3.0)
        else:
            tonnage = 0.0
        daily_records.append({"date": started_at.date().isoformat(), "daily_tonnage": tonnage})

    timeline = compute_acwr_timeline(pd.DataFrame(daily_records))
    if timeline.empty:
        return []

    trimmed = timeline.tail(days)
    return [
        FatiguePoint(
            date=str(row["date"]),
            daily_tonnage=float(row["daily_tonnage"]),
            acute_7d=float(row["acute_7d"]),
            chronic_28d_weekly_avg=float(row["chronic_28d_weekly_avg"]),
            acwr=None if pd.isna(row["acwr"]) else float(row["acwr"]),
            band=row["band"],
        )
        for _, row in trimmed.iterrows()
    ]
