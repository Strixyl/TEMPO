from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlmodel import Session, select

from app.database import get_session
from app.models import Equipment, Exercise, MuscleGroup, TrackingType
from app.schemas import ExerciseCreate, ExerciseRead

router = APIRouter()


@router.get("/", response_model=list[ExerciseRead])
def list_exercises(
    equipment: Optional[Equipment] = Query(default=None),
    primary_muscle: Optional[MuscleGroup] = Query(default=None),
    tracking_type: Optional[TrackingType] = Query(default=None),
    db: Session = Depends(get_session),
) -> list[Exercise]:
    stmt = select(Exercise)
    if equipment is not None:
        stmt = stmt.where(Exercise.equipment == equipment)
    if primary_muscle is not None:
        stmt = stmt.where(Exercise.primary_muscle == primary_muscle)
    if tracking_type is not None:
        stmt = stmt.where(Exercise.tracking_type == tracking_type)

    stmt = stmt.order_by(Exercise.name)
    return list(db.exec(stmt).all())


@router.post("/", response_model=ExerciseRead, status_code=status.HTTP_201_CREATED)
def create_exercise(payload: ExerciseCreate, db: Session = Depends(get_session)) -> Exercise:
    clean_name = payload.name.strip()
    if len(clean_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Exercise name must be at least 2 non-whitespace characters.",
        )

    existing = db.exec(
        select(Exercise).where(func.lower(Exercise.name) == clean_name.lower())
    ).first()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Exercise '{clean_name}' already exists.",
        )

    # Deduplicate secondary muscles and exclude primary_muscle to prevent volume double-counting.
    secondary = list(
        dict.fromkeys(
            m.value for m in payload.secondary_muscles if m != payload.primary_muscle
        )
    )

    exercise = Exercise(
        name=clean_name,
        equipment=payload.equipment,
        tracking_type=payload.tracking_type,
        primary_muscle=payload.primary_muscle,
        secondary_muscles=secondary,
        bw_load_factor=payload.bw_load_factor,
        next_progression=payload.next_progression,
        default_rest_sec=payload.default_rest_sec,
    )
    db.add(exercise)
    db.commit()
    db.refresh(exercise)
    return exercise
