"use client";

import { useEffect, useId, useRef, useState } from "react";

export const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
export const field = `border border-ink bg-surface px-3 py-2 text-small text-ink ${focus}`;
export const btn = `border border-ink bg-surface px-4 py-2 text-small font-medium text-ink hover:bg-surface-raised disabled:opacity-50 ${focus}`;
export const btnPrimary = `bg-accent px-4 py-2 text-small font-medium text-on-accent hover:text-on-accent disabled:opacity-50 ${focus}`;

export function Label({ children }: { children: React.ReactNode }) {
  return <span className="font-mono text-label uppercase text-ink-muted">{children}</span>;
}

export function Card({ title, children, actions }: { title?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className="border border-ink bg-surface p-6">
      {title && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 id={id} className="text-lead font-medium text-ink">{title}</h3>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-ink bg-surface p-6">
      <Label>{label}</Label>
      <div className="mt-2 text-stat font-medium text-ink">{value}</div>
      {hint && <p className="mt-2 text-small text-ink-muted">{hint}</p>}
    </div>
  );
}

/** Help that works on hover, keyboard focus and tap; Escape dismisses. */
export function Help({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDoc = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDoc);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDoc);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-block" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button type="button" aria-label={label} aria-describedby={open ? id : undefined} aria-expanded={open} onClick={() => setOpen((o) => !o)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        className={`ml-1 inline-flex h-5 w-5 items-center justify-center border border-ink font-mono text-chip text-ink ${focus}`}>
        ?
      </button>
      {open && (
        <span id={id} role="tooltip" className="absolute top-7 left-0 z-20 block w-72 max-w-full border border-ink bg-surface p-3 text-small text-ink-body">
          {children}
        </span>
      )}
    </span>
  );
}

export function Table({ head, rows, empty = "No data for these filters." }: { head: string[]; rows: React.ReactNode[][]; empty?: string }) {
  if (!rows.length) return <p className="text-small text-ink-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-small">
        <thead>
          <tr>{head.map((h, i) => <th key={i} scope="col" className={`border-b border-ink py-2 pr-4 font-mono text-label uppercase text-ink-muted ${i > 0 ? "text-right" : ""}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border-subtle">
              {r.map((c, j) => <td key={j} className={`py-2 pr-4 align-top text-ink-body ${j > 0 ? "text-right tabular-nums" : "break-all"}`}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function fmtDuration(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
export function fmtNum(n: number) {
  return new Intl.NumberFormat("en-US").format(n);
}
export function fmtTime(iso: string, tz: string, withTime = true) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) }).format(new Date(iso));
}
export const QUALITY: Record<string, string> = { likely_human: "Likely human", likely_bot: "Likely bot", verified_bot: "Verified bot", unknown: "Unknown" };
