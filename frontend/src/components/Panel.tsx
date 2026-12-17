import type { ReactNode } from "react";

interface PanelProps {
  label: string;
  title: string;
  badge?: string;
  children: ReactNode;
}

export function Panel({ label, title, badge, children }: PanelProps) {
  return (
    <section className="rounded-md border border-zinc-800 bg-[#111114] p-5">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <div>
          <p className="font-mono text-[11px] tracking-[0.18em] text-zinc-500 uppercase">
            // {label}
          </p>
          <h2 className="mt-1 text-base font-semibold tracking-tight text-zinc-100 uppercase">
            {title}
          </h2>
        </div>
        {badge ? (
          <span className="border border-zinc-700 px-2 py-0.5 font-mono text-[10px] tracking-widest text-zinc-400 uppercase">
            {badge}
          </span>
        ) : null}
      </div>
      {children}
    </section>
  );
}
