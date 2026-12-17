from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models import Equipment, MuscleGroup, SetType, TrackingType


# --- Exercises ---
class ExerciseCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    equipment: Equipment
    tracking_type: TrackingType = TrackingType.REPS
    primary_muscle: MuscleGroup
    secondary_muscles: list[MuscleGroup] = Field(default_factory=list)
    bw_load_factor: float = Field(default=0.0, ge=0.0, le=1.0)
    next_progression: Optional[str] = None
    default_rest_sec: int = Field(default=120, ge=15, le=600)


class ExerciseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    equipment: Equipment
    tracking_type: TrackingType
    primary_muscle: MuscleGroup
    secondary_muscles: list[str]
    bw_load_factor: float
    next_progression: Optional[str] = None
    default_rest_sec: int


# --- Templates ---
class TemplateExerciseCreate(BaseModel):
    exercise_id: int
    order_index: int = Field(default=0, ge=0)
    target_sets: int = Field(default=3, ge=1, le=20)
    rep_min: Optional[int] = Field(default=8, ge=1, le=100)
    rep_max: Optional[int] = Field(default=12, ge=1, le=100)
    target_duration_sec: Optional[int] = Field(default=None, ge=1, le=600)
    rest_sec: int = Field(default=120, ge=15, le=600)

    @model_validator(mode="after")
    def validate_targets(self) -> "TemplateExerciseCreate":
        if self.target_duration_sec is None:
            if self.rep_min is None or self.rep_max is None:
                raise ValueError("Provide either rep_min/rep_max or target_duration_sec.")
            if self.rep_min > self.rep_max:
                raise ValueError("rep_min cannot be greater than rep_max.")
        return self


class TemplateExerciseRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    exercise_id: int
    order_index: int
    target_sets: int
    rep_min: Optional[int] = None
    rep_max: Optional[int] = None
    target_duration_sec: Optional[int] = None
    rest_sec: int


class TemplateCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    notes: Optional[str] = None
    is_demo: bool = False
    exercises: list[TemplateExerciseCreate] = Field(default_factory=list)


class TemplateRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    notes: Optional[str] = None
    is_demo: bool = False
    exercises: list[TemplateExerciseRead] = Field(default_factory=list)


# --- Sessions & Sets ---
class SessionStart(BaseModel):
    template_id: Optional[int] = None
    readiness_score: Optional[int] = Field(default=None, ge=1, le=5)
    sleep_hours: Optional[float] = Field(default=None, ge=0.0, le=24.0)
    bodyweight_kg: Optional[float] = Field(default=None, gt=0.0)


class SessionFinish(BaseModel):
    notes: Optional[str] = None


class SetLogCreate(BaseModel):
    exercise_id: int
    set_number: int = Field(ge=1)
    set_type: SetType = SetType.WORKING
    # Positive = external/weighted, 0 = pure bodyweight, negative = band/machine assistance.
    weight_kg: float = 0.0
    reps: Optional[int] = Field(default=None, ge=1)
    duration_sec: Optional[int] = Field(default=None, ge=1)
    rir: Optional[int] = Field(default=None, ge=0, le=5)

    @model_validator(mode="after")
    def validate_reps_or_duration(self) -> "SetLogCreate":
        if self.reps is None and self.duration_sec is None:
            raise ValueError("Either 'reps' or 'duration_sec' must be provided.")
        return self


class SetLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: int
    exercise_id: int
    set_number: int
    set_type: SetType
    weight_kg: float
    reps: Optional[int] = None
    duration_sec: Optional[int] = None
    rir: Optional[int] = None
    completed_at: datetime


class SessionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    template_id: Optional[int] = None
    started_at: datetime
    ended_at: Optional[datetime] = None
    readiness_score: Optional[int] = None
    sleep_hours: Optional[float] = None
    bodyweight_kg: Optional[float] = None
    notes: Optional[str] = None
    is_demo: bool = False
    sets: list[SetLogRead] = Field(default_factory=list)


class SessionSummary(BaseModel):
    session: SessionRead
    duration_minutes: float
    total_sets: int
    working_sets: int
    total_effective_tonnage_kg: float


class GhostSet(BaseModel):
    set_number: int
    weight_kg: float
    reps: Optional[int] = None
    duration_sec: Optional[int] = None
    rir: Optional[int] = None


class GhostExerciseTarget(BaseModel):
    exercise_id: int
    exercise_name: str
    equipment: Equipment
    tracking_type: TrackingType
    bw_load_factor: float
    next_progression: Optional[str] = None
    target_sets: int
    rep_min: Optional[int] = None
    rep_max: Optional[int] = None
    target_duration_sec: Optional[int] = None
    rest_sec: int
    previous_sets: list[GhostSet] = Field(default_factory=list)
    suggestion: "OverloadSuggestion"


# --- Analytics Contracts ---
class E1RMPoint(BaseModel):
    session_id: int
    date: datetime
    best_e1rm: float
    rolling_pr: float
    top_effective_load_kg: float
    top_reps: int


class MuscleVolumeSummary(BaseModel):
    muscle: str
    effective_sets: float
    zone: Literal["under_mev", "optimal_mav", "high_mrv"]


class OverloadSuggestion(BaseModel):
    exercise_id: int
    action: Literal["increase_weight", "increase_reps", "advance_progression", "hold", "deload"]
    suggested_weight_kg: float
    suggested_reps: Optional[int] = None
    suggested_duration_sec: Optional[int] = None
    rationale: str


class PlateauStatus(BaseModel):
    exercise_id: int
    exercise_name: str
    is_plateau: bool
    slope_per_session: float
    sessions_analyzed: int
    recommendation: str


class FatiguePoint(BaseModel):
    date: str
    daily_tonnage: float
    acute_7d: float
    chronic_28d_weekly_avg: float
    acwr: Optional[float] = None
    band: Literal["deload", "sweet_spot", "elevated", "spike_risk", "insufficient_data"]
