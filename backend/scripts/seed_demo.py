"""Deterministic 16-week hybrid (Weights + Calisthenics) demo dataset generator for TEMPO.

Run from backend/:
    python -m scripts.seed_demo
    python -m scripts.seed_demo --reset

What this generates (seed=42, anchored to end near today):
    - 16 core exercises spanning barbells, dumbbells, cables, machines, bodyweight, and rings
      (both rep-based and isometric duration-based).
    - 3 demo WorkoutTemplates: Hybrid Push, Hybrid Pull, Legs + Core.
    - 16 weeks (48 sessions, Mon/Wed/Fri) of WorkoutSession + SetLog rows:
        * Realistic bodyweight drift (74.2 -> 75.4 kg) for effective calisthenics load math.
        * Warmup + working sets on compound lifts (tests warmup exclusion).
        * Steady progression on Squat (80 -> 112.5 kg), Pull-Up (BW -> +10 kg),
          Parallel Bar Dip (BW -> +12.5 kg), and L-Sit Hold (12s -> 28s).
        * Week 8 deload (~50% volume & reduced load) -> clear ACWR dip (< 0.8) and rebound.
        * Deliberate Bench Press plateau in Weeks 11-16 -> real signal for detect_plateau().
        * Push-Up hits 3x15 @ RIR 2 in Week 16 -> triggers calisthenics advance_progression.
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import random

from sqlmodel import Session, select

from app.database import engine, init_db
from app.models import (
    Equipment,
    Exercise,
    MuscleGroup,
    SetLog,
    SetType,
    TemplateExercise,
    TrackingType,
    WorkoutSession,
    WorkoutTemplate,
)

# ---------------------------------------------------------------------------
# 1. Exercise Catalog Blueprint (16 hybrid exercises)
# ---------------------------------------------------------------------------

EXERCISE_CATALOG: list[dict] = [
    # --- Hybrid Push ---
    {
        "name": "Barbell Bench Press",
        "equipment": Equipment.BARBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.CHEST,
        "secondary_muscles": [MuscleGroup.TRICEPS.value, MuscleGroup.SHOULDERS.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 180,
    },
    {
        "name": "Parallel Bar Dip",
        "equipment": Equipment.BODYWEIGHT,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.CHEST,
        "secondary_muscles": [MuscleGroup.TRICEPS.value, MuscleGroup.SHOULDERS.value],
        "bw_load_factor": 1.0,
        "next_progression": "Weighted Parallel Bar Dip (+2.5kg)",
        "default_rest_sec": 150,
    },
    {
        "name": "Overhead Press",
        "equipment": Equipment.BARBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.SHOULDERS,
        "secondary_muscles": [MuscleGroup.TRICEPS.value, MuscleGroup.CORE.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 150,
    },
    {
        "name": "Push-Up",
        "equipment": Equipment.BODYWEIGHT,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.CHEST,
        "secondary_muscles": [
            MuscleGroup.TRICEPS.value,
            MuscleGroup.SHOULDERS.value,
            MuscleGroup.CORE.value,
        ],
        "bw_load_factor": 0.65,
        "next_progression": "Archer Push-Up",
        "default_rest_sec": 90,
    },
    {
        "name": "Dumbbell Lateral Raise",
        "equipment": Equipment.DUMBBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.SHOULDERS,
        "secondary_muscles": [],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 75,
    },
    # --- Hybrid Pull ---
    {
        "name": "Pull-Up",
        "equipment": Equipment.BODYWEIGHT,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.BACK,
        "secondary_muscles": [MuscleGroup.BICEPS.value, MuscleGroup.CORE.value],
        "bw_load_factor": 1.0,
        "next_progression": "Weighted Pull-Up (+2.5kg)",
        "default_rest_sec": 150,
    },
    {
        "name": "Seated Cable Row",
        "equipment": Equipment.CABLE,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.BACK,
        "secondary_muscles": [MuscleGroup.BICEPS.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 120,
    },
    {
        "name": "Ring Row",
        "equipment": Equipment.RINGS,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.BACK,
        "secondary_muscles": [MuscleGroup.BICEPS.value, MuscleGroup.CORE.value],
        "bw_load_factor": 0.60,
        "next_progression": "Feet-Elevated Ring Row",
        "default_rest_sec": 90,
    },
    {
        "name": "Face Pull",
        "equipment": Equipment.CABLE,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.SHOULDERS,
        "secondary_muscles": [MuscleGroup.BACK.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 75,
    },
    {
        "name": "Dumbbell Curl",
        "equipment": Equipment.DUMBBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.BICEPS,
        "secondary_muscles": [],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 75,
    },
    # --- Legs + Core ---
    {
        "name": "Barbell Squat",
        "equipment": Equipment.BARBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.QUADS,
        "secondary_muscles": [MuscleGroup.GLUTES.value, MuscleGroup.CORE.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 180,
    },
    {
        "name": "Romanian Deadlift",
        "equipment": Equipment.BARBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.HAMSTRINGS,
        "secondary_muscles": [MuscleGroup.GLUTES.value, MuscleGroup.BACK.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 150,
    },
    {
        "name": "Bulgarian Split Squat",
        "equipment": Equipment.DUMBBELL,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.QUADS,
        "secondary_muscles": [MuscleGroup.GLUTES.value, MuscleGroup.HAMSTRINGS.value],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 120,
    },
    {
        "name": "Standing Calf Raise",
        "equipment": Equipment.MACHINE,
        "tracking_type": TrackingType.REPS,
        "primary_muscle": MuscleGroup.CALVES,
        "secondary_muscles": [],
        "bw_load_factor": 0.0,
        "next_progression": None,
        "default_rest_sec": 75,
    },
    {
        "name": "L-Sit Hold",
        "equipment": Equipment.RINGS,
        "tracking_type": TrackingType.DURATION,
        "primary_muscle": MuscleGroup.CORE,
        "secondary_muscles": [MuscleGroup.SHOULDERS.value, MuscleGroup.TRICEPS.value],
        "bw_load_factor": 1.0,
        "next_progression": "V-Sit Progression",
        "default_rest_sec": 90,
    },
    {
        "name": "Hollow Body Hold",
        "equipment": Equipment.BODYWEIGHT,
        "tracking_type": TrackingType.DURATION,
        "primary_muscle": MuscleGroup.CORE,
        "secondary_muscles": [],
        "bw_load_factor": 0.65,
        "next_progression": "Dragon Flag Negative",
        "default_rest_sec": 75,
    },
]

# ---------------------------------------------------------------------------
# 2. Starter Templates (3-day Hybrid Push / Pull / Legs + Core)
# ---------------------------------------------------------------------------

TEMPLATE_BLUEPRINTS: list[dict] = [
    {
        "name": "Hybrid Push",
        "notes": "Barbell pressing paired with weighted dips and bodyweight push-up progressions.",
        "exercises": [
            ("Barbell Bench Press", 4, 6, 8, None, 180),
            ("Parallel Bar Dip", 3, 8, 12, None, 150),
            ("Overhead Press", 3, 6, 10, None, 150),
            ("Push-Up", 3, 10, 15, None, 90),
            ("Dumbbell Lateral Raise", 3, 12, 15, None, 75),
        ],
    },
    {
        "name": "Hybrid Pull",
        "notes": "Weighted pull-ups, cable rows, and gymnastic ring horizontal pulling.",
        "exercises": [
            ("Pull-Up", 4, 6, 10, None, 150),
            ("Seated Cable Row", 3, 8, 12, None, 120),
            ("Ring Row", 3, 10, 15, None, 90),
            ("Face Pull", 3, 12, 15, None, 75),
            ("Dumbbell Curl", 3, 10, 14, None, 75),
        ],
    },
    {
        "name": "Legs + Core",
        "notes": "Lower-body strength compounds paired with isometric calisthenics core holds.",
        "exercises": [
            ("Barbell Squat", 4, 5, 8, None, 180),
            ("Romanian Deadlift", 3, 8, 10, None, 150),
            ("Bulgarian Split Squat", 3, 8, 12, None, 120),
            ("Standing Calf Raise", 3, 12, 15, None, 75),
            ("L-Sit Hold", 3, None, None, 30, 90),
            ("Hollow Body Hold", 3, None, None, 60, 75),
        ],
    },
]


# ---------------------------------------------------------------------------
# 3. 16-Week Progression Prescriptions (Transparent & Deterministic)
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class ExerciseWeekPlan:
    weight_kg: float
    working_reps: tuple[int, ...] = ()
    working_durations: tuple[int, ...] = ()
    rir: int = 2
    warmup_loads: tuple[tuple[float, int], ...] = ()


def _bench_plan(week: int) -> ExerciseWeekPlan:
    """Steady build W1-W10 -> deliberate plateau W11-W16 (PR peaks W10 at 82.5x7 = 101.75 e1RM)."""
    if week == 8:  # Deload
        return ExerciseWeekPlan(65.0, (6, 6), rir=4, warmup_loads=((40.0, 8),))

    schedule: dict[int, tuple[float, tuple[int, ...], int]] = {
        1: (65.0, (8, 8, 7, 7), 2),
        2: (67.5, (8, 7, 7, 6), 2),
        3: (70.0, (7, 7, 6, 6), 2),
        4: (72.5, (7, 7, 6, 6), 2),
        5: (75.0, (7, 6, 6, 6), 2),
        6: (77.5, (7, 6, 6, 5), 2),
        7: (80.0, (7, 6, 6, 5), 1),
        9: (80.0, (7, 7, 6, 6), 2),
        10: (82.5, (7, 6, 6, 5), 1),  # Overall PR: 82.5 * (1 + 7/30) = 101.75 kg
        # Deliberate 6-week plateau: flat e1RM ~98.7-99.0 kg, no new PR
        11: (82.5, (6, 6, 5, 5), 1),
        12: (82.5, (6, 5, 5, 5), 1),
        13: (80.0, (7, 6, 6, 5), 1),
        14: (82.5, (6, 6, 5, 5), 0),
        15: (80.0, (7, 6, 6, 5), 1),
        16: (82.5, (6, 6, 5, 5), 1),
    }
    weight, reps, rir = schedule[week]
    return ExerciseWeekPlan(
        weight_kg=weight,
        working_reps=reps,
        rir=rir,
        warmup_loads=((40.0, 8), (round(weight * 0.75 / 2.5) * 2.5, 5)),
    )


def _dip_plan(week: int) -> ExerciseWeekPlan:
    """Bodyweight dips progressing to +12.5 kg weighted."""
    if week == 8:
        return ExerciseWeekPlan(0.0, (8, 8), rir=4)
    schedule: dict[int, tuple[float, tuple[int, ...]]] = {
        1: (0.0, (8, 8, 7)),
        2: (0.0, (9, 9, 8)),
        3: (0.0, (11, 10, 10)),
        4: (2.5, (9, 8, 8)),
        5: (2.5, (10, 10, 9)),
        6: (5.0, (9, 8, 8)),
        7: (5.0, (10, 10, 9)),
        9: (5.0, (11, 10, 10)),
        10: (7.5, (9, 9, 8)),
        11: (7.5, (10, 10, 9)),
        12: (10.0, (9, 8, 8)),
        13: (10.0, (10, 9, 9)),
        14: (10.0, (11, 10, 10)),
        15: (12.5, (9, 9, 8)),
        16: (12.5, (10, 10, 9)),
    }
    w, reps = schedule[week]
    warmups = ((0.0, 6),) if w >= 5.0 else ()
    return ExerciseWeekPlan(w, reps, rir=2, warmup_loads=warmups)


def _ohp_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(35.0, (6, 6), rir=4)
    weight = 37.5 + ((week - 1) // 3) * 2.5
    reps_in_step = 7 + ((week - 1) % 3)
    return ExerciseWeekPlan(
        weight_kg=weight,
        working_reps=(reps_in_step, reps_in_step, max(6, reps_in_step - 1)),
        rir=2,
        warmup_loads=((20.0, 8),),
    )


def _pushup_plan(week: int) -> ExerciseWeekPlan:
    """Pure bodyweight push-up hitting 3x15 @ RIR 2 in Week 16 -> advance_progression."""
    if week == 8:
        return ExerciseWeekPlan(0.0, (10, 10), rir=4)
    if week == 16:
        return ExerciseWeekPlan(0.0, (15, 15, 15), rir=2)
    base = min(14, 10 + (week // 3))
    return ExerciseWeekPlan(0.0, (base, base, max(9, base - 1)), rir=2)


def _lat_raise_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(8.0, (12, 12), rir=4)
    weight = 8.0 if week <= 6 else (10.0 if week <= 12 else 12.0)
    reps = 12 + (week % 3)
    return ExerciseWeekPlan(weight, (reps, reps, max(11, reps - 1)), rir=2)


def _pullup_plan(week: int) -> ExerciseWeekPlan:
    """Calisthenics flagship: pure bodyweight -> +10 kg weighted pull-up."""
    if week == 8:
        return ExerciseWeekPlan(0.0, (6, 6), rir=4)
    schedule: dict[int, tuple[float, tuple[int, ...]]] = {
        1: (0.0, (7, 6, 6, 5)),
        2: (0.0, (8, 7, 7, 6)),
        3: (0.0, (9, 8, 8, 7)),
        4: (0.0, (10, 9, 9, 8)),
        5: (2.5, (7, 7, 6, 6)),
        6: (2.5, (8, 8, 7, 7)),
        7: (5.0, (7, 7, 6, 6)),
        9: (5.0, (8, 8, 7, 7)),
        10: (5.0, (9, 8, 8, 7)),
        11: (7.5, (7, 7, 6, 6)),
        12: (7.5, (8, 8, 7, 7)),
        13: (7.5, (9, 8, 8, 7)),
        14: (10.0, (7, 7, 6, 6)),
        15: (10.0, (8, 7, 7, 6)),
        16: (10.0, (8, 8, 7, 7)),
    }
    w, reps = schedule[week]
    warmups = ((0.0, 5),) if w >= 2.5 else ()
    return ExerciseWeekPlan(w, reps, rir=2, warmup_loads=warmups)


def _cable_row_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(45.0, (8, 8), rir=4)
    weight = 50.0 + ((week - 1) // 3) * 5.0
    reps = 9 + ((week - 1) % 3)
    return ExerciseWeekPlan(weight, (reps, reps, reps - 1), rir=2)


def _ring_row_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(0.0, (10, 10), rir=4)
    base = min(14, 10 + (week // 4))
    return ExerciseWeekPlan(0.0, (base, base, base - 1), rir=2)


def _face_pull_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(15.0, (12, 12), rir=4)
    weight = 17.5 if week <= 8 else 22.5
    return ExerciseWeekPlan(weight, (14, 14, 13), rir=2)


def _curl_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(10.0, (10, 10), rir=4)
    weight = 12.0 if week <= 7 else 14.0
    reps = 10 + (week % 4)
    return ExerciseWeekPlan(weight, (reps, reps, max(9, reps - 1)), rir=2)


def _squat_plan(week: int) -> ExerciseWeekPlan:
    """Steady strength progression: 80 kg -> 112.5 kg (healthy upward e1RM slope)."""
    if week == 8:
        return ExerciseWeekPlan(75.0, (5, 5), rir=4, warmup_loads=((40.0, 8), (60.0, 5)))
    schedule: dict[int, tuple[float, tuple[int, ...]]] = {
        1: (80.0, (6, 6, 6, 5)),
        2: (82.5, (6, 6, 6, 6)),
        3: (85.0, (7, 6, 6, 6)),
        4: (87.5, (7, 7, 6, 6)),
        5: (90.0, (7, 7, 6, 6)),
        6: (92.5, (7, 7, 7, 6)),
        7: (95.0, (7, 7, 6, 6)),
        9: (97.5, (7, 7, 6, 6)),
        10: (100.0, (7, 7, 6, 6)),
        11: (102.5, (7, 7, 7, 6)),
        12: (105.0, (7, 7, 6, 6)),
        13: (107.5, (7, 7, 7, 6)),
        14: (110.0, (7, 7, 6, 6)),
        15: (110.0, (8, 7, 7, 7)),
        16: (112.5, (8, 7, 7, 7)),
    }
    w, reps = schedule[week]
    return ExerciseWeekPlan(
        weight_kg=w,
        working_reps=reps,
        rir=2,
        warmup_loads=((40.0, 8), (round(w * 0.72 / 2.5) * 2.5, 5)),
    )


def _rdl_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(60.0, (8, 8), rir=4, warmup_loads=((40.0, 8),))
    weight = 70.0 + ((week - 1) // 2) * 2.5
    reps = 8 + (week % 2)
    return ExerciseWeekPlan(weight, (reps, reps, reps), rir=2, warmup_loads=((40.0, 8),))


def _bss_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(12.0, (8, 8), rir=4)
    weight = 14.0 + ((week - 1) // 4) * 2.0
    reps = 9 + (week % 3)
    return ExerciseWeekPlan(weight, (reps, reps, max(8, reps - 1)), rir=2)


def _calf_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(40.0, (12, 12), rir=4)
    weight = 50.0 + ((week - 1) // 4) * 5.0
    return ExerciseWeekPlan(weight, (14, 13, 12), rir=2)


def _lsit_plan(week: int) -> ExerciseWeekPlan:
    """Isometric duration progression: 12s -> 28s over 16 weeks."""
    if week == 8:
        return ExerciseWeekPlan(0.0, working_durations=(14, 14), rir=4)
    top_sec = 12 + week  # W1: 13s -> W16: 28s
    return ExerciseWeekPlan(
        weight_kg=0.0,
        working_durations=(top_sec, max(10, top_sec - 2), max(10, top_sec - 3)),
        rir=2,
    )


def _hollow_plan(week: int) -> ExerciseWeekPlan:
    if week == 8:
        return ExerciseWeekPlan(0.0, working_durations=(30, 30), rir=4)
    top_sec = 30 + int(week * 1.5)  # W1: 31s -> W16: 54s
    return ExerciseWeekPlan(
        weight_kg=0.0,
        working_durations=(top_sec, top_sec - 3, top_sec - 5),
        rir=2,
    )


EXERCISE_PLANS = {
    "Barbell Bench Press": _bench_plan,
    "Parallel Bar Dip": _dip_plan,
    "Overhead Press": _ohp_plan,
    "Push-Up": _pushup_plan,
    "Dumbbell Lateral Raise": _lat_raise_plan,
    "Pull-Up": _pullup_plan,
    "Seated Cable Row": _cable_row_plan,
    "Ring Row": _ring_row_plan,
    "Face Pull": _face_pull_plan,
    "Dumbbell Curl": _curl_plan,
    "Barbell Squat": _squat_plan,
    "Romanian Deadlift": _rdl_plan,
    "Bulgarian Split Squat": _bss_plan,
    "Standing Calf Raise": _calf_plan,
    "L-Sit Hold": _lsit_plan,
    "Hollow Body Hold": _hollow_plan,
}


# ---------------------------------------------------------------------------
# 4. Seeding Entrypoint
# ---------------------------------------------------------------------------

def _upsert_exercises(db: Session) -> dict[str, Exercise]:
    existing = {ex.name: ex for ex in db.exec(select(Exercise)).all()}
    for spec in EXERCISE_CATALOG:
        if spec["name"] not in existing:
            ex = Exercise(**spec)
            db.add(ex)
            db.flush()
            existing[ex.name] = ex
    return existing


def _create_demo_templates(db: Session, exercises: dict[str, Exercise]) -> dict[str, WorkoutTemplate]:
    templates: dict[str, WorkoutTemplate] = {}
    for bp in TEMPLATE_BLUEPRINTS:
        tpl = WorkoutTemplate(name=bp["name"], notes=bp["notes"], is_demo=True)
        db.add(tpl)
        db.flush()
        for idx, (ex_name, sets, rep_min, rep_max, dur_sec, rest_sec) in enumerate(bp["exercises"]):
            db.add(
                TemplateExercise(
                    template_id=tpl.id,
                    exercise_id=exercises[ex_name].id,
                    order_index=idx,
                    target_sets=sets,
                    rep_min=rep_min,
                    rep_max=rep_max,
                    target_duration_sec=dur_sec,
                    rest_sec=rest_sec,
                )
            )
        templates[bp["name"]] = tpl
    return templates


def _clear_demo_data(db: Session) -> tuple[int, int]:
    demo_sessions = db.exec(select(WorkoutSession).where(WorkoutSession.is_demo == True)).all()  # noqa: E712
    demo_templates = db.exec(select(WorkoutTemplate).where(WorkoutTemplate.is_demo == True)).all()  # noqa: E712
    for s in demo_sessions:
        db.delete(s)
    for t in demo_templates:
        db.delete(t)
    db.flush()
    return len(demo_sessions), len(demo_templates)


def seed_demo_data(reset: bool = False) -> dict[str, int]:
    """Seed deterministic 16-week hybrid demo data. Idempotent unless reset=True."""
    init_db()
    rng = random.Random(42)

    with Session(engine) as db:
        if reset:
            removed_s, removed_t = _clear_demo_data(db)
            print(f"[seed_demo] Reset: removed {removed_s} demo sessions and {removed_t} demo templates.")

        existing_demo = db.exec(
            select(WorkoutSession).where(WorkoutSession.is_demo == True)  # noqa: E712
        ).first()
        if existing_demo is not None:
            session_count = len(
                db.exec(select(WorkoutSession).where(WorkoutSession.is_demo == True)).all()  # noqa: E712
            )
            print(f"[seed_demo] Demo data already exists ({session_count} sessions). Use --reset to regenerate.")
            return {"sessions": session_count, "sets": 0, "skipped": 1}

        exercises = _upsert_exercises(db)
        templates = _create_demo_templates(db, exercises)

        # Anchor 16 weeks (112 days) ending 1 day ago so rolling 7d/28d queries are always populated.
        today_utc = datetime.now(timezone.utc).replace(hour=17, minute=30, second=0, microsecond=0)
        week1_monday = today_utc - timedelta(days=112)

        split_days = [
            (0, "Hybrid Push"),   # Day 0 of week (Mon)
            (2, "Hybrid Pull"),   # Day 2 of week (Wed)
            (4, "Legs + Core"),   # Day 4 of week (Fri)
        ]

        total_sessions = 0
        total_sets = 0

        for week in range(1, 17):
            is_deload = week == 8
            # Gentle bodyweight drift 74.2 -> 75.4 kg over 16 weeks
            base_bw = 74.2 + (week - 1) * (1.2 / 15.0)

            for day_offset, template_name in split_days:
                started_at = week1_monday + timedelta(days=(week - 1) * 7 + day_offset)
                bw_kg = round(base_bw + rng.uniform(-0.25, 0.25), 1)
                readiness = 5 if is_deload else rng.choice([3, 4, 4, 5])
                sleep_hrs = round(rng.uniform(7.5, 8.5) if is_deload else rng.uniform(6.6, 8.2), 1)

                note = None
                if is_deload:
                    note = f"Week {week} planned deload — reduced volume & RPE."
                elif template_name == "Hybrid Push" and week >= 11:
                    note = "Bench feeling heavy near 82.5kg; reps holding flat."
                elif template_name == "Hybrid Pull" and week == 14:
                    note = "First session hitting +10kg weighted pull-ups!"

                workout = WorkoutSession(
                    template_id=templates[template_name].id,
                    started_at=started_at,
                    readiness_score=readiness,
                    sleep_hours=sleep_hrs,
                    bodyweight_kg=bw_kg,
                    notes=note,
                    is_demo=True,
                )
                db.add(workout)
                db.flush()
                total_sessions += 1

                cursor_time = started_at + timedelta(minutes=4)
                bp = next(b for b in TEMPLATE_BLUEPRINTS if b["name"] == template_name)

                for ex_name, *_ in bp["exercises"]:
                    ex = exercises[ex_name]
                    plan = EXERCISE_PLANS[ex_name](week)
                    set_num = 1

                    # Warmup sets (stored in DB, excluded from DS working-set metrics)
                    for w_load, w_reps in plan.warmup_loads:
                        db.add(
                            SetLog(
                                session_id=workout.id,
                                exercise_id=ex.id,
                                set_number=set_num,
                                set_type=SetType.WARMUP,
                                weight_kg=w_load,
                                reps=w_reps,
                                duration_sec=None,
                                rir=None,
                                completed_at=cursor_time,
                            )
                        )
                        set_num += 1
                        total_sets += 1
                        cursor_time += timedelta(minutes=2)

                    # Working sets (rep-based vs duration-based)
                    if ex.tracking_type == TrackingType.REPS:
                        for reps in plan.working_reps:
                            db.add(
                                SetLog(
                                    session_id=workout.id,
                                    exercise_id=ex.id,
                                    set_number=set_num,
                                    set_type=SetType.WORKING,
                                    weight_kg=plan.weight_kg,
                                    reps=reps,
                                    duration_sec=None,
                                    rir=plan.rir,
                                    completed_at=cursor_time,
                                )
                            )
                            set_num += 1
                            total_sets += 1
                            cursor_time += timedelta(minutes=3)
                    else:
                        for dur_sec in plan.working_durations:
                            db.add(
                                SetLog(
                                    session_id=workout.id,
                                    exercise_id=ex.id,
                                    set_number=set_num,
                                    set_type=SetType.WORKING,
                                    weight_kg=plan.weight_kg,
                                    reps=None,
                                    duration_sec=dur_sec,
                                    rir=plan.rir,
                                    completed_at=cursor_time,
                                )
                            )
                            set_num += 1
                            total_sets += 1
                            cursor_time += timedelta(minutes=2)

                workout.ended_at = cursor_time
                db.add(workout)

        db.commit()

    print(
        f"[seed_demo] Seeded {len(EXERCISE_CATALOG)} exercises, "
        f"{len(TEMPLATE_BLUEPRINTS)} templates, {total_sessions} sessions, and {total_sets} sets."
    )
    return {
        "exercises": len(EXERCISE_CATALOG),
        "templates": len(TEMPLATE_BLUEPRINTS),
        "sessions": total_sessions,
        "sets": total_sets,
        "skipped": 0,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed deterministic 16-week TEMPO demo data.")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Delete existing demo sessions/templates before re-seeding (preserves personal data).",
    )
    args = parser.parse_args()
    seed_demo_data(reset=args.reset)


if __name__ == "__main__":
    main()
