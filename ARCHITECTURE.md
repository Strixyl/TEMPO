# TEMPO — Architecture & Data Science Specification

This document is the source of truth for TEMPO's architecture. Keep HTTP routes thin, keep UI components free of statistical math, and keep all Data Science logic inside pure, testable functions in `backend/app/analytics/`.

---

## 1. Architectural Principles

1. **Strict Separation of Concerns**
   - `routers/` handles HTTP validation, status codes, and DB session wiring—never formulas.
   - `analytics/` takes plain Python / pandas inputs and returns plain data structures—never imports FastAPI or DB sessions. This makes every formula unit-testable in milliseconds.
   - `frontend/features/` owns UI rendering and interaction state; `services/api.ts` owns network calls.
2. **Normalized Fact-Table Design**
   - Every logged set is an immutable-style row in `set_logs` linked to a `workout_session` and `exercise`.
   - Warmup sets are stored (so gym history stays complete) but **excluded by default** from all working-set volume, e1RM, and fatigue calculations.
3. **Portfolio Demo Readiness**
   - A deterministic seed script (`backend/scripts/seed_demo.py`) generates 16 weeks of realistic training data—including steady novice/intermediate progression, a realistic bench-press plateau, and a deload week—so analytics charts tell a real story immediately.

---

## 2. Relational Schema (5 Core Tables)

```text
exercises
  id                INTEGER PK
  name              TEXT UNIQUE NOT NULL
  equipment         TEXT NOT NULL        -- barbell | dumbbell | cable | machine | bodyweight | rings
  tracking_type     TEXT DEFAULT 'reps'  -- reps | duration (for isometric calisthenics holds)
  primary_muscle    TEXT NOT NULL        -- chest | back | quads | hamstrings | shoulders | ...
  secondary_muscles JSON NOT NULL        -- e.g. ["triceps", "front_delts"] (0.5x volume credit)
  bw_load_factor    FLOAT DEFAULT 0.0    -- 1.0 pull-up/dip, 0.65 push-up, 0.0 barbell/machine
  next_progression  TEXT (nullable)      -- e.g. "Archer Push-Up" or "Weighted Pull-Up (+2.5kg)"
  default_rest_sec  INTEGER DEFAULT 120

workout_templates
  id                INTEGER PK
  name              TEXT NOT NULL        -- e.g. "Hybrid Push", "Calisthenics Pull", "Lower + Core"
  notes             TEXT

template_exercises
  id                INTEGER PK
  template_id       INTEGER FK -> workout_templates.id
  exercise_id       INTEGER FK -> exercises.id
  order_index       INTEGER NOT NULL
  target_sets       INTEGER NOT NULL
  rep_min           INTEGER (nullable)   -- used when tracking_type == 'reps'
  rep_max           INTEGER (nullable)
  target_duration_sec INTEGER (nullable) -- used when tracking_type == 'duration'
  rest_sec          INTEGER NOT NULL

workout_sessions
  id                INTEGER PK
  template_id       INTEGER FK -> workout_templates.id (nullable for freestyle workouts)
  started_at        DATETIME NOT NULL
  ended_at          DATETIME (nullable while in progress)
  readiness_score   INTEGER (1-5, nullable)
  sleep_hours       FLOAT (nullable)
  bodyweight_kg     FLOAT (nullable)
  notes             TEXT

set_logs
  id                INTEGER PK
  session_id        INTEGER FK -> workout_sessions.id
  exercise_id       INTEGER FK -> exercises.id
  set_number        INTEGER NOT NULL
  set_type          TEXT NOT NULL        -- warmup | working | failure | dropset
  weight_kg         FLOAT DEFAULT 0.0    -- positive=weighted, 0=bodyweight, negative=assisted
  reps              INTEGER (nullable)   -- for rep-based sets
  duration_sec      INTEGER (nullable)   -- for isometric holds (L-sit, plank, front lever)
  rir               INTEGER (0-5, nullable)
  completed_at      DATETIME NOT NULL
```

---

## 3. Data Science Modules & Formulas (`backend/app/analytics/`)

### 3.1 `e1rm.py` — Effective Bodyweight Load, e1RM & Strength Trend
- **Purpose:** Normalize strength across rep ranges AND seamlessly support pure, weighted, and band-assisted calisthenics.
- **Effective Load Formula:**
  - `effective_load_kg = (bodyweight_kg * bw_load_factor) + weight_kg`
  - Examples: Pull-Up (`bw_load_factor=1.0`, `bw=75`, `weight=0` → `75 kg`), Weighted Dip (`+15 kg` → `90 kg`), Band-Assisted Pull-Up (`-15 kg` → `60 kg`), Push-Up (`bw_load_factor=0.65` → `48.75 kg`), Barbell (`bw_load_factor=0.0` → raw `weight_kg`).
- **e1RM Formulas (rep-based exercises):**
  - Epley: `e1rm = effective_load * (1 + reps / 30)` (when `reps == 1`, `e1rm = effective_load`)
  - Brzycki: `e1rm = effective_load * (36 / (37 - reps))` (valid for `1 <= reps <= 12`; fall back to Epley above 12 reps to avoid blow-up)
- **Session Metric:** Best working-set `e1rm` per `(session, exercise)` + cumulative rolling max (PR line).

### 3.2 `volume.py` — Fractional Muscle-Group Weekly Volume
- **Purpose:** Measure weekly hypertrophy stimulus without double-counting indirect work.
- **Rules:**
  - Filter out `set_type == "warmup"`.
  - Each valid set adds `+1.0` to `exercise.primary_muscle` and `+0.5` to each muscle in `exercise.secondary_muscles`.
- **Volume Zone Classification (configurable per muscle):**
  - `under_mev`: `< 6` effective sets/week
  - `optimal_mav`: `6–18` effective sets/week
  - `high_mrv`: `> 18` effective sets/week

### 3.3 `overload.py` — Double-Progression Recommender (Weights & Calisthenics)
- **Purpose:** Suggest concrete next-session targets (ghost values in the logger) for barbell lifts, bodyweight reps, and timed isometric holds.
- **Rep-based rules (given last session's working sets + target `[rep_min, rep_max]`):**
  1. If **all** working sets hit `>= rep_max` AND average `rir >= 2` (or `rir` is not logged):
     - If pure bodyweight with `next_progression` set and `load_increment_kg == 0`: suggest `advance_progression` (harder skill variation, e.g. *Archer Push-Up*).
     - Else: suggest `increase_weight` (`+2.5 kg` for barbells/weighted calisthenics, `+1.25–2.0 kg` for dumbbells/isolations) and reset target reps to `rep_min`.
  2. Else if average reps are within `[rep_min, rep_max)`: suggest `increase_reps` (hold load, target `+1 rep` on the lowest-rep set).
  3. Else if average reps fell below `rep_min`: suggest `hold` or `deload`.
- **Duration-based rules (isometric holds like L-Sit, Plank, Front Lever):**
  1. If all sets hit `duration_sec >= target_duration_sec` at `rir >= 2`: suggest `advance_progression` or bump target duration `+5s`.
  2. Else: hold load and aim for `+3s–5s` on the shortest set.

### 3.4 `plateau.py` — Rolling-Slope Plateau Detector
- **Purpose:** Statistically detect when strength progress stalls instead of relying on guesswork.
- **Method:**
  - Take the last `N` sessions (default `N = 5`) for an exercise and compute each session's best `e1rm`.
  - Fit an Ordinary Least Squares (OLS) linear trend of `e1rm` vs. session index (or weeks elapsed) using `scipy.stats.linregress`.
  - Flag a **plateau** when:
    - `N >= 4` sessions exist,
    - relative slope is near zero or negative (e.g., `< 0.25%` of mean e1RM per session), and
    - no new e1RM PR occurred in the last 3 sessions.

### 3.5 `fatigue.py` — ACWR Workload Ratio & Intra-Session Rep Drop-Off
- **Acute:Chronic Workload Ratio (ACWR):**
  - Compute daily tonnage (`sum(weight_kg * reps)` for non-warmup sets) or daily hard sets.
  - `acute = 7-day rolling sum` (or daily avg over 7d)
  - `chronic = 28-day rolling weekly average` (`28-day sum / 4`)
  - `acwr = acute / chronic` (guard against `chronic == 0`):
    - `< 0.8`: Detraining / Deload
    - `0.8 – 1.3`: Sweet spot (productive overload)
    - `> 1.5`: Spike risk (watch fatigue / recovery)
- **Intra-Session Rep Drop-Off:**
  - Across consecutive working sets at identical weight, compute `(first_set_reps - last_set_reps) / first_set_reps` to inspect local muscular fatigue and rest adequacy.

---

## 4. API Surface Contract (`/api/v1/...`)

| Domain | Method & Path | Responsibility |
|---|---|---|
| Health | `GET /health` | Service liveness check |
| Exercises | `GET /api/v1/exercises`, `POST /api/v1/exercises` | Exercise library + muscle weights |
| Templates | `GET/POST/DELETE /api/v1/templates` | Workout splits & target rep ranges |
| Sessions | `POST /api/v1/sessions` | Start a new workout session |
| Sessions | `GET /api/v1/sessions/{id}/ghost` | Previous working sets + overload suggestion |
| Sessions | `POST /api/v1/sessions/{id}/sets` | Log a set (`warmup`, `working`, `failure`, `dropset`) |
| Sessions | `PATCH /api/v1/sessions/{id}/finish` | Close session & store duration/notes |
| Analytics | `GET /api/v1/analytics/e1rm/{exercise_id}` | Historical e1RM series + PR curve |
| Analytics | `GET /api/v1/analytics/volume?weeks=4` | Fractional weekly sets per muscle + zones |
| Analytics | `GET /api/v1/analytics/overload/{exercise_id}` | Next-session target & explanation |
| Analytics | `GET /api/v1/analytics/plateaus` | Active plateau flags across tracked lifts |
| Analytics | `GET /api/v1/analytics/fatigue?days=28` | Daily ACWR timeline + current readiness band |
