import { useEffect, useId, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Panel } from "../../components/Panel";
import { tempoApi } from "../../services/api";
import { useWorkoutStore } from "../../store/useWorkoutStore";
import type {
  E1RMPoint,
  Exercise,
  FatiguePoint,
  MuscleVolumeSummary,
  OverloadSuggestion,
  PlateauStatus,
} from "../../types/workout";

function zoneMeta(zone: MuscleVolumeSummary["zone"]): {
  label: string;
  barClass: string;
  badgeClass: string;
} {
  if (zone === "under_mev") {
    return {
      label: "UNDER MEV",
      barClass: "bg-amber-400/80",
      badgeClass: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    };
  }
  if (zone === "high_mrv") {
    return {
      label: "HIGH MRV",
      barClass: "bg-rose-400/80",
      badgeClass: "border-rose-500/40 bg-rose-500/10 text-rose-300",
    };
  }
  return {
    label: "OPTIMAL MAV",
    barClass: "bg-emerald-400/85",
    badgeClass: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  };
}

function bandMeta(band: FatiguePoint["band"]): {
  label: string;
  classes: string;
} {
  switch (band) {
    case "deload":
      return {
        label: "DELOAD (< 0.8)",
        classes: "border-sky-500/40 bg-sky-500/10 text-sky-300",
      };
    case "sweet_spot":
      return {
        label: "SWEET SPOT (0.8–1.3)",
        classes: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
      };
    case "elevated":
      return {
        label: "ELEVATED (1.3–1.5)",
        classes: "border-amber-500/40 bg-amber-500/10 text-amber-300",
      };
    case "spike_risk":
      return {
        label: "SPIKE RISK (> 1.5)",
        classes: "border-rose-500/40 bg-rose-500/10 text-rose-300",
      };
    default:
      return {
        label: "WARMING UP (< 14D)",
        classes: "border-zinc-700 bg-zinc-900 text-zinc-400",
      };
  }
}

export function AnalyticsPage() {
  const dataMode = useWorkoutStore((s) => s.dataMode);
  const setDataMode = useWorkoutStore((s) => s.setDataMode);
  const isDemo = dataMode === "demo";

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [selectedExId, setSelectedExId] = useState<number | null>(null);
  const [formula, setFormula] = useState<"epley" | "brzycki">("epley");
  const [volumeWeeks, setVolumeWeeks] = useState(4);
  const [plateauWindow, setPlateauWindow] = useState(5);
  const [fatigueDays, setFatigueDays] = useState(90);

  const [e1rmSeries, setE1rmSeries] = useState<E1RMPoint[]>([]);
  const [overload, setOverload] = useState<OverloadSuggestion | null>(null);
  const [volumeData, setVolumeData] = useState<MuscleVolumeSummary[]>([]);
  const [plateaus, setPlateaus] = useState<PlateauStatus[]>([]);
  const [fatigueData, setFatigueData] = useState<FatiguePoint[]>([]);
  const [error, setError] = useState<string | null>(null);

  const exSelectId = useId();

  // Load exercise catalog once
  useEffect(() => {
    tempoApi
      .listExercises()
      .then((exs) => {
        setExercises(exs);
        const repEx = exs.filter((e) => e.tracking_type === "reps");
        const pullUp = repEx.find((e) => e.name === "Pull-Up");
        setSelectedExId((prev) => prev ?? pullUp?.id ?? repEx[0]?.id ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load exercises."));
  }, []);

  // Load e1RM + Overload when exercise, formula, or dataMode changes
  useEffect(() => {
    if (!selectedExId) return;
    let cancelled = false;
    Promise.all([
      tempoApi.getE1RM(selectedExId, isDemo, formula),
      tempoApi.getOverloadSuggestion(selectedExId, isDemo),
    ])
      .then(([series, ov]) => {
        if (cancelled) return;
        setE1rmSeries(series);
        setOverload(ov);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load strength curve.");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedExId, isDemo, formula]);

  // Load Volume, Plateaus, Fatigue when windows or dataMode change
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      tempoApi.getWeeklyVolume(volumeWeeks, isDemo),
      tempoApi.getPlateaus(plateauWindow, isDemo),
      tempoApi.getFatigue(fatigueDays, isDemo),
    ])
      .then(([vol, pl, fat]) => {
        if (cancelled) return;
        setVolumeData(vol);
        setPlateaus(pl);
        setFatigueData(fat);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load analytics.");
      });
    return () => {
      cancelled = true;
    };
  }, [volumeWeeks, plateauWindow, fatigueDays, isDemo]);

  const repExercises = exercises.filter((e) => e.tracking_type === "reps");
  const selectedEx = exercises.find((e) => e.id === selectedExId);
  const flaggedPlateaus = plateaus.filter((p) => p.is_plateau);
  const latestFatigue = fatigueData[fatigueData.length - 1] ?? null;
  const hasPersonalData = isDemo || fatigueData.length > 0 || plateaus.length > 0;

  const formattedE1rm = e1rmSeries.map((pt) => ({
    ...pt,
    shortDate: new Date(pt.date).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    }),
  }));

  const formattedFatigue = fatigueData.map((pt) => ({
    ...pt,
    shortDate: pt.date.slice(5),
  }));

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded border border-rose-500/40 bg-rose-500/10 p-3 font-mono text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Empty Personal Data Prompt with 1-click Demo Preview */}
      {!hasPersonalData && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-zinc-800 bg-[#111114] p-5">
          <div>
            <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500 uppercase">
              // PERSONAL TELEMETRY EMPTY
            </p>
            <h2 className="mt-1 text-base font-semibold text-zinc-100">
              Log your first workout in Logger to populate personal charts
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Or switch to the 16-week hybrid Demo Dataset right now to inspect e1RM curves,
              fractional muscle volume, OLS plateau detection, and ACWR fatigue modeling.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDataMode("demo")}
            className="flex min-h-[42px] items-center gap-2 rounded bg-emerald-400 px-4 py-2 font-mono text-xs font-bold tracking-wider text-zinc-950 uppercase hover:bg-emerald-300"
          >
            <Database className="h-4 w-4" aria-hidden="true" />
            Preview 16-Week Demo
          </button>
        </div>
      )}

      {/* KPI Telemetry Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-zinc-800 bg-[#111114] p-4">
          <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500 uppercase">
            Dataset Scope
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-zinc-100">
            {isDemo ? "16-Week Demo" : "Personal Log"}
          </p>
          <p className="mt-0.5 text-xs text-zinc-400">
            {isDemo ? "Hybrid Weights + Calisthenics" : "Live SQLite workout logs"}
          </p>
        </div>

        <div className="rounded-md border border-zinc-800 bg-[#111114] p-4">
          <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500 uppercase">
            {selectedEx?.name ?? "Selected Lift"} PR
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-emerald-400">
            {e1rmSeries.length > 0
              ? `${e1rmSeries[e1rmSeries.length - 1].rolling_pr.toFixed(1)} kg`
              : "—"}
          </p>
          <p className="mt-0.5 text-xs text-zinc-400">
            Effective e1RM ({formula}) · {e1rmSeries.length} sessions
          </p>
        </div>

        <div className="rounded-md border border-zinc-800 bg-[#111114] p-4">
          <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500 uppercase">
            Active Plateau Alerts
          </p>
          <p
            className={`mt-1 font-mono text-lg font-bold ${
              flaggedPlateaus.length > 0 ? "text-amber-400" : "text-emerald-400"
            }`}
          >
            {flaggedPlateaus.length}
          </p>
          <p className="mt-0.5 text-xs text-zinc-400">
            OLS rolling window: {plateauWindow} sessions
          </p>
        </div>

        <div className="rounded-md border border-zinc-800 bg-[#111114] p-4">
          <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500 uppercase">
            Latest ACWR (7d / 28d)
          </p>
          <p className="mt-1 font-mono text-lg font-bold text-zinc-100">
            {latestFatigue?.acwr !== null && latestFatigue?.acwr !== undefined
              ? latestFatigue.acwr.toFixed(2)
              : "—"}
          </p>
          {latestFatigue ? (
            <span
              className={`mt-1 inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                bandMeta(latestFatigue.band).classes
              }`}
            >
              {bandMeta(latestFatigue.band).label}
            </span>
          ) : (
            <p className="mt-0.5 text-xs text-zinc-500">No load history yet</p>
          )}
        </div>
      </div>

      {/* Main 2x2 Analytics Grid */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* 01 / e1RM & Rolling PR Curve */}
        <Panel label="01 / STRENGTH" title="e1RM & Rolling PR Curve" badge={formula.toUpperCase()}>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-[200px] flex-1">
              <label
                htmlFor={exSelectId}
                className="block font-mono text-[10px] tracking-widest text-zinc-400 uppercase"
              >
                Tracked Exercise
              </label>
              <select
                id={exSelectId}
                value={selectedExId ?? ""}
                onChange={(e) => setSelectedExId(Number(e.target.value))}
                className="mt-1 min-h-[38px] w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100"
              >
                {repExercises.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name} ({ex.equipment})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-1" role="group" aria-label="e1RM formula">
              {(["epley", "brzycki"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={formula === f}
                  onClick={() => setFormula(f)}
                  className={`min-h-[38px] rounded border px-3 py-1 font-mono text-[11px] uppercase ${
                    formula === f
                      ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {formattedE1rm.length === 0 ? (
            <p className="py-12 text-center font-mono text-xs text-zinc-500">
              No working sets logged for {selectedEx?.name ?? "this exercise"} yet.
            </p>
          ) : (
            <figure>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={formattedE1rm} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="shortDate" stroke="#71717a" tick={{ fontSize: 11 }} />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fontSize: 11 }}
                      domain={["auto", "auto"]}
                      unit="kg"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#09090b",
                        border: "1px solid #27272a",
                        fontSize: "12px",
                        fontFamily: "monospace",
                      }}
                      formatter={(val: number, name: string) => [
                        `${val.toFixed(1)} kg`,
                        name === "best_e1rm" ? "Session e1RM" : "Rolling PR",
                      ]}
                    />
                    <Line
                      type="monotone"
                      dataKey="best_e1rm"
                      stroke="#34d399"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#34d399" }}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="stepAfter"
                      dataKey="rolling_pr"
                      stroke="#fbbf24"
                      strokeWidth={1.5}
                      strokeDasharray="4 4"
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <figcaption className="mt-2 font-mono text-[11px] text-zinc-500">
                Green: best working-set e1RM (using bodyweight × factor + added load). Amber dashed:
                cumulative PR envelope.
              </figcaption>
            </figure>
          )}

          {overload && (
            <div className="mt-4 rounded border border-zinc-800 bg-zinc-950 p-3">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-300 uppercase">
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Next Target: {overload.action.replace("_", " ")}
                </span>
                <span className="text-zinc-300">
                  {overload.suggested_weight_kg >= 0 ? `+${overload.suggested_weight_kg}` : overload.suggested_weight_kg} kg
                  {overload.suggested_reps ? ` × ${overload.suggested_reps} reps` : ""}
                  {overload.suggested_duration_sec ? ` × ${overload.suggested_duration_sec}s` : ""}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">{overload.rationale}</p>
            </div>
          )}
        </Panel>

        {/* 02 / Fractional Weekly Muscle Volume */}
        <Panel label="02 / HYPERTROPHY" title="Fractional Muscle Volume" badge={`${volumeWeeks}W AVG`}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <p className="font-mono text-[11px] text-zinc-500">
              Primary = 1.0x · Secondary = 0.5x · Warmups excluded
            </p>
            <div className="flex gap-1" role="group" aria-label="Volume lookback weeks">
              {[1, 4, 8, 16].map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={volumeWeeks === w}
                  onClick={() => setVolumeWeeks(w)}
                  className={`min-h-[32px] rounded border px-2 py-0.5 font-mono text-[11px] ${
                    volumeWeeks === w
                      ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {w}W
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {volumeData.map((row) => {
              const meta = zoneMeta(row.zone);
              const pct = Math.min(100, (row.effective_sets / 20) * 100);
              return (
                <div key={row.muscle} className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-xs">
                    <span className="capitalize text-zinc-200">{row.muscle}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums text-zinc-100">
                        {row.effective_sets.toFixed(1)} sets/wk
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[9px] ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </div>
                  </div>
                  <div className="relative h-2 w-full overflow-hidden rounded-full bg-zinc-900">
                    {/* MEV (6/20 = 30%) and MRV (18/20 = 90%) reference ticks */}
                    <div className="absolute inset-y-0 left-[30%] w-px bg-zinc-700" aria-hidden="true" />
                    <div className="absolute inset-y-0 left-[90%] w-px bg-zinc-700" aria-hidden="true" />
                    <div
                      className={`h-full rounded-full transition-all ${meta.barClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-3 font-mono text-[10px] text-zinc-500">
            Reference ticks: MEV = 6 sets/wk (30%) · MRV = 18 sets/wk (90%)
          </p>
        </Panel>

        {/* 03 / Plateau Detector */}
        <Panel
          label="03 / PROGRESSION RADAR"
          title="OLS Plateau Detector"
          badge={`${flaggedPlateaus.length} STALLED`}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <p className="font-mono text-[11px] text-zinc-500">
              Flags slope &lt; 0.25%/session + no PR in last 3 sessions
            </p>
            <div className="flex gap-1" role="group" aria-label="Plateau window sessions">
              {[4, 5, 6, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={plateauWindow === n}
                  onClick={() => setPlateauWindow(n)}
                  className={`min-h-[32px] rounded border px-2 py-0.5 font-mono text-[11px] ${
                    plateauWindow === n
                      ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {n}S
                </button>
              ))}
            </div>
          </div>

          {plateaus.length === 0 ? (
            <p className="py-10 text-center font-mono text-xs text-zinc-500">
              Log sessions to compute rolling OLS strength slopes.
            </p>
          ) : (
            <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {plateaus.map((item) => (
                <li
                  key={item.exercise_id}
                  className={`rounded border p-3 ${
                    item.is_plateau
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "border-zinc-800/90 bg-zinc-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {item.is_plateau ? (
                        <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedExId(item.exercise_id)}
                        className="text-left text-sm font-semibold text-zinc-100 hover:text-emerald-300"
                      >
                        {item.exercise_name}
                      </button>
                    </div>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        item.is_plateau
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-zinc-800 bg-zinc-900 text-zinc-300"
                      }`}
                    >
                      {item.slope_per_session >= 0 ? "+" : ""}
                      {item.slope_per_session.toFixed(2)} kg/sess
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400">{item.recommendation}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* 04 / ACWR Fatigue Index */}
        <Panel label="04 / RECOVERY TELEMETRY" title="ACWR Fatigue Index" badge={`${fatigueDays}D`}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <p className="font-mono text-[11px] text-zinc-500">
              7d Acute / 28d Chronic weekly effective load
            </p>
            <div className="flex gap-1" role="group" aria-label="Fatigue lookback days">
              {[28, 60, 90, 120].map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={fatigueDays === d}
                  onClick={() => setFatigueDays(d)}
                  className={`min-h-[32px] rounded border px-2 py-0.5 font-mono text-[11px] ${
                    fatigueDays === d
                      ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>
          </div>

          {formattedFatigue.length === 0 ? (
            <p className="py-12 text-center font-mono text-xs text-zinc-500">
              No workload history available in this scope yet.
            </p>
          ) : (
            <figure>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={formattedFatigue} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis dataKey="shortDate" stroke="#71717a" tick={{ fontSize: 10 }} minTickGap={16} />
                    <YAxis yAxisId="left" stroke="#71717a" tick={{ fontSize: 11 }} domain={[0, 1.8]} />
                    <YAxis yAxisId="right" orientation="right" hide />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#09090b",
                        border: "1px solid #27272a",
                        fontSize: "12px",
                        fontFamily: "monospace",
                      }}
                    />
                    <ReferenceLine yAxisId="left" y={0.8} stroke="#38bdf8" strokeDasharray="3 3" />
                    <ReferenceLine yAxisId="left" y={1.3} stroke="#fbbf24" strokeDasharray="3 3" />
                    <ReferenceLine yAxisId="left" y={1.5} stroke="#fb7185" strokeDasharray="3 3" />
                    <Bar
                      yAxisId="right"
                      dataKey="daily_tonnage"
                      name="Daily Eff. Load (kg)"
                      fill="#27272a"
                      radius={[2, 2, 0, 0]}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="acwr"
                      name="ACWR"
                      stroke="#34d399"
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <figcaption className="mt-2 font-mono text-[11px] text-zinc-500">
                Dashed thresholds: 0.8 (Deload), 1.3 (Sweet Spot max), 1.5 (Spike Risk). Bars show
                daily effective tonnage (including calisthenics BW + holds).
              </figcaption>
            </figure>
          )}
        </Panel>
      </div>
    </div>
  );
}
