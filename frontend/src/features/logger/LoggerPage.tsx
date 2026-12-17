import { useEffect, useId, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Dumbbell,
  Play,
  Plus,
  Sparkles,
} from "lucide-react";
import { Panel } from "../../components/Panel";
import { tempoApi } from "../../services/api";
import { useWorkoutStore } from "../../store/useWorkoutStore";
import type {
  Exercise,
  SessionSummary,
  WorkoutSession,
  WorkoutTemplate,
} from "../../types/workout";
import { ExerciseSetCard } from "./components/ExerciseSetCard";
import { PlateCalcPanel } from "./components/PlateCalcPanel";
import { RestTimerBar } from "./components/RestTimerBar";

interface LoggerPageProps {
  preselectedTemplateId?: number | null;
  onClearPreselected?: () => void;
}

export function LoggerPage({
  preselectedTemplateId,
  onClearPreselected,
}: LoggerPageProps) {
  const activeSessionId = useWorkoutStore((s) => s.activeSessionId);
  const activeSession = useWorkoutStore((s) => s.activeSession);
  const ghostTargets = useWorkoutStore((s) => s.ghostTargets);
  const setActiveSession = useWorkoutStore((s) => s.setActiveSession);
  const setGhostTargets = useWorkoutStore((s) => s.setGhostTargets);
  const resetRestTimer = useWorkoutStore((s) => s.resetRestTimer);

  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [recentSessions, setRecentSessions] = useState<WorkoutSession[]>([]);

  // Start-session form state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [bodyweightInput, setBodyweightInput] = useState("74.5");
  const [sleepInput, setSleepInput] = useState("7.5");
  const [readiness, setReadiness] = useState<number>(4);
  const [starting, setStarting] = useState(false);

  // Active-session state
  const [addExerciseId, setAddExerciseId] = useState<string>("");
  const [finishNotes, setFinishNotes] = useState("");
  const [finishing, setFinishing] = useState(false);
  const [lastSummary, setLastSummary] = useState<SessionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tplSelectId = useId();
  const bwId = useId();
  const sleepId = useId();
  const addExId = useId();
  const notesId = useId();

  // Load templates, exercises, and recent personal sessions
  useEffect(() => {
    let cancelled = false;
    async function loadBasics() {
      try {
        const [tpls, exs, recent] = await Promise.all([
          tempoApi.listTemplates(),
          tempoApi.listExercises(),
          tempoApi.listSessions(false, 8),
        ]);
        if (cancelled) return;
        setTemplates(tpls);
        setExercises(exs);
        setRecentSessions(recent);

        // Prefill bodyweight from most recent personal session if available
        const latestBw = recent.find((s) => s.bodyweight_kg !== null)?.bodyweight_kg;
        if (latestBw) {
          setBodyweightInput(String(latestBw));
        }

        if (preselectedTemplateId) {
          setSelectedTemplateId(String(preselectedTemplateId));
          onClearPreselected?.();
        } else if (tpls.length > 0 && !selectedTemplateId) {
          setSelectedTemplateId(String(tpls[0].id));
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to connect to TEMPO API.");
        }
      }
    }
    loadBasics();
    return () => {
      cancelled = true;
    };
  }, [preselectedTemplateId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rehydrate an active session from localStorage if user refreshes mid-workout
  useEffect(() => {
    if (!activeSessionId || activeSession?.id === activeSessionId) return;
    let cancelled = false;
    async function restoreSession(id: number) {
      try {
        const sess = await tempoApi.getSession(id);
        if (cancelled) return;
        if (sess.ended_at) {
          setActiveSession(null);
          return;
        }
        setActiveSession(sess);
        const loggedExIds = Array.from(new Set(sess.sets.map((s) => s.exercise_id)));
        const ghosts = await tempoApi.getGhostTargets(
          sess.id,
          sess.template_id ? undefined : loggedExIds
        );
        if (!cancelled) setGhostTargets(ghosts);
      } catch {
        if (!cancelled) setActiveSession(null);
      }
    }
    restoreSession(activeSessionId);
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, activeSession?.id, setActiveSession, setGhostTargets]);

  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLastSummary(null);
    setStarting(true);

    const parsedBw = Number.parseFloat(bodyweightInput);
    const parsedSleep = Number.parseFloat(sleepInput);
    const tplId = selectedTemplateId ? Number.parseInt(selectedTemplateId, 10) : null;

    try {
      const session = await tempoApi.startSession({
        template_id: tplId,
        bodyweight_kg: Number.isFinite(parsedBw) && parsedBw > 0 ? parsedBw : null,
        sleep_hours: Number.isFinite(parsedSleep) && parsedSleep >= 0 ? parsedSleep : null,
        readiness_score: readiness,
      });
      setActiveSession(session);
      const ghosts = await tempoApi.getGhostTargets(session.id);
      setGhostTargets(ghosts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start workout session.");
    } finally {
      setStarting(false);
    }
  }

  async function handleResumeSession(session: WorkoutSession) {
    setError(null);
    setLastSummary(null);
    try {
      const full = await tempoApi.getSession(session.id);
      setActiveSession(full);
      const loggedIds = Array.from(new Set(full.sets.map((s) => s.exercise_id)));
      const ghosts = await tempoApi.getGhostTargets(
        full.id,
        full.template_id ? undefined : loggedIds
      );
      setGhostTargets(ghosts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resume session.");
    }
  }

  async function handleAddExerciseToActive() {
    if (!activeSession || !addExerciseId) return;
    const exId = Number.parseInt(addExerciseId, 10);
    if (ghostTargets.some((g) => g.exercise_id === exId)) {
      setAddExerciseId("");
      return;
    }
    setError(null);
    try {
      const [added] = await tempoApi.getGhostTargets(activeSession.id, [exId]);
      if (added) {
        setGhostTargets([...ghostTargets, added]);
      }
      setAddExerciseId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add exercise.");
    }
  }

  async function handleFinishSession() {
    if (!activeSession) return;
    setFinishing(true);
    setError(null);
    try {
      const summary = await tempoApi.finishSession(activeSession.id, finishNotes.trim());
      setLastSummary(summary);
      setFinishNotes("");
      resetRestTimer();
      setActiveSession(null);
      const refreshed = await tempoApi.listSessions(false, 8);
      setRecentSessions(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish workout.");
    } finally {
      setFinishing(false);
    }
  }

  // --- ACTIVE WORKOUT VIEW ---
  if (activeSession) {
    const activeTplName =
      templates.find((t) => t.id === activeSession.template_id)?.name ?? "Freestyle Session";
    const totalWorking = activeSession.sets.filter((s) => s.set_type !== "warmup").length;
    const availableToAdd = exercises.filter(
      (ex) => !ghostTargets.some((g) => g.exercise_id === ex.id)
    );

    return (
      <div className="space-y-5">
        {/* Session Status Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-emerald-500/30 bg-[#111114] p-4">
          <div>
            <p className="font-mono text-[10px] tracking-[0.2em] text-emerald-400 uppercase">
              ● LIVE SESSION #{activeSession.id}
            </p>
            <h2 className="mt-0.5 text-lg font-bold tracking-tight text-zinc-100">
              {activeTplName}
            </h2>
            <p className="mt-1 font-mono text-xs text-zinc-400">
              BW: {activeSession.bodyweight_kg ?? "—"} kg · Readiness:{" "}
              {activeSession.readiness_score ?? "—"}/5 · Working sets logged:{" "}
              <strong className="text-zinc-100">{totalWorking}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={notesId} className="visually-hidden">
              Session notes
            </label>
            <input
              id={notesId}
              type="text"
              placeholder="Optional session notes..."
              value={finishNotes}
              onChange={(e) => setFinishNotes(e.target.value)}
              className="min-h-[42px] w-56 rounded border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-500"
            />
            <button
              type="button"
              disabled={finishing}
              onClick={handleFinishSession}
              className="flex min-h-[42px] items-center gap-1.5 rounded bg-emerald-400 px-4 py-2 font-mono text-xs font-bold tracking-wider text-zinc-950 uppercase transition hover:bg-emerald-300 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {finishing ? "Saving..." : "Finish Workout"}
            </button>
          </div>
        </div>

        <RestTimerBar />

        {error && (
          <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
            {error}
          </div>
        )}

        {/* Active Exercise Cards */}
        {ghostTargets.length === 0 ? (
          <div className="rounded-md border border-dashed border-zinc-800 bg-[#111114] p-8 text-center">
            <Dumbbell className="mx-auto h-6 w-6 text-zinc-500" aria-hidden="true" />
            <p className="mt-2 text-sm text-zinc-300">
              Freestyle session ready — add your first calisthenics or weight exercise below.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {ghostTargets.map((target) => (
              <ExerciseSetCard
                key={target.exercise_id}
                sessionId={activeSession.id}
                bodyweightKg={activeSession.bodyweight_kg ?? null}
                target={target}
                loggedSets={activeSession.sets.filter((s) => s.exercise_id === target.exercise_id)}
              />
            ))}
          </div>
        )}

        {/* Add Extra Exercise Mid-Session */}
        <div className="flex flex-wrap items-end gap-3 rounded-md border border-zinc-800 bg-[#111114] p-4">
          <div className="flex-1 min-w-[220px]">
            <label
              htmlFor={addExId}
              className="block font-mono text-[10px] tracking-widest text-zinc-400 uppercase"
            >
              Add Exercise to This Session
            </label>
            <select
              id={addExId}
              value={addExerciseId}
              onChange={(e) => setAddExerciseId(e.target.value)}
              className="mt-1 min-h-[42px] w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value="">Select exercise...</option>
              {availableToAdd.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name} ({ex.equipment} · {ex.tracking_type})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={!addExerciseId}
            onClick={handleAddExerciseToActive}
            className="flex min-h-[42px] items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-4 py-2 font-mono text-xs tracking-wider text-zinc-100 uppercase hover:border-emerald-500 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Movement
          </button>
        </div>

        <PlateCalcPanel />
      </div>
    );
  }

  // --- START SESSION / IDLE VIEW ---
  return (
    <div className="space-y-6">
      {lastSummary && (
        <div
          role="status"
          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-4"
        >
          <p className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-emerald-300 uppercase">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Workout Saved — Session #{lastSummary.session.id}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-3 font-mono text-xs sm:grid-cols-4">
            <div>
              <span className="text-zinc-400">Duration</span>
              <p className="text-base font-bold text-zinc-100">{lastSummary.duration_minutes} min</p>
            </div>
            <div>
              <span className="text-zinc-400">Working Sets</span>
              <p className="text-base font-bold text-zinc-100">{lastSummary.working_sets}</p>
            </div>
            <div>
              <span className="text-zinc-400">Total Sets</span>
              <p className="text-base font-bold text-zinc-100">{lastSummary.total_sets}</p>
            </div>
            <div>
              <span className="text-zinc-400">Effective Load Volume</span>
              <p className="text-base font-bold text-emerald-300">
                {lastSummary.total_effective_tonnage_kg.toLocaleString()} kg
              </p>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Panel label="01 / LAUNCH SESSION" title="Start Workout" badge="PERSONAL LOG">
            <form onSubmit={handleStartSession} className="space-y-4">
              <div>
                <label
                  htmlFor={tplSelectId}
                  className="block font-mono text-[11px] tracking-wider text-zinc-400 uppercase"
                >
                  Routine Template
                </label>
                <select
                  id={tplSelectId}
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                >
                  <option value="">Freestyle (pick exercises as you go)</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.exercises.length} exercises)
                      {t.is_demo ? " · Starter" : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={bwId}
                    className="block font-mono text-[11px] tracking-wider text-zinc-400 uppercase"
                  >
                    Bodyweight Today (kg)
                  </label>
                  <input
                    id={bwId}
                    type="text"
                    inputMode="decimal"
                    value={bodyweightInput}
                    onChange={(e) => setBodyweightInput(e.target.value)}
                    className="mt-1.5 min-h-[44px] w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
                    aria-describedby="bw-help"
                  />
                  <p id="bw-help" className="mt-1 text-[11px] text-zinc-500">
                    Used for pull-up, dip, push-up, and hold effective load math.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor={sleepId}
                    className="block font-mono text-[11px] tracking-wider text-zinc-400 uppercase"
                  >
                    Sleep Last Night (hrs)
                  </label>
                  <input
                    id={sleepId}
                    type="text"
                    inputMode="decimal"
                    value={sleepInput}
                    onChange={(e) => setSleepInput(e.target.value)}
                    className="mt-1.5 min-h-[44px] w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <span className="block font-mono text-[11px] tracking-wider text-zinc-400 uppercase">
                  Readiness Score (1 = drained, 5 = dialed in)
                </span>
                <div className="mt-1.5 grid grid-cols-5 gap-2">
                  {[1, 2, 3, 4, 5].map((score) => (
                    <button
                      key={score}
                      type="button"
                      aria-pressed={readiness === score}
                      onClick={() => setReadiness(score)}
                      className={`min-h-[44px] rounded border font-mono text-sm font-semibold transition ${
                        readiness === score
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                          : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                      }`}
                    >
                      {score}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={starting}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded bg-zinc-100 px-4 py-3 font-mono text-xs font-bold tracking-[0.15em] text-zinc-950 uppercase transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {starting ? "Starting Session..." : "Start Live Workout"}
              </button>
            </form>
          </Panel>
        </div>

        <div className="lg:col-span-5 space-y-5">
          <Panel label="02 / PERSONAL HISTORY" title="Recent Personal Sessions">
            {recentSessions.length === 0 ? (
              <p className="text-sm text-zinc-400">
                No personal workouts logged yet. Start your calisthenics session on the left—every
                set saves to your personal log while keeping the 16-week portfolio demo separate.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {recentSessions.map((sess) => {
                  const tplName =
                    templates.find((t) => t.id === sess.template_id)?.name ?? "Freestyle Session";
                  const inProgress = !sess.ended_at;
                  const workSets = sess.sets.filter((s) => s.set_type !== "warmup").length;
                  return (
                    <li
                      key={sess.id}
                      className="flex items-center justify-between gap-3 rounded border border-zinc-800/90 bg-zinc-950 px-3 py-2.5"
                    >
                      <div>
                        <p className="text-sm font-medium text-zinc-100">{tplName}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {new Date(sess.started_at).toLocaleDateString()} · {workSets} working sets
                          {sess.bodyweight_kg ? ` · ${sess.bodyweight_kg}kg` : ""}
                        </p>
                      </div>
                      {inProgress ? (
                        <button
                          type="button"
                          onClick={() => handleResumeSession(sess)}
                          className="min-h-[34px] rounded border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-300 uppercase hover:bg-emerald-500/25"
                        >
                          Resume
                        </button>
                      ) : (
                        <span className="font-mono text-[10px] text-zinc-500 uppercase">Done</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <PlateCalcPanel />
        </div>
      </div>
    </div>
  );
}
