from datetime import datetime, timezone
from enum import Enum
from typing import Optional

from sqlalchemy import Column, JSON
from sqlmodel import Field, Relationship, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Equipment(str, Enum):
    BARBELL = "barbell"
    DUMBBELL = "dumbbell"
    CABLE = "cable"
    MACHINE = "machine"
    BODYWEIGHT = "bodyweight"
    RINGS = "rings"


class TrackingType(str, Enum):
    REPS = "reps"
    DURATION = "duration"


class MuscleGroup(str, Enum):
    CHEST = "chest"
    BACK = "back"
    QUADS = "quads"
    HAMSTRINGS = "hamstrings"
    GLUTES = "glutes"
    SHOULDERS = "shoulders"
    BICEPS = "biceps"
    TRICEPS = "triceps"
    CALVES = "calves"
    CORE = "core"


class SetType(str, Enum):
    WARMUP = "warmup"
    WORKING = "working"
    FAILURE = "failure"
    DROPSET = "dropset"


class Exercise(SQLModel, table=True):
    __tablename__ = "exercises"

    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True)
    equipment: Equipment
    tracking_type: TrackingType = Field(default=TrackingType.REPS)
    primary_muscle: MuscleGroup
    secondary_muscles: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))
    # Fraction of user bodyweight moved per rep (e.g. 1.0 pull-up/dip, 0.65 push-up, 0.0 barbell).
    bw_load_factor: float = Field(default=0.0, ge=0.0, le=1.0)
    # Optional calisthenics skill progression cue (e.g. "Archer Push-Up or +2.5kg weighted").
    next_progression: Optional[str] = None
    default_rest_sec: int = Field(default=120, ge=15, le=600)


class WorkoutTemplate(SQLModel, table=True):
    __tablename__ = "workout_templates"

    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True)
    notes: Optional[str] = None
    is_demo: bool = Field(default=False, index=True)

    exercises: list["TemplateExercise"] = Relationship(
        back_populates="template",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )


class TemplateExercise(SQLModel, table=True):
    __tablename__ = "template_exercises"

    id: Optional[int] = Field(default=None, primary_key=True)
    template_id: int = Field(
        foreign_key="workout_templates.id",
        index=True,
        ondelete="CASCADE",
    )
    exercise_id: int = Field(foreign_key="exercises.id", index=True)
    order_index: int = Field(default=0, ge=0)
    target_sets: int = Field(default=3, ge=1, le=20)
    rep_min: Optional[int] = Field(default=None, ge=1, le=100)
    rep_max: Optional[int] = Field(default=None, ge=1, le=100)
    target_duration_sec: Optional[int] = Field(default=None, ge=1, le=600)
    rest_sec: int = Field(default=120, ge=15, le=600)

    template: Optional[WorkoutTemplate] = Relationship(back_populates="exercises")


class WorkoutSession(SQLModel, table=True):
    __tablename__ = "workout_sessions"

    id: Optional[int] = Field(default=None, primary_key=True)
    template_id: Optional[int] = Field(
        default=None,
        foreign_key="workout_templates.id",
        index=True,
        ondelete="SET NULL",
    )
    started_at: datetime = Field(default_factory=utc_now, index=True)
    ended_at: Optional[datetime] = None
    readiness_score: Optional[int] = Field(default=None, ge=1, le=5)
    sleep_hours: Optional[float] = Field(default=None, ge=0.0, le=24.0)
    bodyweight_kg: Optional[float] = Field(default=None, gt=0.0)
    notes: Optional[str] = None
    is_demo: bool = Field(default=False, index=True)

    sets: list["SetLog"] = Relationship(
        back_populates="session",
        sa_relationship_kwargs={"cascade": "all, delete-orphan"},
    )


class SetLog(SQLModel, table=True):
    """Core fact table: every logged set across all workout sessions."""

    __tablename__ = "set_logs"

    id: Optional[int] = Field(default=None, primary_key=True)
    session_id: int = Field(
        foreign_key="workout_sessions.id",
        index=True,
        ondelete="CASCADE",
    )
    exercise_id: int = Field(foreign_key="exercises.id", index=True)
    set_number: int = Field(ge=1)
    set_type: SetType = Field(default=SetType.WORKING)
    # External/added load in kg: positive = weighted, 0 = pure bodyweight, negative = assisted (band/machine).
    weight_kg: float = Field(default=0.0)
    reps: Optional[int] = Field(default=None, ge=1)
    duration_sec: Optional[int] = Field(default=None, ge=1)
    rir: Optional[int] = Field(default=None, ge=0, le=5)
    completed_at: datetime = Field(default_factory=utc_now, index=True)

    session: Optional[WorkoutSession] = Relationship(back_populates="sets")
