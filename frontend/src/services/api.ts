import type {
  E1RMPoint,
  Exercise,
  ExerciseCreatePayload,
  FatiguePoint,
  GhostExerciseTarget,
  MuscleVolumeSummary,
  OverloadSuggestion,
  PlateauStatus,
  SessionStartPayload,
  SessionSummary,
  SetLog,
  SetLogCreatePayload,
  TemplateCreatePayload,
  WorkoutSession,
  WorkoutTemplate,
} from "../types/workout";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });

  if (!response.ok) {
    let detail = await response.text();
    try {
      const parsed = JSON.parse(detail) as { detail?: string };
      if (parsed.detail) detail = parsed.detail;
    } catch {
      // Keep raw text when not JSON
    }
    throw new Error(`TEMPO API ${response.status}: ${detail}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export const tempoApi = {
  // Exercises & Templates
  listExercises: () => request<Exercise[]>("/exercises/"),
  createExercise: (payload: ExerciseCreatePayload) =>
    request<Exercise>("/exercises/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listTemplates: (isDemo?: boolean) =>
    request<WorkoutTemplate[]>(`/templates/${buildQuery({ is_demo: isDemo })}`),
  createTemplate: (payload: TemplateCreatePayload) =>
    request<WorkoutTemplate>("/templates/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteTemplate: (templateId: number) =>
    request<void>(`/templates/${templateId}`, { method: "DELETE" }),

  // Sessions & Set Logging
  listSessions: (isDemo?: boolean, limit = 20) =>
    request<WorkoutSession[]>(`/sessions/${buildQuery({ is_demo: isDemo, limit })}`),
  startSession: (payload: SessionStartPayload) =>
    request<WorkoutSession>("/sessions/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getSession: (sessionId: number) => request<WorkoutSession>(`/sessions/${sessionId}`),
  getGhostTargets: (sessionId: number, exerciseIds?: number[]) =>
    request<GhostExerciseTarget[]>(
      `/sessions/${sessionId}/ghost${buildQuery({
        exercise_ids: exerciseIds && exerciseIds.length > 0 ? exerciseIds.join(",") : undefined,
      })}`
    ),
  logSet: (sessionId: number, payload: SetLogCreatePayload) =>
    request<SetLog>(`/sessions/${sessionId}/sets`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  deleteSet: (sessionId: number, setId: number) =>
    request<void>(`/sessions/${sessionId}/sets/${setId}`, { method: "DELETE" }),
  finishSession: (sessionId: number, notes?: string) =>
    request<SessionSummary>(`/sessions/${sessionId}/finish`, {
      method: "PATCH",
      body: JSON.stringify({ notes: notes || null }),
    }),

  // Data Science Analytics
  getE1RM: (exerciseId: number, isDemo?: boolean, formula: "epley" | "brzycki" = "epley") =>
    request<E1RMPoint[]>(
      `/analytics/e1rm/${exerciseId}${buildQuery({ is_demo: isDemo, formula })}`
    ),
  getWeeklyVolume: (weeks = 4, isDemo?: boolean) =>
    request<MuscleVolumeSummary[]>(
      `/analytics/volume${buildQuery({ weeks, is_demo: isDemo })}`
    ),
  getOverloadSuggestion: (exerciseId: number, isDemo?: boolean) =>
    request<OverloadSuggestion>(
      `/analytics/overload/${exerciseId}${buildQuery({ is_demo: isDemo })}`
    ),
  getPlateaus: (windowSessions = 5, isDemo?: boolean) =>
    request<PlateauStatus[]>(
      `/analytics/plateaus${buildQuery({ window_sessions: windowSessions, is_demo: isDemo })}`
    ),
  getFatigue: (days = 90, isDemo?: boolean) =>
    request<FatiguePoint[]>(`/analytics/fatigue${buildQuery({ days, is_demo: isDemo })}`),
};
