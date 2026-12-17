import { useEffect, useState } from "react";
import { Activity, CalendarRange, Database, Dumbbell, Timer, User } from "lucide-react";
import { AnalyticsPage } from "./features/analytics/AnalyticsPage";
import { LoggerPage } from "./features/logger/LoggerPage";
import { formatClock } from "./features/logger/components/RestTimerBar";
import { PlannerPage } from "./features/planner/PlannerPage";
import { useWorkoutStore } from "./store/useWorkoutStore";

type TabKey = "logger" | "planner" | "analytics";

const TABS: { key: TabKey; label: string; icon: typeof Dumbbell }[] = [
  { key: "logger", label: "Logger", icon: Dumbbell },
  { key: "planner", label: "Planner", icon: CalendarRange },
  { key: "analytics", label: "Analytics", icon: Activity },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("logger");
  const [preselectedTemplateId, setPreselectedTemplateId] = useState<number | null>(null);

  const dataMode = useWorkoutStore((s) => s.dataMode);
  const setDataMode = useWorkoutStore((s) => s.setDataMode);
  const activeSession = useWorkoutStore((s) => s.activeSession);
  const restTimer = useWorkoutStore((s) => s.restTimer);
  const tickRestTimer = useWorkoutStore((s) => s.tickRestTimer);

  useEffect(() => {
    if (!restTimer.isRunning) return;
    const id = window.setInterval(() => tickRestTimer(), 250);
    return () => window.clearInterval(id);
  }, [restTimer.isRunning, tickRestTimer]);

  useEffect(() => {
    const label = TABS.find((t) => t.key === activeTab)?.label ?? "TEMPO";
    document.title = `${label} | TEMPO — Strength Telemetry & DS Lab`;
  }, [activeTab]);

  function handleLaunchTemplateFromPlanner(templateId: number) {
    setPreselectedTemplateId(templateId);
    setActiveTab("logger");
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      <a href="#main-content" className="visually-hidden">
        Skip to main content
      </a>

      <header className="sticky top-0 z-20 border-b border-zinc-800/90 bg-[#09090b]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <div>
              <p className="font-mono text-[10px] tracking-[0.22em] text-zinc-500 uppercase">
                // STRENGTH TELEMETRY &amp; DS LAB
              </p>
              <h1 className="text-xl font-bold tracking-[0.12em] uppercase">TEMPO</h1>
            </div>

            {activeSession && (
              <button
                type="button"
                onClick={() => setActiveTab("logger")}
                className="flex items-center gap-2 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-mono text-[11px] text-emerald-300"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                LIVE #{activeSession.id}
                {restTimer.isRunning && (
                  <span className="ml-1 flex items-center gap-1 border-l border-emerald-500/30 pl-2 font-bold">
                    <Timer className="h-3 w-3" aria-hidden="true" />
                    {formatClock(restTimer.remainingSec)}
                  </span>
                )}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Personal vs 16-Week Demo Switch */}
            <div
              className="flex items-center border border-zinc-800 bg-[#111114] p-0.5"
              role="group"
              aria-label="Analytics dataset scope"
            >
              <button
                type="button"
                aria-pressed={dataMode === "personal"}
                onClick={() => setDataMode("personal")}
                className={`flex min-h-[34px] items-center gap-1.5 px-2.5 py-1 font-mono text-[11px] uppercase transition ${
                  dataMode === "personal"
                    ? "bg-emerald-400 text-zinc-950 font-bold"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <User className="h-3 w-3" aria-hidden="true" />
                Personal
              </button>
              <button
                type="button"
                aria-pressed={dataMode === "demo"}
                onClick={() => setDataMode("demo")}
                className={`flex min-h-[34px] items-center gap-1.5 px-2.5 py-1 font-mono text-[11px] uppercase transition ${
                  dataMode === "demo"
                    ? "bg-amber-400 text-zinc-950 font-bold"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <Database className="h-3 w-3" aria-hidden="true" />
                Demo 16W
              </button>
            </div>

            <nav aria-label="Primary" className="flex items-center gap-1 border border-zinc-800 bg-[#111114] p-1">
              {TABS.map(({ key, label, icon: Icon }) => {
                const isActive = activeTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setActiveTab(key)}
                    className={`flex min-h-[34px] items-center gap-2 px-3 py-1.5 font-mono text-xs tracking-wider uppercase transition ${
                      isActive
                        ? "bg-zinc-100 text-zinc-950 font-semibold"
                        : "text-zinc-400 hover:text-zinc-100"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {activeTab === "logger" && (
          <LoggerPage
            preselectedTemplateId={preselectedTemplateId}
            onClearPreselected={() => setPreselectedTemplateId(null)}
          />
        )}
        {activeTab === "planner" && (
          <PlannerPage onStartTemplate={handleLaunchTemplateFromPlanner} />
        )}
        {activeTab === "analytics" && <AnalyticsPage />}
      </main>
    </div>
  );
}
