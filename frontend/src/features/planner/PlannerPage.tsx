import { useEffect, useId, useState } from "react";
import { ArrowDown, ArrowUp, Play, Plus, Search, Trash2 } from "lucide-react";
import { Panel } from "../../components/Panel";
import { tempoApi } from "../../services/api";
import type {
  Equipment,
  Exercise,
  MuscleGroup,
  TrackingType,
  WorkoutTemplate,
} from "../../types/workout";

interface PlannerPageProps {
  onStartTemplate: (templateId: number) => void;
}

const EQUIPMENTS: Equipment[] = [
  "bodyweight",
  "rings",
  "barbell",
  "dumbbell",
  "cable",
  "machine",
];

const MUSCLES: MuscleGroup[] = [
  "chest",
  "back",
  "quads",
  "hamstrings",
  "glutes",
  "shoulders",
  "biceps",
  "triceps",
  "calves",
  "core",
];

interface DraftTemplateItem {
  exercise_id: number;
  target_sets: number;
  rep_min: number | null;
  rep_max: number | null;
  target_duration_sec: number | null;
  rest_sec: number;
}

export function PlannerPage({ onStartTemplate }: PlannerPageProps) {
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [templates, setTemplates] = useState<WorkoutTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filter catalog
  const [searchQuery, setSearchQuery] = useState("");
  const [equipFilter, setEquipFilter] = useState<string>("all");

  // New Exercise Form
  const [showNewExercise, setShowNewExercise] = useState(false);
  const [exName, setExName] = useState("");
  const [exEquip, setExEquip] = useState<Equipment>("bodyweight");
  const [exTracking, setExTracking] = useState<TrackingType>("reps");
  const [exPrimary, setExPrimary] = useState<MuscleGroup>("back");
  const [exSecondary, setExSecondary] = useState<MuscleGroup[]>(["biceps", "core"]);
  const [exBwFactor, setExBwFactor] = useState("1.0");
  const [exNextProg, setExNextProg] = useState("");
  const [exRest, setExRest] = useState("120");
  const [savingEx, setSavingEx] = useState(false);

  // New Template Builder
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplNotes, setTplNotes] = useState("");
  const [tplPickExId, setTplPickExId] = useState("");
  const [tplItems, setTplItems] = useState<DraftTemplateItem[]>([]);
  const [savingTpl, setSavingTpl] = useState(false);

  const searchId = useId();
  const exNameId = useId();
  const exEquipId = useId();
  const exPrimaryId = useId();
  const exBwId = useId();
  const exProgId = useId();
  const exRestId = useId();
  const tplNameId = useId();
  const tplNotesId = useId();
  const tplPickId = useId();

  async function refreshAll() {
    const [exs, tpls] = await Promise.all([
      tempoApi.listExercises(),
      tempoApi.listTemplates(),
    ]);
    setExercises(exs);
    setTemplates(tpls);
  }

  useEffect(() => {
    refreshAll().catch((err) =>
      setError(err instanceof Error ? err.message : "Failed to load catalog.")
    );
  }, []);

  const exById = new Map(exercises.map((e) => [e.id, e]));

  const filteredExercises = exercises.filter((ex) => {
    const matchesSearch =
      !searchQuery.trim() ||
      ex.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      ex.primary_muscle.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesEquip =
      equipFilter === "all" ||
      (equipFilter === "duration"
        ? ex.tracking_type === "duration"
        : ex.equipment === equipFilter);
    return matchesSearch && matchesEquip;
  });

  function toggleSecondaryMuscle(muscle: MuscleGroup) {
    setExSecondary((prev) =>
      prev.includes(muscle) ? prev.filter((m) => m !== muscle) : [...prev, muscle]
    );
  }

  async function handleCreateExercise(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const factor = Number.parseFloat(exBwFactor);
    const rest = Number.parseInt(exRest, 10);
    if (!Number.isFinite(factor) || factor < 0 || factor > 1) {
      setError("BW load factor must be between 0.0 and 1.0 (e.g., 1.0 pull-up, 0.65 push-up).");
      return;
    }

    setSavingEx(true);
    try {
      const created = await tempoApi.createExercise({
        name: exName.trim(),
        equipment: exEquip,
        tracking_type: exTracking,
        primary_muscle: exPrimary,
        secondary_muscles: exSecondary.filter((m) => m !== exPrimary),
        bw_load_factor: factor,
        next_progression: exNextProg.trim() || null,
        default_rest_sec: Number.isFinite(rest) && rest >= 15 ? rest : 120,
      });
      setExercises((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setExName("");
      setExNextProg("");
      setShowNewExercise(false);
      setNotice(`Added exercise "${created.name}" to your library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create exercise.");
    } finally {
      setSavingEx(false);
    }
  }

  function handleAddExerciseToDraft() {
    if (!tplPickExId) return;
    const ex = exById.get(Number(tplPickExId));
    if (!ex) return;
    setTplItems((prev) => [
      ...prev,
      {
        exercise_id: ex.id,
        target_sets: 3,
        rep_min: ex.tracking_type === "duration" ? null : 6,
        rep_max: ex.tracking_type === "duration" ? null : 10,
        target_duration_sec: ex.tracking_type === "duration" ? 30 : null,
        rest_sec: ex.default_rest_sec,
      },
    ]);
    setTplPickExId("");
  }

  function moveDraftItem(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= tplItems.length) return;
    setTplItems((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (tplItems.length === 0) {
      setError("Add at least one exercise to your routine template.");
      return;
    }

    setSavingTpl(true);
    try {
      const created = await tempoApi.createTemplate({
        name: tplName.trim(),
        notes: tplNotes.trim() || null,
        is_demo: false,
        exercises: tplItems.map((item, idx) => ({
          ...item,
          order_index: idx,
        })),
      });
      setTemplates((prev) => [...prev, created]);
      setTplName("");
      setTplNotes("");
      setTplItems([]);
      setShowNewTemplate(false);
      setNotice(`Created routine "${created.name}". Ready to launch in Logger.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create template.");
    } finally {
      setSavingTpl(false);
    }
  }

  async function handleDeleteTemplate(id: number, name: string) {
    setError(null);
    try {
      await tempoApi.deleteTemplate(id);
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      setNotice(`Deleted template "${name}" (past workout history preserved).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete template.");
    }
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div role="status" className="rounded border border-emerald-500/40 bg-emerald-500/10 p-3 font-mono text-xs text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* 01 / WORKOUT TEMPLATES */}
      <Panel label="01 / SPLITS & ROUTINES" title="Workout Templates" badge={`${templates.length} SAVED`}>
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            aria-expanded={showNewTemplate}
            onClick={() => setShowNewTemplate((v) => !v)}
            className="flex min-h-[38px] items-center gap-1.5 rounded bg-zinc-100 px-3 py-1.5 font-mono text-xs font-bold tracking-wider text-zinc-950 uppercase hover:bg-emerald-400"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {showNewTemplate ? "Cancel Builder" : "New Routine Template"}
          </button>
        </div>

        {showNewTemplate && (
          <form
            onSubmit={handleCreateTemplate}
            className="mb-5 space-y-4 rounded border border-zinc-700 bg-zinc-950 p-4"
          >
            <h3 className="font-mono text-xs font-semibold tracking-wider text-emerald-400 uppercase">
              Build Custom Routine (e.g. Calisthenics Skill + Strength)
            </h3>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={tplNameId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Template Name *
                </label>
                <input
                  id={tplNameId}
                  type="text"
                  required
                  minLength={2}
                  placeholder="e.g. Calisthenics Push + Core"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                />
              </div>
              <div>
                <label htmlFor={tplNotesId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Notes
                </label>
                <input
                  id={tplNotesId}
                  type="text"
                  placeholder="Focus cues or equipment needed..."
                  value={tplNotes}
                  onChange={(e) => setTplNotes(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[220px]">
                <label htmlFor={tplPickId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Add Exercise to Routine
                </label>
                <select
                  id={tplPickId}
                  value={tplPickExId}
                  onChange={(e) => setTplPickExId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                >
                  <option value="">Choose exercise...</option>
                  {exercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.equipment} · {ex.tracking_type})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={!tplPickExId}
                onClick={handleAddExerciseToDraft}
                className="min-h-[40px] rounded border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-100 uppercase hover:border-emerald-500 disabled:opacity-40"
              >
                + Add
              </button>
            </div>

            {tplItems.length > 0 && (
              <div className="space-y-2">
                {tplItems.map((item, idx) => {
                  const ex = exById.get(item.exercise_id);
                  const isDur = ex?.tracking_type === "duration";
                  return (
                    <div
                      key={`${item.exercise_id}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800 bg-[#111114] px-3 py-2 font-mono text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-500">{idx + 1}.</span>
                        <span className="font-semibold text-zinc-100">{ex?.name}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1 text-zinc-400">
                          Sets
                          <input
                            type="number"
                            min={1}
                            max={15}
                            value={item.target_sets}
                            onChange={(e) =>
                              setTplItems((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, target_sets: Number(e.target.value) || 3 } : it
                                )
                              )
                            }
                            className="w-14 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
                          />
                        </label>

                        {isDur ? (
                          <label className="flex items-center gap-1 text-zinc-400">
                            Hold(s)
                            <input
                              type="number"
                              min={5}
                              max={300}
                              value={item.target_duration_sec ?? 30}
                              onChange={(e) =>
                                setTplItems((prev) =>
                                  prev.map((it, i) =>
                                    i === idx
                                      ? { ...it, target_duration_sec: Number(e.target.value) || 30 }
                                      : it
                                  )
                                )
                              }
                              className="w-16 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
                            />
                          </label>
                        ) : (
                          <>
                            <label className="flex items-center gap-1 text-zinc-400">
                              Min
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={item.rep_min ?? 6}
                                onChange={(e) =>
                                  setTplItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, rep_min: Number(e.target.value) || 6 } : it
                                    )
                                  )
                                }
                                className="w-14 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
                              />
                            </label>
                            <label className="flex items-center gap-1 text-zinc-400">
                              Max
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={item.rep_max ?? 10}
                                onChange={(e) =>
                                  setTplItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx ? { ...it, rep_max: Number(e.target.value) || 10 } : it
                                    )
                                  )
                                }
                                className="w-14 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
                              />
                            </label>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => moveDraftItem(idx, -1)}
                          aria-label={`Move ${ex?.name} up`}
                          className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveDraftItem(idx, 1)}
                          aria-label={`Move ${ex?.name} down`}
                          className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-zinc-100"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setTplItems((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label={`Remove ${ex?.name}`}
                          className="rounded border border-zinc-800 p-1 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="submit"
              disabled={savingTpl}
              className="min-h-[42px] rounded bg-emerald-400 px-4 py-2 font-mono text-xs font-bold tracking-wider text-zinc-950 uppercase hover:bg-emerald-300 disabled:opacity-50"
            >
              {savingTpl ? "Saving..." : "Save Routine Template"}
            </button>
          </form>
        )}

        <div className="grid gap-4 md:grid-cols-3">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="flex flex-col justify-between rounded border border-zinc-800 bg-zinc-950 p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-zinc-100">{tpl.name}</h3>
                  <span className="rounded border border-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 uppercase">
                    {tpl.is_demo ? "Starter" : "Custom"}
                  </span>
                </div>
                {tpl.notes && <p className="mt-1 text-xs text-zinc-400">{tpl.notes}</p>}

                <ol className="mt-3 space-y-1.5 font-mono text-xs text-zinc-300">
                  {tpl.exercises.map((item) => {
                    const ex = exById.get(item.exercise_id);
                    return (
                      <li key={item.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{ex?.name ?? `Exercise #${item.exercise_id}`}</span>
                        <span className="shrink-0 text-zinc-500">
                          {item.target_sets}×
                          {item.target_duration_sec
                            ? `${item.target_duration_sec}s`
                            : `${item.rep_min}–${item.rep_max}`}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              <div className="mt-4 flex items-center gap-2 border-t border-zinc-900 pt-3">
                <button
                  type="button"
                  onClick={() => onStartTemplate(tpl.id)}
                  className="flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded bg-zinc-100 px-3 py-1.5 font-mono text-[11px] font-bold text-zinc-950 uppercase hover:bg-emerald-400"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  Launch
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteTemplate(tpl.id, tpl.name)}
                  aria-label={`Delete template ${tpl.name}`}
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded border border-zinc-800 text-zinc-500 hover:border-rose-500/40 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {/* 02 / EXERCISE CATALOG */}
      <Panel label="02 / HYBRID LIBRARY" title="Exercise Catalog" badge={`${exercises.length} MOVEMENTS`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <search className="flex flex-1 flex-wrap items-center gap-2">
            <label htmlFor={searchId} className="visually-hidden">
              Search exercises
            </label>
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
              <input
                id={searchId}
                type="search"
                placeholder="Filter by name or muscle..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="min-h-[38px] w-full rounded border border-zinc-800 bg-zinc-950 pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500"
              />
            </div>

            <div className="flex flex-wrap gap-1" role="group" aria-label="Filter equipment">
              {["all", "bodyweight", "rings", "barbell", "dumbbell", "duration"].map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={equipFilter === key}
                  onClick={() => setEquipFilter(key)}
                  className={`min-h-[34px] rounded border px-2.5 py-1 font-mono text-[10px] uppercase ${
                    equipFilter === key
                      ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {key === "duration" ? "Isometric Holds" : key}
                </button>
              ))}
            </div>
          </search>

          <button
            type="button"
            aria-expanded={showNewExercise}
            onClick={() => setShowNewExercise((v) => !v)}
            className="flex min-h-[38px] items-center gap-1.5 rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-100 uppercase hover:border-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {showNewExercise ? "Cancel" : "Add Custom Exercise"}
          </button>
        </div>

        {showNewExercise && (
          <form
            onSubmit={handleCreateExercise}
            className="mb-5 space-y-4 rounded border border-zinc-700 bg-zinc-950 p-4"
          >
            <h3 className="font-mono text-xs font-semibold tracking-wider text-emerald-400 uppercase">
              New Exercise (Calisthenics Skill, Hold, or Weight Movement)
            </h3>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor={exNameId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Exercise Name *
                </label>
                <input
                  id={exNameId}
                  type="text"
                  required
                  minLength={2}
                  placeholder="e.g. Tuck Front Lever"
                  value={exName}
                  onChange={(e) => setExName(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                />
              </div>

              <div>
                <label htmlFor={exEquipId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Equipment
                </label>
                <select
                  id={exEquipId}
                  value={exEquip}
                  onChange={(e) => {
                    const next = e.target.value as Equipment;
                    setExEquip(next);
                    setExBwFactor(next === "bodyweight" || next === "rings" ? "1.0" : "0.0");
                  }}
                  className="mt-1 min-h-[40px] w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                >
                  {EQUIPMENTS.map((eq) => (
                    <option key={eq} value={eq}>
                      {eq}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Tracking Mode
                </span>
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  {(["reps", "duration"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={exTracking === mode}
                      onClick={() => setExTracking(mode)}
                      className={`min-h-[40px] rounded border font-mono text-xs uppercase ${
                        exTracking === mode
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200 font-semibold"
                          : "border-zinc-800 bg-[#111114] text-zinc-400"
                      }`}
                    >
                      {mode === "reps" ? "Reps" : "Hold (sec)"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label htmlFor={exPrimaryId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Primary Muscle (1.0x)
                </label>
                <select
                  id={exPrimaryId}
                  value={exPrimary}
                  onChange={(e) => setExPrimary(e.target.value as MuscleGroup)}
                  className="mt-1 min-h-[40px] w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                >
                  {MUSCLES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={exBwId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  BW Load Factor (0–1)
                </label>
                <input
                  id={exBwId}
                  type="text"
                  inputMode="decimal"
                  value={exBwFactor}
                  onChange={(e) => setExBwFactor(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 font-mono text-sm text-zinc-100"
                />
              </div>

              <div>
                <label htmlFor={exRestId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Default Rest (sec)
                </label>
                <input
                  id={exRestId}
                  type="text"
                  inputMode="numeric"
                  value={exRest}
                  onChange={(e) => setExRest(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 font-mono text-sm text-zinc-100"
                />
              </div>

              <div>
                <label htmlFor={exProgId} className="block font-mono text-[10px] text-zinc-400 uppercase">
                  Next Skill Cue (optional)
                </label>
                <input
                  id={exProgId}
                  type="text"
                  placeholder="e.g. Adv. Tuck Front Lever"
                  value={exNextProg}
                  onChange={(e) => setExNextProg(e.target.value)}
                  className="mt-1 w-full rounded border border-zinc-700 bg-[#111114] px-3 py-2 text-sm text-zinc-100"
                />
              </div>
            </div>

            <fieldset>
              <legend className="font-mono text-[10px] text-zinc-400 uppercase">
                Secondary Muscles (0.5x fractional credit)
              </legend>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {MUSCLES.filter((m) => m !== exPrimary).map((m) => {
                  const active = exSecondary.includes(m);
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleSecondaryMuscle(m)}
                      className={`min-h-[32px] rounded border px-2.5 py-1 font-mono text-[11px] capitalize ${
                        active
                          ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                          : "border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <button
              type="submit"
              disabled={savingEx}
              className="min-h-[42px] rounded bg-emerald-400 px-4 py-2 font-mono text-xs font-bold tracking-wider text-zinc-950 uppercase hover:bg-emerald-300 disabled:opacity-50"
            >
              {savingEx ? "Adding..." : "Save Exercise"}
            </button>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left font-mono text-xs">
            <caption className="visually-hidden">Hybrid exercise catalog</caption>
            <thead>
              <tr className="border-b border-zinc-800 text-[10px] tracking-wider text-zinc-500 uppercase">
                <th scope="col" className="py-2 pr-3">Movement</th>
                <th scope="col" className="py-2 pr-3">Equip / Mode</th>
                <th scope="col" className="py-2 pr-3">Muscles (1.0x / 0.5x)</th>
                <th scope="col" className="py-2 pr-3">BW Factor</th>
                <th scope="col" className="py-2">Next Progression</th>
              </tr>
            </thead>
            <tbody>
              {filteredExercises.map((ex) => (
                <tr key={ex.id} className="border-b border-zinc-900/90 text-zinc-300">
                  <td className="py-2.5 pr-3 font-sans text-sm font-medium text-zinc-100">
                    {ex.name}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="uppercase text-zinc-300">{ex.equipment}</span>
                    <span className="ml-1.5 text-zinc-500">· {ex.tracking_type}</span>
                  </td>
                  <td className="py-2.5 pr-3 capitalize">
                    <span className="text-emerald-300">{ex.primary_muscle}</span>
                    {ex.secondary_muscles.length > 0 && (
                      <span className="text-zinc-500">
                        {" "}
                        + {ex.secondary_muscles.join(", ")}
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    {ex.bw_load_factor > 0 ? `${Math.round(ex.bw_load_factor * 100)}%` : "0%"}
                  </td>
                  <td className="py-2.5 text-zinc-400">{ex.next_progression ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
