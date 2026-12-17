from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.database import get_session
from app.models import Exercise, TemplateExercise, TrackingType, WorkoutTemplate
from app.schemas import TemplateCreate, TemplateRead

router = APIRouter()


def _serialize_template(template: WorkoutTemplate) -> TemplateRead:
    ordered_exercises = sorted(template.exercises, key=lambda item: (item.order_index, item.id or 0))
    return TemplateRead(
        id=template.id,
        name=template.name,
        notes=template.notes,
        is_demo=template.is_demo,
        exercises=ordered_exercises,
    )


@router.get("/", response_model=list[TemplateRead])
def list_templates(
    is_demo: Optional[bool] = Query(default=None),
    db: Session = Depends(get_session),
) -> list[TemplateRead]:
    stmt = select(WorkoutTemplate).options(selectinload(WorkoutTemplate.exercises))
    if is_demo is not None:
        stmt = stmt.where(WorkoutTemplate.is_demo == is_demo)
    stmt = stmt.order_by(WorkoutTemplate.id)

    templates = db.exec(stmt).all()
    return [_serialize_template(t) for t in templates]


@router.post("/", response_model=TemplateRead, status_code=status.HTTP_201_CREATED)
def create_template(payload: TemplateCreate, db: Session = Depends(get_session)) -> TemplateRead:
    clean_name = payload.name.strip()
    if len(clean_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Template name must be at least 2 non-whitespace characters.",
        )

    # Fetch all referenced exercises in one query and validate existence + tracking_type compatibility.
    exercise_ids = {item.exercise_id for item in payload.exercises}
    exercise_map: dict[int, Exercise] = {}
    if exercise_ids:
        found = db.exec(select(Exercise).where(Exercise.id.in_(exercise_ids))).all()
        exercise_map = {ex.id: ex for ex in found if ex.id is not None}
        missing = sorted(exercise_ids - exercise_map.keys())
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Exercise ID(s) not found: {missing}",
            )

    normalized_items: list[dict] = []
    for idx, item in enumerate(payload.exercises):
        ex = exercise_map[item.exercise_id]
        if ex.tracking_type == TrackingType.DURATION:
            if item.target_duration_sec is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Exercise '{ex.name}' is duration-based and requires target_duration_sec.",
                )
            rep_min, rep_max, target_duration = None, None, item.target_duration_sec
        else:
            if item.rep_min is None or item.rep_max is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=f"Exercise '{ex.name}' is rep-based and requires rep_min and rep_max.",
                )
            rep_min, rep_max, target_duration = item.rep_min, item.rep_max, None

        normalized_items.append(
            {
                "exercise_id": item.exercise_id,
                "order_index": item.order_index if item.order_index is not None else idx,
                "target_sets": item.target_sets,
                "rep_min": rep_min,
                "rep_max": rep_max,
                "target_duration_sec": target_duration,
                "rest_sec": item.rest_sec,
            }
        )

    template = WorkoutTemplate(
        name=clean_name,
        notes=payload.notes,
        is_demo=payload.is_demo,
    )
    db.add(template)
    db.flush()

    for row in normalized_items:
        db.add(TemplateExercise(template_id=template.id, **row))

    db.commit()

    created = db.exec(
        select(WorkoutTemplate)
        .options(selectinload(WorkoutTemplate.exercises))
        .where(WorkoutTemplate.id == template.id)
    ).one()
    return _serialize_template(created)


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: int, db: Session = Depends(get_session)) -> Response:
    template = db.get(WorkoutTemplate, template_id)
    if template is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Template {template_id} not found.",
        )

    db.delete(template)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
