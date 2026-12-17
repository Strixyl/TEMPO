export type Equipment =
  | "barbell"
  | "dumbbell"
  | "cable"
  | "machine"
  | "bodyweight"
  | "rings";

export type TrackingType = "reps" | "duration";

export type MuscleGroup =
  | "chest"
  | "back"
  | "quads"
  | "hamstrings"
  | "glutes"
  | "shoulders"
  | "biceps"
  | "triceps"
  | "calves"
  | "core";

export type SetType = "warmup" | "working" | "failure" | "dropset";

export type DataMode = "personal" | "demo";

export interface Exercise {
  id: number;
  name: string;
  equipment: Equipment;
  tracking_type: TrackingType;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  bw_load_factor: number;
  next_progression?: string | null;
  default_rest_sec: number;
}

export interface ExerciseCreatePayload {
  name: string;
  equipment: Equipment;
  tracking_type: TrackingType;
  primary_muscle: MuscleGroup;
  secondary_muscles: MuscleGroup[];
  bw_load_factor: number;
  next_progression?: string | null;
  default_rest_sec: number;
}

export interface TemplateExercise {
  id: number;
  exercise_id: number;
  order_index: number;
  target_sets: number;
  rep_min?: number | null;
  rep_max?: number | null;
  target_duration_sec?: number | null;
  rest_sec: number;
}

export interface TemplateExerciseCreatePayload {
  exercise_id: number;
  order_index: number;
  target_sets: number;
  rep_min?: number | null;
  rep_max?: number | null;
  target_duration_sec?: number | null;
  rest_sec: number;
}

export interface WorkoutTemplate {
  id: number;
  name: string;
  notes?: string | null;
  is_demo?: boolean;
  exercises: TemplateExercise[];
}

export interface TemplateCreatePayload {
  name: string;
  notes?: string | null;
  is_demo?: boolean;
  exercises: TemplateExerciseCreatePayload[];
}

export interface SetLog {
  id: number;
  session_id: number;
  exercise_id: number;
  set_number: number;
  set_type: SetType;
  /** Positive = weighted, 0 = bodyweight, negative = band/machine assistance. */
  weight_kg: number;
  reps?: number | null;
  duration_sec?: number | null;
  rir?: number | null;
  completed_at: string;
}

export interface SetLogCreatePayload {
  exercise_id: number;
  set_number: number;
  set_type: SetType;
  weight_kg: number;
  reps?: number | null;
  duration_sec?: number | null;
  rir?: number | null;
}

export interface WorkoutSession {
  id: number;
  template_id?: number | null;
  started_at: string;
  ended_at?: string | null;
  readiness_score?: number | null;
  sleep_hours?: number | null;
  bodyweight_kg?: number | null;
  notes?: string | null;
  is_demo?: boolean;
  sets: SetLog[];
}

export interface SessionStartPayload {
  template_id?: number | null;
  readiness_score?: number | null;
  sleep_hours?: number | null;
  bodyweight_kg?: number | null;
}

export interface SessionSummary {
  session: WorkoutSession;
  duration_minutes: number;
  total_sets: number;
  working_sets: number;
  total_effective_tonnage_kg: number;
}

export interface GhostSet {
  set_number: number;
  weight_kg: number;
  reps?: number | null;
  duration_sec?: number | null;
  rir?: number | null;
}

export interface GhostExerciseTarget {
  exercise_id: number;
  exercise_name: string;
  equipment: Equipment;
  tracking_type: TrackingType;
  bw_load_factor: number;
  next_progression?: string | null;
  target_sets: number;
  rep_min?: number | null;
  rep_max?: number | null;
  target_duration_sec?: number | null;
  rest_sec: number;
  previous_sets: GhostSet[];
  suggestion: OverloadSuggestion;
}

export interface E1RMPoint {
  session_id: number;
  date: string;
  best_e1rm: number;
  rolling_pr: number;
  top_effective_load_kg: number;
  top_reps: number;
}

export interface MuscleVolumeSummary {
  muscle: MuscleGroup;
  effective_sets: number;
  zone: "under_mev" | "optimal_mav" | "high_mrv";
}

export interface OverloadSuggestion {
  exercise_id: number;
  action: "increase_weight" | "increase_reps" | "advance_progression" | "hold" | "deload";
  suggested_weight_kg: number;
  suggested_reps?: number | null;
  suggested_duration_sec?: number | null;
  rationale: string;
}

export interface PlateauStatus {
  exercise_id: number;
  exercise_name: string;
  is_plateau: boolean;
  slope_per_session: number;
  sessions_analyzed: number;
  recommendation: string;
}

export interface FatiguePoint {
  date: string;
  daily_tonnage: number;
  acute_7d: number;
  chronic_28d_weekly_avg: number;
  acwr: number | null;
  band: "deload" | "sweet_spot" | "elevated" | "spike_risk" | "insufficient_data";
}
