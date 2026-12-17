import { useEffect, useRef } from "react";
import { Minus, Plus, RotateCcw, Timer } from "lucide-react";
import { useWorkoutStore } from "../../../store/useWorkoutStore";

const PRESETS = [60, 90, 120, 150, 180] as const;

function playRestCompleteChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay/WebAudio restrictions
  }
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function RestTimerBar() {
  const restTimer = useWorkoutStore((s) => s.restTimer);
  const startRestTimer = useWorkoutStore((s) => s.startRestTimer);
  const adjustRestTimer = useWorkoutStore((s) => s.adjustRestTimer);
  const tickRestTimer = useWorkoutStore((s) => s.tickRestTimer);
  const resetRestTimer = useWorkoutStore((s) => s.resetRestTimer);

  const prevRunningRef = useRef(false);

  useEffect(() => {
    if (!restTimer.isRunning) return;
    const interval = window.setInterval(() => {
      tickRestTimer();
    }, 250);
    return () => window.clearInterval(interval);
  }, [restTimer.isRunning, tickRestTimer]);

  useEffect(() => {
    if (prevRunningRef.current && !restTimer.isRunning && restTimer.remainingSec === 0 && restTimer.totalSec > 0) {
      playRestCompleteChime();
    }
    prevRunningRef.current = restTimer.isRunning;
  }, [restTimer.isRunning, restTimer.remainingSec, restTimer.totalSec]);

  const progressPct =
    restTimer.totalSec > 0
      ? Math.min(100, Math.max(0, ((restTimer.totalSec - restTimer.remainingSec) / restTimer.totalSec) * 100))
      : 0;

  return (
    <div className="rounded-md border border-zinc-800 bg-[#111114] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded border ${
              restTimer.isRunning
                ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400"
                : "border-zinc-800 bg-zinc-900 text-zinc-400"
            }`}
          >
            <Timer className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="font-mono text-[10px] tracking-[0.2em] text-zinc-500 uppercase">
              // REST TIMER
            </p>
            <p
              className={`font-mono text-2xl font-bold tabular-nums ${
                restTimer.isRunning ? "text-emerald-400" : "text-zinc-200"
              }`}
              role="status"
              aria-live="off"
            >
              {formatClock(restTimer.remainingSec)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => startRestTimer(sec)}
              className="min-h-[36px] rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-300 transition hover:border-zinc-600 hover:text-zinc-100"
            >
              {sec}s
            </button>
          ))}
          <button
            type="button"
            onClick={() => adjustRestTimer(-15)}
            aria-label="Subtract 15 seconds"
            className="flex min-h-[36px] items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-300 hover:border-zinc-600"
          >
            <Minus className="h-3 w-3" aria-hidden="true" />
            15s
          </button>
          <button
            type="button"
            onClick={() => adjustRestTimer(15)}
            aria-label="Add 15 seconds"
            className="flex min-h-[36px] items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-300 hover:border-zinc-600"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            15s
          </button>
          <button
            type="button"
            onClick={resetRestTimer}
            aria-label="Reset rest timer"
            className="flex min-h-[36px] items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      {restTimer.totalSec > 0 && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
          <div
            className="h-full bg-emerald-400 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </div>
  );
}
