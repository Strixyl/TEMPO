import { useEffect, useRef, useState } from "react";
import { Check, Play, RotateCcw, Square } from "lucide-react";

interface HoldStopwatchProps {
  onApplySeconds: (seconds: number) => void;
}

export function HoldStopwatch({ onApplySeconds }: HoldStopwatchProps) {
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) return;
    startRef.current = Date.now() - elapsedMs;
    const id = window.setInterval(() => {
      if (startRef.current !== null) {
        setElapsedMs(Date.now() - startRef.current);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  const wholeSec = Math.max(1, Math.round(elapsedMs / 1000));
  const display = (elapsedMs / 1000).toFixed(1);

  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-zinc-800/90 bg-zinc-950 px-3 py-2">
      <span className="font-mono text-[10px] tracking-widest text-zinc-500 uppercase">
        Hold Timer
      </span>
      <span className="font-mono text-sm font-semibold tabular-nums text-amber-300">
        {display}s
      </span>
      <button
        type="button"
        onClick={() => setRunning((r) => !r)}
        className={`flex min-h-[32px] items-center gap-1 rounded px-2.5 py-1 font-mono text-[11px] uppercase transition ${
          running
            ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
            : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
        }`}
      >
        {running ? (
          <>
            <Square className="h-3 w-3" aria-hidden="true" />
            Stop
          </>
        ) : (
          <>
            <Play className="h-3 w-3" aria-hidden="true" />
            Start
          </>
        )}
      </button>
      {elapsedMs > 0 && (
        <>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              onApplySeconds(wholeSec);
            }}
            className="flex min-h-[32px] items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-[11px] text-zinc-100 hover:border-emerald-500"
          >
            <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            Use {wholeSec}s
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setElapsedMs(0);
            }}
            aria-label="Reset hold stopwatch"
            className="flex min-h-[32px] items-center rounded border border-zinc-800 px-2 py-1 text-zinc-400 hover:text-zinc-200"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
