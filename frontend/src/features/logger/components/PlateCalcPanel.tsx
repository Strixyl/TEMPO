import { useId, useState } from "react";
import { Calculator } from "lucide-react";
import { calculateBarbellPlates } from "../utils/plateCalculator";

export function PlateCalcPanel() {
  const [targetKg, setTargetKg] = useState("82.5");
  const [barKg, setBarKg] = useState(20);
  const weightId = useId();

  const parsedTarget = Number.parseFloat(targetKg);
  const breakdown = calculateBarbellPlates(Number.isFinite(parsedTarget) ? parsedTarget : 0, barKg);

  return (
    <details className="rounded-md border border-zinc-800 bg-[#111114] p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between font-mono text-xs tracking-wider text-zinc-300 uppercase">
        <span className="flex items-center gap-2">
          <Calculator className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
          Barbell Plate Calculator
        </span>
        <span className="text-[10px] text-zinc-500">Toggle</span>
      </summary>

      <div className="mt-4 flex flex-wrap items-end gap-4 border-t border-zinc-800/80 pt-4">
        <div>
          <label
            htmlFor={weightId}
            className="block font-mono text-[10px] tracking-widest text-zinc-400 uppercase"
          >
            Target Total (kg)
          </label>
          <input
            id={weightId}
            type="text"
            inputMode="decimal"
            value={targetKg}
            onChange={(e) => setTargetKg(e.target.value)}
            className="mt-1 w-28 rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
          />
        </div>

        <fieldset className="flex items-center gap-1.5">
          <legend className="mb-1 font-mono text-[10px] tracking-widest text-zinc-400 uppercase">
            Bar Weight
          </legend>
          {[20, 15].map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={barKg === w}
              onClick={() => setBarKg(w)}
              className={`min-h-[38px] rounded border px-3 py-1 font-mono text-xs ${
                barKg === w
                  ? "border-zinc-200 bg-zinc-100 text-zinc-950 font-semibold"
                  : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {w} kg
            </button>
          ))}
        </fieldset>

        <div className="flex-1 min-w-[200px]">
          <p className="font-mono text-[10px] tracking-widest text-zinc-500 uppercase">
            Plates Per Side
          </p>
          {breakdown.platesPerSide.length === 0 ? (
            <p className="mt-1 font-mono text-xs text-zinc-400">
              Empty bar ({barKg} kg)
            </p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {breakdown.platesPerSide.map((p, i) => (
                <span
                  key={`${p}-${i}`}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-xs font-semibold text-zinc-100"
                >
                  {p} kg
                </span>
              ))}
            </div>
          )}
          {breakdown.remainderKg > 0 && (
            <p className="mt-1 font-mono text-[11px] text-amber-400">
              Unmatched remainder: {breakdown.remainderKg} kg (microplates needed)
            </p>
          )}
        </div>
      </div>
    </details>
  );
}
