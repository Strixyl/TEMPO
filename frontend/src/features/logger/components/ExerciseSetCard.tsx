import { useId, useState } from "react";
import { ArrowUpRight, CheckCircle2, Copy, Flame, Trash2, Zap } from "lucide-react";
import { tempoApi } from "../../../services/api";
import { useWorkoutStore } from "../../../store/useWorkoutStore";
import type { GhostExerciseTarget, SetLog, SetType } from "../../../types/workout";
import { HoldStopwatch } from "./HoldStopwatch";

interface ExerciseSetCardProps {
  sessionId: number;
  bodyweightKg: number | null;
  target: GhostExerciseTarget;
  loggedSets: SetLog[];
}

const SET_TYPES: { key: SetType; label: string }[] = [
  { key: "warmup", label: "Warmup" },
  { key: "working", label: "Working" },
  { key: "failure", label: "Failure" },
  { key: "dropset", label: "Drop" },
];

const RIR_OPTIONS = [0, 1, 2, 3, 4, 5] as const;

const CALI_LOAD_PRESETS = [-15, -10, -5, 0, 2.5, 5, 10] as const;

function formatSignedLoad(weightKg: number, isBodyweightMove: boolean): string {
  if (!isBodyweightMove) return `${weightKg} kg`;
  if (weightKg === 0) return "BW";
  return weightKg > 0 ? `BW +${weightKg} kg` : `BW ${weightKg} kg`;
}

function actionBadgeStyle(action: GhostExerciseTarget["suggestion"]["action"]): {
  label: string;
  classes: string;
} {
  switch (action) {
    case "advance_progression":
      return {
        label: "ADVANCE SKILL",
        classes: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
      };
    case "increase_weight":
      return {
        label: "ADD LOAD",
        classes: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
      };
    case "increase_reps":
      return {
        label: "PUSH REPS / HOLD",
        classes: "border-sky-500/40 bg-sky-500/10 text-sky-300",
      };
    case "deload":
      return {
        label: "DELOAD",
        classes: "border-rose-500/40 bg-rose-500/10 text-rose-300",
      };
    default:
      return {
        label: "HOLD / BASELINE",
        classes: "border-zinc-700 bg-zinc-900 text-zinc-300",
      };
  }
}

export function ExerciseSetCard({
  sessionId,
  bodyweightKg,
  target,
  loggedSets,
}: ExerciseSetCardProps) {
  const appendLoggedSet = useWorkoutStore((s) => s.appendLoggedSet);
  const removeLoggedSet = useWorkoutStore((s) => s.removeLoggedSet);
  const startRestTimer = useWorkoutStore((s) => s.startRestTimer);

  const isBw = target.bw_load_factor > 0;
  const isDuration = target.tracking_type === "duration";

  const defaultWeight =
    target.suggestion.suggested_weight_kg ??
    target.previous_sets[0]?.weight_kg ??
    0;
  const defaultReps =
    target.suggestion.suggested_reps ??
    target.previous_sets[0]?.reps ??
    target.rep_min ??
    8;
  const defaultDur =
    target.suggestion.suggested_duration_sec ??
    target.previous_sets[0]?.duration_sec ??
    target.target_duration_sec ??
    20;

  const [setType, setSetType] = useState<SetType>("working");
  const [weightInput, setWeightInput] = useState(String(defaultWeight));
  const [repsInput, setRepsInput] = useState(String(defaultReps));
  const [durationInput, setDurationInput] = useState(String(defaultDur));
  const [rir, setRir] = useState<number | null>(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const weightId = useId();
  const metricId = useId();
  const formHeadingId = useId();

  const parsedWeight = Number.parseFloat(weightInput);
  const safeWeight = Number.isFinite(parsedWeight) ? parsedWeight : 0;
  const effectiveLoad =
    isBw && bodyweightKg !== null
      ? Math.max(0, Math.round((bodyweightKg * target.bw_load_factor + safeWeight) * 10) / 10)
      : Math.max(0, safeWeight);

  const nextSetNumber = loggedSets.length + 1;
  const workingCount = loggedSets.filter((s) => s.set_type !== "warmup").length;
  const badge = actionBadgeStyle(target.suggestion.action);

  const applyGhostValues = (
    weightKg: number,
    reps?: number | null,
    durSec?: number | null,
    prevRir?: number | null
  ) => {
    setWeightInput(String(weightKg));
    if (reps !== undefined && reps !== null) setRepsInput(String(reps));
    if (durSec !== undefined && durSec !== null) setDurationInput(String(durSec));
    if (prevRir !== undefined) setRir(prevRir);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const w = Number.parseFloat(weightInput);
    if (!Number.isFinite(w)) {
      setError("Enter a valid numeric load (use 0 for bodyweight, negative for band assistance).");
      return;
    }

    const payloadReps = isDuration ? null : Number.parseInt(repsInput, 10);
    const payloadDur = isDuration ? Number.parseInt(durationInput, 10) : null;

    if (!isDuration && (!payloadReps || payloadReps < 1)) {
      setError("Enter at least 1 rep.");
      return;
    }
    if (isDuration && (!payloadDur || payloadDur < 1)) {
      setError("Enter hold duration in seconds (>= 1).");
      return;
    }

    setSaving(true);
    try {
      const created = await tempoApi.logSet(sessionId, {
        exercise_id: target.exercise_id,
        set_number: nextSetNumber,
        set_type: setType,
        weight_kg: w,
        reps: payloadReps,
        duration_sec: payloadDur,
        rir: setType === "warmup" ? null : rir,
      });
      appendLoggedSet(created);
      if (setType !== "warmup") {
        startRestTimer(target.rest_sec);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to log set.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSet(setId: number) {
    setError(null);
    try {
      await tempoApi.deleteSet(sessionId, setId);
      removeLoggedSet(setId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete set.");
    }
  }

  return (
    <article className="rounded-md border border-zinc-800 bg-[#111114] p-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={formHeadingId} className="text-base font-semibold tracking-tight text-zinc-100">
              {target.exercise_name}
            </h3>
            <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] tracking-wider text-zinc-300 uppercase">
              {target.equipment}
            </span>
            {isBw && (
              <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                {Math.round(target.bw_load_factor * 100)}% BW
              </span>
            )}
            <span className="rounded border border-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 uppercase">
              {isDuration
                ? `Hold ${target.target_duration_sec ?? 30}s`
                : `${target.rep_min ?? 8}–${target.rep_max ?? 12} reps`}
            </span>
          </div>
          {target.next_progression && (
            <p className="mt-1 flex items-center gap-1 font-mono text-[11px] text-zinc-400">
              <ArrowUpRight className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              Next progression: <span className="text-zinc-200">{target.next_progression}</span>
            </p>
          )}
        </div>

        <div className="text-right font-mono text-xs">
          <span className={workingCount >= target.target_sets ? "text-emerald-400" : "text-zinc-300"}>
            {workingCount} / {target.target_sets} sets
          </span>
          <p className="text-[10px] text-zinc-500">Rest {target.rest_sec}s</p>
        </div>
      </div>

      {/* DS Overload Target Banner */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-950/90 px-3 py-2.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badge.classes}`}>
              {badge.label}
            </span>
            <span className="font-mono text-xs text-zinc-200">
              Target:{" "}
              <strong>
                {formatSignedLoad(target.suggestion.suggested_weight_kg, isBw)}
                {isDuration
                  ? ` × ${target.suggestion.suggested_duration_sec ?? target.target_duration_sec ?? 30}s`
                  : ` × ${target.suggestion.suggested_reps ?? target.rep_min ?? 8} reps`}
              </strong>
            </span>
          </div>
          <p className="text-xs text-zinc-400">{target.suggestion.rationale}</p>
        </div>

        <button
          type="button"
          onClick={() =>
            applyGhostValues(
              target.suggestion.suggested_weight_kg,
              target.suggestion.suggested_reps,
              target.suggestion.suggested_duration_sec,
              2
            )
          }
          className="flex min-h-[34px] items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-200 hover:border-emerald-500/60 hover:text-emerald-300"
        >
          <Zap className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          Use Target
        </button>
      </div>

      {/* Previous Session Ghost Sets */}
      {target.previous_sets.length > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800/70 bg-zinc-950/50 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400">
            <span className="text-zinc-500 uppercase">Last:</span>
            {target.previous_sets.map((ps) => (
              <span
                key={ps.set_number}
                className="rounded border border-zinc-800 bg-zinc-900/70 px-1.5 py-0.5 text-zinc-300"
              >
                {formatSignedLoad(ps.weight_kg, isBw)} ×{" "}
                {isDuration ? `${ps.duration_sec}s` : ps.reps}
                {ps.rir !== null && ps.rir !== undefined ? ` @RIR${ps.rir}` : ""}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              const idx = Math.min(workingCount, target.previous_sets.length - 1);
              const ref = target.previous_sets[idx];
              applyGhostValues(ref.weight_kg, ref.reps, ref.duration_sec, ref.rir ?? 2);
            }}
            className="flex min-h-[30px] items-center gap-1 rounded border border-zinc-800 px-2 py-1 font-mono text-[11px] text-zinc-300 hover:border-zinc-600 hover:text-zinc-100"
          >
            <Copy className="h-3 w-3" aria-hidden="true" />
            Copy Last
          </button>
        </div>
      )}

      {/* Logged Sets Table */}
      {loggedSets.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left font-mono text-xs">
            <caption className="visually-hidden">
              Logged sets for {target.exercise_name}
            </caption>
            <thead>
              <tr className="border-b border-zinc-800 text-[10px] tracking-wider text-zinc-500 uppercase">
                <th scope="col" className="py-1.5 pr-3">Set</th>
                <th scope="col" className="py-1.5 pr-3">Tag</th>
                <th scope="col" className="py-1.5 pr-3">Load</th>
                <th scope="col" className="py-1.5 pr-3">{isDuration ? "Hold" : "Reps"}</th>
                <th scope="col" className="py-1.5 pr-3">RIR</th>
                <th scope="col" className="py-1.5 text-right">Undo</th>
              </tr>
            </thead>
            <tbody>
              {loggedSets.map((s) => {
                const eff =
                  isBw && bodyweightKg !== null
                    ? Math.round((bodyweightKg * target.bw_load_factor + s.weight_kg) * 10) / 10
                    : s.weight_kg;
                return (
                  <tr key={s.id} className="border-b border-zinc-900/90 text-zinc-200">
                    <td className="py-2 pr-3 text-zinc-400">#{s.set_number}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          s.set_type === "warmup"
                            ? "bg-zinc-800 text-zinc-400"
                            : s.set_type === "failure"
                            ? "bg-rose-500/20 text-rose-300"
                            : s.set_type === "dropset"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {s.set_type}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      {formatSignedLoad(s.weight_kg, isBw)}
                      {isBw && bodyweightKg !== null && (
                        <span className="ml-1.5 text-[10px] text-zinc-500">
                          (eff {eff}kg)
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-zinc-100">
                      {isDuration ? `${s.duration_sec}s` : `${s.reps} reps`}
                    </td>
                    <td className="py-2 pr-3 text-zinc-400">
                      {s.rir !== null && s.rir !== undefined ? s.rir : "—"}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteSet(s.id)}
                        aria-label={`Delete set ${s.set_number} of ${target.exercise_name}`}
                        className="inline-flex min-h-[28px] min-w-[28px] items-center justify-center rounded text-zinc-500 hover:bg-zinc-900 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Set Entry Form */}
      <form
        onSubmit={handleSubmit}
        aria-labelledby={formHeadingId}
        className="mt-4 space-y-3 border-t border-zinc-800/80 pt-4"
      >
        {/* Set Tag Picker */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Set type">
            {SET_TYPES.map((st) => (
              <button
                key={st.key}
                type="button"
                aria-pressed={setType === st.key}
                onClick={() => setSetType(st.key)}
                className={`min-h-[34px] rounded border px-2.5 py-1 font-mono text-[11px] uppercase transition ${
                  setType === st.key
                    ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {isBw && (
            <span className="font-mono text-[11px] text-zinc-400">
              Effective load:{" "}
              <strong className="text-zinc-100">{effectiveLoad} kg</strong>
            </span>
          )}
        </div>

        {/* Quick Calisthenics Load Chips (band-assisted, BW, weighted belt) */}
        {isBw && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] tracking-wider text-zinc-500 uppercase">
              Quick load:
            </span>
            {CALI_LOAD_PRESETS.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setWeightInput(String(val))}
                className={`min-h-[30px] rounded border px-2 py-0.5 font-mono text-[11px] transition ${
                  safeWeight === val
                    ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600"
                }`}
              >
                {val === 0 ? "BW (0)" : val > 0 ? `+${val}kg` : `${val}kg`}
              </button>
            ))}
          </div>
        )}

        {/* Isometric Hold Stopwatch (for duration-based calisthenics) */}
        {isDuration && (
          <HoldStopwatch onApplySeconds={(secs) => setDurationInput(String(secs))} />
        )}

        {/* Numeric Inputs + RIR + Submit */}
        <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-3">
            <label
              htmlFor={weightId}
              className="block font-mono text-[10px] tracking-wider text-zinc-400 uppercase"
            >
              {isBw ? "Added / Assist (kg)" : "Weight (kg)"}
            </label>
            <input
              id={weightId}
              name="weight_kg"
              type="text"
              inputMode="decimal"
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
              required
            />
          </div>

          <div className="sm:col-span-3">
            <label
              htmlFor={metricId}
              className="block font-mono text-[10px] tracking-wider text-zinc-400 uppercase"
            >
              {isDuration ? "Hold (sec)" : "Reps"}
            </label>
            <input
              id={metricId}
              name={isDuration ? "duration_sec" : "reps"}
              type="text"
              inputMode="numeric"
              value={isDuration ? durationInput : repsInput}
              onChange={(e) =>
                isDuration ? setDurationInput(e.target.value) : setRepsInput(e.target.value)
              }
              className="mt-1 w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
              required
            />
          </div>

          <div className="sm:col-span-4">
            <span className="block font-mono text-[10px] tracking-wider text-zinc-400 uppercase">
              RIR {setType === "warmup" ? "(n/a warmup)" : "(Reps in Reserve)"}
            </span>
            <div className="mt-1 grid grid-cols-6 gap-1">
              {RIR_OPTIONS.map((val) => {
                const selected = rir === val && setType !== "warmup";
                return (
                  <button
                    key={val}
                    type="button"
                    disabled={setType === "warmup"}
                    aria-pressed={selected}
                    onClick={() => setRir(val)}
                    className={`min-h-[40px] rounded border font-mono text-xs transition ${
                      setType === "warmup"
                        ? "border-zinc-900 bg-zinc-950 text-zinc-700 cursor-not-allowed"
                        : selected
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200 font-bold"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                    }`}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded bg-zinc-100 px-3 py-2 font-mono text-xs font-bold tracking-wider text-zinc-950 uppercase transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? (
                "..."
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  Log #{nextSetNumber}
                </>
              )}
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="font-mono text-xs text-rose-400">
            <Flame className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
            {error}
          </p>
        )}
      </form>
    </article>
  );
}
