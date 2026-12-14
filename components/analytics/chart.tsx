"use client";

import { useMemo, useState } from "react";
import { Help, Label, field, focus, btn, fmtDuration, fmtNum, fmtTime, QUALITY } from "./ui";

export type Timeline = {
  unit: "hour" | "day" | "week" | "month";
  buckets: { start: string; end: string }[];
  rows: { b: string; c: boolean; device: string; v: number; p: number; k: number; a: string | number }[];
  markers: { id: string; first_at: string; slug: string; label: string; device: string; quality: string; quality_reason: string }[];
  markersTruncated: boolean;
  markerCap: number;
  markerTotal: number;
};

type Metric = "v" | "p" | "k" | "a";
const METRICS: Record<Metric, string> = { v: "Visitors", p: "Page views", k: "Clicks", a: "Active time" };
type Compare = "total" | "links" | "device";
const DEVICES = ["desktop", "mobile", "tablet", "unknown"];
const DASH = ["", "6 4", "2 3", "8 3 2 3"];
const STROKE = ["stroke-ink", "stroke-accent", "stroke-ink-muted", "stroke-dot-strong"];
const FILL = ["fill-ink", "fill-accent", "fill-ink-muted", "fill-dot-strong"];

export function TrafficChart({ t, tz, interval, setInterval, onJourney }: { t: Timeline; tz: string; interval: string; setInterval: (v: string) => void; onJourney: (id: string) => void }) {
  const [metric, setMetric] = useState<Metric>("v");
  const [compare, setCompare] = useState<Compare>("links");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<number | null>(null);
  const [cluster, setCluster] = useState<number | null>(null);

  const series = useMemo(() => {
    const idx = new Map(t.buckets.map((b, i) => [new Date(b.start).getTime(), i]));
    const names = compare === "total" ? ["Total"] : compare === "links" ? ["Custom links", "Other traffic"] : DEVICES.map((d) => d[0].toUpperCase() + d.slice(1));
    const data = names.map(() => new Array(t.buckets.length).fill(0) as number[]);
    for (const r of t.rows) {
      const i = idx.get(new Date(r.b).getTime());
      if (i === undefined) continue;
      const s = compare === "total" ? 0 : compare === "links" ? (r.c ? 0 : 1) : Math.max(0, DEVICES.indexOf(r.device));
      data[s][i] += Number(r[metric]);
    }
    return names.map((name, i) => ({ name, data: data[i] }));
  }, [t, metric, compare]);

  const visible = series.filter((s) => !hidden.has(s.name));
  const max = Math.max(1, ...visible.flatMap((s) => s.data));
  const W = 960, H = 280, L = 56, R = 16, T = 16, B = 32;
  const n = t.buckets.length;
  const x = (i: number) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const fmt = (v: number) => (metric === "a" ? fmtDuration(v) : fmtNum(v));
  const label = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, ...(t.unit === "hour" ? { month: "short", day: "numeric", hour: "numeric" } : t.unit === "month" ? { month: "short", year: "numeric" } : { month: "short", day: "numeric" }) }).format(new Date(iso));

  // Marker clusters: one per bucket.
  const clusters = useMemo(() => {
    const out = new Map<number, Timeline["markers"]>();
    const starts = t.buckets.map((b) => new Date(b.start).getTime());
    for (const m of t.markers) {
      const ts = new Date(m.first_at).getTime();
      let i = starts.findIndex((s, k) => ts >= s && (k === starts.length - 1 || ts < starts[k + 1]));
      if (i < 0) i = 0;
      out.set(i, [...(out.get(i) ?? []), m]);
    }
    return out;
  }, [t]);

  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  const step = Math.max(1, Math.ceil(n / 8));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1"><Label>Metric</Label>
          <select className={field} value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {Object.entries(METRICS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><Label>Interval</Label>
          <select className={field} value={interval} onChange={(e) => setInterval(e.target.value)}>
            {["auto", "hour", "day", "week", "month"].map((u) => <option key={u} value={u}>{u === "auto" ? `Auto (${t.unit})` : u[0].toUpperCase() + u.slice(1) + "ly"}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><Label>Compare</Label>
          <select className={field} value={compare} onChange={(e) => { setCompare(e.target.value as Compare); setHidden(new Set()); }}>
            <option value="total">Total</option>
            <option value="links">Custom links vs other traffic</option>
            <option value="device">Device</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Series">
          {series.map((s, i) => (
            <span key={s.name} className="inline-flex items-center">
              <button type="button" aria-pressed={!hidden.has(s.name)} onClick={() => setHidden((h) => { const nx = new Set(h); if (nx.has(s.name)) nx.delete(s.name); else nx.add(s.name); return nx; })}
                className={`inline-flex items-center gap-2 border border-ink px-3 py-1 text-small ${hidden.has(s.name) ? "text-ink-muted line-through" : "text-ink"} ${focus}`}>
                <svg width="24" height="8" aria-hidden><line x1="0" y1="4" x2="24" y2="4" className={STROKE[i]} strokeWidth="2" strokeDasharray={DASH[i]} /></svg>
                {s.name}
              </button>
              {s.name === "Other traffic" && (
                <Help label="What is other traffic?">
                  Visits without a recognized custom résumé link. This can include direct visits, search, social, referrals, or missing attribution. It does not mean bots. The traffic filter still applies.
                </Help>
              )}
            </span>
          ))}
        </div>
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${METRICS[metric]} per ${t.unit}, ${tz}. A table version follows the chart.`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const i = n <= 1 ? 0 : Math.round(((px - L) / (W - L - R)) * (n - 1));
            setHover(Math.max(0, Math.min(n - 1, i)));
          }}>
          {ticks.map((tv) => (
            <g key={tv}>
              <line x1={L} x2={W - R} y1={y(tv)} y2={y(tv)} className="stroke-border-subtle" strokeWidth="1" />
              <text x={L - 8} y={y(tv) + 4} textAnchor="end" className="fill-ink-muted font-mono text-chip">{fmt(tv)}</text>
            </g>
          ))}
          {t.buckets.map((b, i) => (i % step === 0 ? <text key={b.start} x={x(i)} y={H - 10} textAnchor="middle" className="fill-ink-muted font-mono text-chip">{label(b.start)}</text> : null))}
          {series.map((s, si) => hidden.has(s.name) ? null : (
            <g key={s.name}>
              <polyline fill="none" className={STROKE[si]} strokeWidth="2" strokeDasharray={DASH[si]} points={s.data.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
              {n <= 60 && s.data.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="2.5" className={FILL[si]} />)}
            </g>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="stroke-ink" strokeWidth="1" />}
          {[...clusters.entries()].map(([i, ms]) => (
            <g key={i}>
              <line x1={x(i)} x2={x(i)} y1={T} y2={H - B} className="stroke-accent" strokeWidth="1" strokeDasharray="2 3" />
              <rect x={x(i) - 8} y={T - 2} width="16" height="16" className="fill-accent" />
              <text x={x(i)} y={T + 10} textAnchor="middle" className="fill-on-accent font-mono text-chip">{ms.length}</text>
            </g>
          ))}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-0 right-0 border border-ink bg-surface p-3 text-small text-ink-body">
            <div className="font-mono text-label text-ink-muted">{fmtTime(t.buckets[hover].start, tz, t.unit === "hour")} – {fmtTime(t.buckets[hover].end, tz, t.unit === "hour")}</div>
            {visible.map((s) => <div key={s.name}>{s.name}: <strong className="text-ink">{fmt(s.data[hover])}</strong></div>)}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Label>Custom-link arrivals</Label>
        <span className="text-small text-ink-muted">
          {t.markerTotal === 0 ? "None in this period." : t.markersTruncated ? `Showing ${fmtNum(t.markers.length)} of ${fmtNum(t.markerTotal)}.` : `${fmtNum(t.markerTotal)} first recorded in this period.`}
        </span>
        {[...clusters.entries()].sort((a, b) => a[0] - b[0]).map(([i, ms]) => (
          <button key={i} type="button" className={btn} aria-expanded={cluster === i} onClick={() => setCluster(cluster === i ? null : i)}>
            {label(t.buckets[i].start)} · {ms.length}
          </button>
        ))}
      </div>
      {cluster !== null && clusters.get(cluster) && (
        <ul className="mt-3 border border-ink">
          {clusters.get(cluster)!.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle p-3 last:border-b-0">
              <span className="text-small text-ink-body">
                <strong className="text-ink">{m.label}</strong> · /r/{m.slug} · first recorded {fmtTime(m.first_at, tz)} · {m.device} · {QUALITY[m.quality]} ({m.quality_reason})
              </span>
              <button type="button" className={btn} onClick={() => onJourney(m.id)}>View journey →</button>
            </li>
          ))}
        </ul>
      )}

      <details className="mt-4">
        <summary className={`cursor-pointer text-small text-ink ${focus}`}>Show chart data as a table</summary>
        <div className="mt-2 max-h-80 overflow-auto">
          <table className="w-full text-left text-small">
            <thead><tr><th className="py-1 pr-4 font-mono text-label uppercase text-ink-muted">{t.unit} starting</th>{series.map((s) => <th key={s.name} className="py-1 pr-4 text-right font-mono text-label uppercase text-ink-muted">{s.name}</th>)}</tr></thead>
            <tbody>{t.buckets.map((b, i) => <tr key={b.start} className="border-b border-border-subtle"><td className="py-1 pr-4">{fmtTime(b.start, tz, t.unit === "hour")}{i === 0 || i === n - 1 ? " (partial)" : ""}</td>{series.map((s) => <td key={s.name} className="py-1 pr-4 text-right tabular-nums">{fmt(s.data[i])}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
