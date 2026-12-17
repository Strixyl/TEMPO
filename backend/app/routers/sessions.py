from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.analytics.e1rm import compute_effective_load
from app.database import get_session
from app.models import (
    Exercise,
    SetLog,
    SetType,
    TemplateExercise,
    TrackingType,
    WorkoutSession,
    WorkoutTemplate,
    utc_now,
)
from app.routers.analytics import DEFAULT_FALLBACK_BW_KG, compute_overload_for_exercise
from app.schemas import (
    GhostExerciseTarget,
    GhostSet,
    SessionFinish,
    SessionRead,
    SessionStart,
    SessionSummary,
    SetLogCreate,
    SetLogRead,
)

router = APIRouter()


def _serialize_session(session: WorkoutSession) -> SessionRead:
    ordered_sets = sorted(session.sets, key=lambda s: (s.completed_at, s.id or 0))
    return SessionRead(
        id=session.id,
        template_id=session.template_id,
        started_at=session.started_at,
        ended_at=session.ended_at,
        readiness_score=session.readiness_score,
        sleep_hours=session.sleep_hours,
        bodyweight_kg=session.bodyweight_kg,
        notes=session.notes,
        is_demo=session.is_demo,
        sets=ordered_sets,
    )


@router.get("/", response_model=list[SessionRead])
def list_sessions(
    is_demo: Optional[bool] = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_session),
) -> list[SessionRead]:
    stmt = (
        select(WorkoutSession)
        .options(selectinload(WorkoutSession.sets))
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
        .limit(limit)
    )
    if is_demo is not None:
        stmt = stmt.where(WorkoutSession.is_demo == is_demo)
    sessions = db.exec(stmt).all()
    return [_serialize_session(s) for s in sessions]


@router.post("/", response_model=SessionRead, status_code=status.HTTP_201_CREATED)
def start_session(payload: SessionStart, db: Session = Depends(get_session)) -> SessionRead:
    if payload.template_id is not None:
        template = db.get(WorkoutTemplate, payload.template_id)
        if template is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Template {payload.template_id} not found.",
            )

    workout = WorkoutSession(
        template_id=payload.template_id,
        started_at=utc_now(),
        readiness_score=payload.readiness_score,
        sleep_hours=payload.sleep_hours,
        bodyweight_kg=payload.bodyweight_kg,
        is_demo=False,
    )
    db.add(workout)
    db.commit()
    db.refresh(workout)
    return SessionRead(
        id=workout.id,
        template_id=workout.template_id,
        started_at=workout.started_at,
        ended_at=workout.ended_at,
        readiness_score=workout.readiness_score,
        sleep_hours=workout.sleep_hours,
        bodyweight_kg=workout.bodyweight_kg,
        notes=workout.notes,
        is_demo=workout.is_demo,
        sets=[],
    )


@router.get("/{session_id}", response_model=SessionRead)
def get_session_detail(session_id: int, db: Session = Depends(get_session)) -> SessionRead:
    workout = db.exec(
        select(WorkoutSession)
        .options(selectinload(WorkoutSession.sets))
        .where(WorkoutSession.id == session_id)
    ).first()
    if workout is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )
    return _serialize_session(workout)


@router.get("/{session_id}/ghost", response_model=list[GhostExerciseTarget])
def get_session_ghost_targets(
    session_id: int,
    exercise_ids: Optional[str] = Query(
        default=None,
        description="Optional comma-separated exercise IDs for freestyle sessions.",
    ),
    db: Session = Depends(get_session),
) -> list[GhostExerciseTarget]:
    workout = db.get(WorkoutSession, session_id)
    if workout is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )

    plan_entries: list[tuple[Exercise, Optional[TemplateExercise]]] = []

    if exercise_ids:
        parsed_ids = [int(tok.strip()) for tok in exercise_ids.split(",") if tok.strip().isdigit()]
        if parsed_ids:
            ex_rows = db.exec(select(Exercise).where(Exercise.id.in_(parsed_ids))).all()
            ex_by_id = {e.id: e for e in ex_rows if e.id is not None}
            for eid in parsed_ids:
                if eid in ex_by_id:
                    plan_entries.append((ex_by_id[eid], None))
    elif workout.template_id is not None:
        te_rows = db.exec(
            select(TemplateExercise)
            .where(TemplateExercise.template_id == workout.template_id)
            .order_by(TemplateExercise.order_index, TemplateExercise.id)
        ).all()
        ex_ids = [te.exercise_id for te in te_rows]
        if ex_ids:
            ex_rows = db.exec(select(Exercise).where(Exercise.id.in_(ex_ids))).all()
            ex_by_id = {e.id: e for e in ex_rows if e.id is not None}
            for te in te_rows:
                if te.exercise_id in ex_by_id:
                    plan_entries.append((ex_by_id[te.exercise_id], te))

    targets: list[GhostExerciseTarget] = []
    for ex, te in plan_entries:
        # Look up the most recent previous session (same personal/demo partition) with working sets.
        prev_session_id = db.exec(
            select(WorkoutSession.id)
            .join(SetLog, SetLog.session_id == WorkoutSession.id)
            .where(
                WorkoutSession.id != workout.id,
                WorkoutSession.is_demo == workout.is_demo,
                SetLog.exercise_id == ex.id,
                SetLog.set_type != SetType.WARMUP,
            )
            .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
        ).first()

        prev_sets: list[GhostSet] = []
        if prev_session_id is not None:
            raw_sets = db.exec(
                select(SetLog)
                .where(
                    SetLog.session_id == prev_session_id,
                    SetLog.exercise_id == ex.id,
                    SetLog.set_type != SetType.WARMUP,
                )
                .order_by(SetLog.set_number)
            ).all()
            prev_sets = [
                GhostSet(
                    set_number=idx + 1,
                    weight_kg=s.weight_kg,
                    reps=s.reps,
                    duration_sec=s.duration_sec,
                    rir=s.rir,
                )
                for idx, s in enumerate(raw_sets)
            ]

        suggestion = compute_overload_for_exercise(
            db,
            ex,
            is_demo=workout.is_demo,
            template_exercise=te,
        )

        targets.append(
            GhostExerciseTarget(
                exercise_id=ex.id,
                exercise_name=ex.name,
                equipment=ex.equipment,
                tracking_type=ex.tracking_type,
                bw_load_factor=ex.bw_load_factor,
                next_progression=ex.next_progression,
                target_sets=te.target_sets if te else 3,
                rep_min=te.rep_min if te else (None if ex.tracking_type == TrackingType.DURATION else 8),
                rep_max=te.rep_max if te else (None if ex.tracking_type == TrackingType.DURATION else 12),
                target_duration_sec=(
                    te.target_duration_sec
                    if te
                    else (30 if ex.tracking_type == TrackingType.DURATION else None)
                ),
                rest_sec=te.rest_sec if te else ex.default_rest_sec,
                previous_sets=prev_sets,
                suggestion=suggestion,
            )
        )

    return targets


@router.post("/{session_id}/sets", response_model=SetLogRead, status_code=status.HTTP_201_CREATED)
def log_set(
    session_id: int,
    payload: SetLogCreate,
    db: Session = Depends(get_session),
) -> SetLog:
    workout = db.get(WorkoutSession, session_id)
    if workout is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )

    exercise = db.get(Exercise, payload.exercise_id)
    if exercise is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Exercise {payload.exercise_id} not found.",
        )

    if exercise.tracking_type == TrackingType.DURATION and payload.duration_sec is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Exercise '{exercise.name}' tracks hold duration; provide 'duration_sec'.",
        )
    if exercise.tracking_type == TrackingType.REPS and payload.reps is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Exercise '{exercise.name}' tracks reps; provide 'reps'.",
        )

    set_log = SetLog(
        session_id=session_id,
        exercise_id=payload.exercise_id,
        set_number=payload.set_number,
        set_type=payload.set_type,
        weight_kg=payload.weight_kg,
        reps=payload.reps if exercise.tracking_type == TrackingType.REPS else None,
        duration_sec=payload.duration_sec if exercise.tracking_type == TrackingType.DURATION else None,
        rir=payload.rir,
        completed_at=utc_now(),
    )
    db.add(set_log)
    db.commit()
    db.refresh(set_log)
    return set_log


@router.delete("/{session_id}/sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_set(
    session_id: int,
    set_id: int,
    db: Session = Depends(get_session),
) -> Response:
    set_log = db.get(SetLog, set_id)
    if set_log is None or set_log.session_id != session_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Set {set_id} not found in session {session_id}.",
        )
    db.delete(set_log)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/{session_id}/finish", response_model=SessionSummary)
def finish_session(
    session_id: int,
    payload: SessionFinish,
    db: Session = Depends(get_session),
) -> SessionSummary:
    workout = db.exec(
        select(WorkoutSession)
        .options(selectinload(WorkoutSession.sets))
        .where(WorkoutSession.id == session_id)
    ).first()
    if workout is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Session {session_id} not found.",
        )

    workout.ended_at = utc_now()
    if payload.notes is not None:
        workout.notes = payload.notes
    db.add(workout)
    db.commit()
    db.refresh(workout)

    # Ensure naive/aware subtraction works cleanly across SQLite (which strips tzinfo on read).
    started = workout.started_at.replace(tzinfo=None)
    ended = workout.ended_at.replace(tzinfo=None)
    duration_minutes = max(0.0, round((ended - started).total_seconds() / 60.0, 1))

    ex_ids = {s.exercise_id for s in workout.sets}
    ex_map = (
        {e.id: e for e in db.exec(select(Exercise).where(Exercise.id.in_(ex_ids))).all()}
        if ex_ids
        else {}
    )
    bw = workout.bodyweight_kg if workout.bodyweight_kg is not None else DEFAULT_FALLBACK_BW_KG

    working_sets = 0
    total_tonnage = 0.0
    for s in workout.sets:
        if s.set_type == SetType.WARMUP:
            continue
        working_sets += 1
        ex = ex_map.get(s.exercise_id)
        factor = ex.bw_load_factor if ex else 0.0
        eff = compute_effective_load(weight_kg=s.weight_kg, bodyweight_kg=bw, bw_load_factor=factor)
        if s.reps is not None:
            total_tonnage += eff * s.reps
        elif s.duration_sec is not None:
            total_tonnage += eff * (s.duration_sec / 3.0)

    return SessionSummary(
        session=_serialize_session(workout),
        duration_minutes=duration_minutes,
        total_sets=len(workout.sets),
        working_sets=working_sets,
        total_effective_tonnage_kg=round(total_tonnage, 1),
    )
