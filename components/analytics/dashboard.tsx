"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Card, Help, Label, Stat, Table, btn, field, focus, fmtDuration, fmtNum, fmtTime, QUALITY } from "./ui";
import { TrafficChart, type Timeline } from "./chart";
import { ResumePanel } from "./resume-panel";

type View = "resume" | "overview" | "visits" | "audience" | "activity";
const VIEWS: { id: View; label: string }[] = [
  { id: "resume", label: "Resume" },
  { id: "overview", label: "Overview" },
  { id: "visits", label: "Visits" },
  { id: "audience", label: "Audience" },
  { id: "activity", label: "Activity" },
];

type PeriodDraft = { period: "relative" | "from" | "range"; amount: number; unit: "days" | "weeks" | "months"; from: string; to: string };
type Filters = { traffic: "humans" | "all" | "bots"; includeUnknowns: boolean; campaign: string } & PeriodDraft;
const DEFAULTS: Filters = { traffic: "humans", includeUnknowns: true, campaign: "all", period: "relative", amount: 30, unit: "days", from: "", to: "" };

type Report = {
  period: { start: string; end: string; label: string; timezone: string };
  retention: { days: number; oldestEvent: string | null };
  totals: { visitors: number; pageviews: number; clicks: number; active_ms: number };
  pages: { path: string; views: number; active_ms: number; avg_scroll: number; visitors: number }[];
  sections: { label: string; path: string; views: number; active_ms: number }[];
  clicks: { kind: string; label: string; host: string; clicks: number; visitors: number }[];
  campaigns: { id: string; slug: string; label: string; role: string | null; deleted: boolean; sessions: number }[];
  audience: { dim: string; value: string; n: number }[];
  quality: { quality: string; reason: string; n: number }[];
  timeline: Timeline | null;
};

function qs(f: Filters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ traffic: f.traffic, includeUnknowns: f.includeUnknowns ? "1" : "0", campaign: f.campaign, period: f.period });
  if (f.period === "relative") { p.set("amount", String(f.amount)); p.set("unit", f.unit); }
  if (f.period !== "relative") p.set("from", f.from);
  if (f.period === "range") p.set("to", f.to);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  return p.toString();
}

function load<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? { ...d, ...JSON.parse(v) } : d;
  } catch {
    return d;
  }
}

export function Dashboard({ tz }: { tz: string }) {
  const [view, setView] = useState<View>("resume");
  const [filters, setFilters] = useState<Filters>(DEFAULTS);
  const [interval, setInterval] = useState("auto");
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);
  const [campaignList, setCampaignList] = useState<{ id: string; slug: string; label: string; deleted_at: string | null }[]>([]);
  const [journey, setJourney] = useState<string | null>(null);
  const req = useRef(0);

  useEffect(() => {
    setFilters(load("an_filters", DEFAULTS));
    try { const v = localStorage.getItem("an_view"); if (v && VIEWS.some((x) => x.id === v)) setView(v as View); } catch {}
  }, []);
  useEffect(() => { try { localStorage.setItem("an_filters", JSON.stringify(filters)); localStorage.setItem("an_view", view); } catch {} }, [filters, view]);

  const analytic = view !== "resume";
  const refresh = useCallback(async () => {
    const id = ++req.current;
    setState("loading");
    try {
      const r = await fetch(`/api/analytics/report?${qs(filters, { timeline: view === "overview" ? "1" : "0", interval })}`, { cache: "no-store" });
      const d = await r.json();
      if (id !== req.current) return; // ignore obsolete responses
      if (!r.ok) throw new Error(d.error || `Report failed (${r.status})`);
      setReport(d);
      setErr(null);
      setState("idle");
    } catch (e) {
      if (id !== req.current) return;
      setErr((e as Error).message);
      setState("error");
    }
  }, [filters, view, interval]);

  useEffect(() => { if (analytic) refresh(); }, [analytic, refresh]);
  useEffect(() => {
    if (!analytic) return;
    fetch("/api/analytics/campaigns", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((d) => d && setCampaignList(d.campaigns)).catch(() => {});
  }, [analytic]);

  const openJourney = (id: string) => { setJourney(id); setView("visits"); };

  return (
    <div className="container-page py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-title-l font-medium text-ink">Site analytics</h1>
        <form action="/api/analytics/logout" method="post"><button className={btn} type="submit">Sign out</button></form>
      </div>
      <nav aria-label="Analytics views" className="mt-6 flex flex-wrap gap-0 border-b border-ink">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" aria-current={view === v.id ? "page" : undefined} onClick={() => setView(v.id)}
            className={`-mb-px border border-transparent px-4 py-2 text-small font-medium ${view === v.id ? "border-ink border-b-surface bg-surface text-ink" : "text-ink-muted hover:text-ink"} ${focus}`}>
            {v.label}
          </button>
        ))}
      </nav>

      <div className="mt-6">
        {view === "resume" ? <ResumePanel tz={tz} /> : (
          <>
            <FilterBar filters={filters} setFilters={setFilters} campaigns={campaignList} tz={tz} onRefresh={refresh} loading={state === "loading"} />
            {err && <p role="alert" className="mt-4 border border-ink bg-surface p-4 text-small text-ink">{report ? `Showing the last loaded report — refresh failed: ${err}` : err}</p>}
            {!report ? <p className="mt-6 text-small text-ink-muted">{state === "error" ? "" : "Loading…"}</p> : (
              <div className={`mt-6 grid gap-4 ${state === "loading" ? "opacity-60" : ""}`} aria-busy={state === "loading"}>
                <Coverage r={report} tz={tz} />
                {view === "overview" && <Overview r={report} tz={tz} interval={interval} setInterval={setInterval} onJourney={openJourney} setCampaign={(id) => setFilters({ ...filters, campaign: id })} />}
                {view === "visits" && <Visits filters={filters} tz={tz} open={journey} setOpen={setJourney} />}
                {view === "audience" && <Audience r={report} />}
                {view === "activity" && <Activity r={report} />}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FilterBar({ filters, setFilters, campaigns, tz, onRefresh, loading }: { filters: Filters; setFilters: (f: Filters) => void; campaigns: { id: string; slug: string; label: string; deleted_at: string | null }[]; tz: string; onRefresh: () => void; loading: boolean }) {
  const [draft, setDraft] = useState<PeriodDraft>(filters);
  const [open, setOpen] = useState(false);
  useEffect(() => setDraft(filters), [filters]);
  const summary = filters.period === "relative" ? `Past ${filters.amount} ${filters.unit}` : filters.period === "from" ? `From ${filters.from}` : `${filters.from} – ${filters.to}`;
  const valid = draft.period === "relative" ? Number.isInteger(draft.amount) && draft.amount >= 1 && draft.amount <= 1000 : draft.period === "from" ? !!draft.from : !!draft.from && !!draft.to && draft.from <= draft.to;

  return (
    <div className="flex flex-wrap items-end gap-4 border border-ink bg-surface p-4">
      <label className="flex flex-col gap-1"><Label>Traffic</Label>
        <select className={field} value={filters.traffic} onChange={(e) => setFilters({ ...filters, traffic: e.target.value as Filters["traffic"] })}>
          <option value="humans">Humans only</option><option value="all">All data</option><option value="bots">Bots only</option>
        </select>
      </label>
      {filters.traffic === "humans" && (
        <span className="flex items-center gap-2 pb-2">
          <label className="flex items-center gap-2 text-small text-ink">
            <input type="checkbox" className={focus} checked={filters.includeUnknowns} onChange={(e) => setFilters({ ...filters, includeUnknowns: e.target.checked })} /> Include unknowns
          </label>
          <Help label="About traffic quality">“Humans only” is a heuristic filter. Unknown sessions had too little evidence either way — often a quick or quiet visit — and are not confirmed bots. Bots that never run JavaScript don't appear at all.</Help>
        </span>
      )}
      <label className="flex flex-col gap-1"><Label>Campaign</Label>
        <select className={field} value={filters.campaign} onChange={(e) => setFilters({ ...filters, campaign: e.target.value })}>
          <option value="all">All traffic</option>
          <option value="none">Other traffic (no résumé link)</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.label} · /r/{c.slug}{c.deleted_at ? " (deactivated)" : ""}</option>)}
        </select>
      </label>
      <div className="relative flex flex-col gap-1">
        <Label>Period · {tz}</Label>
        <button type="button" className={btn} aria-expanded={open} onClick={() => setOpen(!open)}>{summary} ▾</button>
        {open && (
          <div className="absolute top-full left-0 z-20 mt-2 grid w-80 max-w-full gap-3 border border-ink bg-surface p-4" role="group" aria-label="Choose period">
            <select className={field} value={draft.period} onChange={(e) => setDraft({ ...draft, period: e.target.value as PeriodDraft["period"] })} aria-label="Period type">
              <option value="relative">Past…</option><option value="from">From date</option><option value="range">Date range</option>
            </select>
            {draft.period === "relative" && (
              <div className="flex gap-2">
                <input type="number" min={1} max={1000} className={`${field} w-24`} aria-label="Amount" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} />
                <select className={field} aria-label="Unit" value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value as PeriodDraft["unit"] })}>
                  <option value="days">days</option><option value="weeks">weeks</option><option value="months">months</option>
                </select>
              </div>
            )}
            {draft.period !== "relative" && <label className="flex flex-col gap-1"><Label>From</Label><input type="date" className={field} value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>}
            {draft.period === "range" && <label className="flex flex-col gap-1"><Label>To (inclusive)</Label><input type="date" className={field} value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></label>}
            <div className="flex gap-2">
              <button type="button" className={btn} disabled={!valid} onClick={() => { setFilters({ ...filters, ...draft }); setOpen(false); }}>Apply</button>
              <button type="button" className={btn} onClick={() => { setDraft(filters); setOpen(false); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
      <button type="button" className={btn} onClick={onRefresh} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button>
    </div>
  );
}

function Coverage({ r, tz }: { r: Report; tz: string }) {
  const before = r.retention.oldestEvent && new Date(r.period.start) < new Date(r.retention.oldestEvent);
  return (
    <p className="text-small text-ink-muted">
      {fmtTime(r.period.start, tz)} – {fmtTime(r.period.end, tz)} ({tz}). Data is kept {r.retention.days} days.
      {before ? ` This period starts before the oldest retained event (${fmtTime(r.retention.oldestEvent!, tz)}), so earlier days show no data.` : ""}
      {!r.retention.oldestEvent ? " No events recorded yet." : ""}
    </p>
  );
}

function Overview({ r, tz, interval, setInterval, onJourney, setCampaign }: { r: Report; tz: string; interval: string; setInterval: (v: string) => void; onJourney: (id: string) => void; setCampaign: (id: string) => void }) {
  const total = r.quality.reduce((a, q) => a + q.n, 0);
  const exportChart = () => {
    if (!r.timeline) return;
    const t = r.timeline;
    const map = new Map<string, { v: number; p: number; k: number; a: number; cv: number }>();
    for (const row of t.rows) {
      const k = new Date(row.b).toISOString();
      const m = map.get(k) ?? { v: 0, p: 0, k: 0, a: 0, cv: 0 };
      m.v += row.v; m.p += row.p; m.k += row.k; m.a += Number(row.a); if (row.c) m.cv += row.v;
      map.set(k, m);
    }
    const lines = [`# ${r.period.label} · timezone ${tz} · interval ${t.unit}`, "bucket_start,bucket_end,visitors,custom_link_visitors,page_views,clicks,active_ms"];
    for (const b of t.buckets) {
      const m = map.get(new Date(b.start).toISOString()) ?? { v: 0, p: 0, k: 0, a: 0, cv: 0 };
      lines.push([b.start, b.end, m.v, m.cv, m.p, m.k, m.a].join(","));
    }
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = "traffic-chart.csv"; a.click(); URL.revokeObjectURL(url);
  };
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Visitors" value={fmtNum(r.totals.visitors)} hint="Anonymous tab sessions, not unique people" />
        <Stat label="Page views" value={fmtNum(r.totals.pageviews)} />
        <Stat label="Clicks" value={fmtNum(r.totals.clicks)} hint="Named controls and outbound links" />
        <Stat label="Active time" value={fmtDuration(r.totals.active_ms)} hint="Visible, focused, recently active" />
      </div>
      <Card title="Traffic over time" actions={<button type="button" className={btn} onClick={exportChart}>Export chart CSV</button>}>
        {r.timeline ? <TrafficChart t={r.timeline} tz={tz} interval={interval} setInterval={setInterval} onJourney={onJourney} /> : <p className="text-small text-ink-muted">Loading chart…</p>}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Résumé links in this period">
          <Table head={["Link", "Sessions"]} empty="No résumé-link visits in this period." rows={r.campaigns.map((c) => [
            <button key={c.id} type="button" className={`text-left text-ink underline ${focus}`} onClick={() => setCampaign(c.id)}>{c.label} · /r/{c.slug}{c.deleted ? " (deactivated)" : ""}</button>, fmtNum(c.sessions)])} />
        </Card>
        <Card title="Top pages">
          <Table head={["Page", "Views", "Active time"]} rows={r.pages.slice(0, 8).map((p) => [p.path, fmtNum(p.views), fmtDuration(p.active_ms)])} />
        </Card>
      </div>
      <Card title="Traffic quality">
        <Table head={["Label", "Reason", "Sessions"]} rows={r.quality.map((q) => [QUALITY[q.quality] ?? q.quality, q.reason, `${fmtNum(q.n)}${total ? ` (${Math.round((q.n / total) * 100)}%)` : ""}`])} />
        <p className="mt-3 text-small text-ink-muted">Labels are estimates and can change as a session produces more evidence. No browser verification (Turnstile) is configured.</p>
      </Card>
    </>
  );
}

type SessionRow = { id: string; first_in_period: string; last_in_period: string; slug: string | null; recipient: string | null; referrer_host: string | null; country: string | null; region: string | null; city: string | null; device: string; quality: string; quality_reason: string; active_ms: number; pages: number; last_page: string | null };

function Visits({ filters, tz, open, setOpen }: { filters: Filters; tz: string; open: string | null; setOpen: (id: string | null) => void }) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; pageSize: number; sessions: SessionRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = useMemo(() => qs(filters), [filters]);
  useEffect(() => setPage(0), [query]);
  useEffect(() => {
    let live = true;
    fetch(`/api/analytics/sessions?${query}&page=${page}`, { cache: "no-store" })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error); return d; })
      .then((d) => live && (setData(d), setError(null)))
      .catch((e) => live && setError(e.message || "Couldn't load visits"));
    return () => { live = false; };
  }, [query, page]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <Card title="Visits" actions={<a className={btn} href={`/api/analytics/sessions?${query}&format=csv`}>Export sessions CSV</a>}>
      {error && <p role="alert" className="mb-3 text-small text-ink">{error}</p>}
      {open && !data?.sessions.some((s) => s.id === open) && <Journey id={open} query={query} tz={tz} onClose={() => setOpen(null)} />}
      {!data ? <p className="text-small text-ink-muted">Loading…</p> : data.sessions.length === 0 ? <p className="text-small text-ink-muted">No visits for these filters.</p> : (
        <ul>
          {data.sessions.map((s) => (
            <li key={s.id} className="border-b border-border-subtle py-3 last:border-b-0">
              <button type="button" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)} className={`flex w-full flex-wrap items-baseline justify-between gap-2 text-left ${focus}`}>
                <span className="text-small text-ink">
                  <strong>{s.recipient ? `${s.recipient} · /r/${s.slug}` : s.referrer_host ?? "Direct / unknown"}</strong>
                  <span className="text-ink-muted"> · {[s.city, s.region, s.country].filter(Boolean).join(", ") || "Location unavailable"} · {s.device}</span>
                </span>
                <span className="font-mono text-label text-ink-muted">{fmtTime(s.first_in_period, tz)} · {s.pages} pages · {fmtDuration(s.active_ms)} · {QUALITY[s.quality]}</span>
              </button>
              <div className="text-small text-ink-muted">Last recorded page on this site: {s.last_page ?? "—"} · {s.quality_reason}</div>
              {open === s.id && <Journey id={s.id} query={query} tz={tz} onClose={() => setOpen(null)} />}
            </li>
          ))}
        </ul>
      )}
      {data && data.total > data.pageSize && (
        <div className="mt-4 flex items-center gap-3">
          <button type="button" className={btn} disabled={page === 0} onClick={() => setPage(page - 1)}>← Newer</button>
          <span className="text-small text-ink-muted">Page {page + 1} of {pages} · {fmtNum(data.total)} sessions</span>
          <button type="button" className={btn} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Older →</button>
        </div>
      )}
    </Card>
  );
}

function Journey({ id, query, tz, onClose }: { id: string; query: string; tz: string; onClose: () => void }) {
  const [d, setD] = useState<{ events: { id: string; kind: string; path: string; label: string | null; outbound_host: string | null; active_ms: number; scroll_pct: number; created_at: string }[]; eventsInPeriod: number; eventsTotal: number } | null>(null);
  useEffect(() => {
    fetch(`/api/analytics/sessions/${encodeURIComponent(id)}?${query}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then(setD).catch(() => setD(null));
  }, [id, query]);
  return (
    <div className="mt-3 border border-ink bg-surface-raised p-4">
      <div className="mb-2 flex items-center justify-between"><Label>Recorded journey</Label><button type="button" className={btn} onClick={onClose}>Close</button></div>
      {!d ? <p className="text-small text-ink-muted">Loading…</p> : (
        <>
          {d.eventsInPeriod < d.eventsTotal && <p className="mb-2 text-small text-ink-muted">Showing {d.eventsInPeriod} of {d.eventsTotal} events — the rest fall outside the selected period.</p>}
          <ol className="grid gap-1">
            {d.events.map((e) => (
              <li key={e.id} className="text-small text-ink-body">
                <span className="font-mono text-label text-ink-muted">{fmtTime(e.created_at, tz)}</span>{" "}
                {e.kind === "page" ? `Viewed ${e.path} · ${fmtDuration(e.active_ms)} active · ${e.scroll_pct}% scrolled`
                  : e.kind === "outbound" ? `Clicked out to ${e.outbound_host}${e.label ? ` (${e.label})` : ""} from ${e.path}`
                  : e.kind === "section" ? `Read section ${e.label} on ${e.path} · ${fmtDuration(e.active_ms)}`
                  : `Clicked ${e.label} on ${e.path}`}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-small text-ink-muted">Only activity on this website is recorded — not where the visitor went afterwards.</p>
        </>
      )}
    </div>
  );
}

function Audience({ r }: { r: Report }) {
  const total = r.totals.visitors;
  const dim = (d: string) => r.audience.filter((a) => a.dim === d);
  const known = (d: string) => dim(d).filter((a) => a.value !== "Unknown").reduce((s, a) => s + a.n, 0);
  const t = (d: string) => <Table head={["Value", "Sessions"]} rows={dim(d).slice(0, 15).map((a) => [a.value, fmtNum(a.n)])} />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Sources">{t("source")}</Card>
      <Card title="Devices">{t("device")}</Card>
      <Card title="Countries"><p className="mb-3 text-small text-ink-muted">Country available for {known("country")} of {total} sessions.</p>{t("country")}</Card>
      <Card title="Cities"><p className="mb-3 text-small text-ink-muted">City available for {known("city")} of {total} sessions. Approximate, from the hosting network; VPNs reduce accuracy.</p>{t("city")}</Card>
      <Card title="Regions">{t("region")}</Card>
      <Card title="Traffic quality coverage">
        <Table head={["Label", "Sessions"]} rows={Object.entries(r.quality.reduce<Record<string, number>>((a, q) => ({ ...a, [q.quality]: (a[q.quality] ?? 0) + q.n }), {})).map(([k, v]) => [QUALITY[k] ?? k, fmtNum(v)])} />
        <p className="mt-3 text-small text-ink-muted">Browser verification: not configured.</p>
      </Card>
    </div>
  );
}

function Activity({ r }: { r: Report }) {
  return (
    <div className="grid gap-4">
      <Card title="Pages">
        <Table head={["Page", "Views", "Visitors", "Active time", "Avg. scroll"]} rows={r.pages.map((p) => [p.path, fmtNum(p.views), fmtNum(p.visitors), fmtDuration(p.active_ms), `${p.avg_scroll ?? 0}%`])} />
        <p className="mt-3 text-small text-ink-muted">Active time counts only while the tab is visible, focused and used in the last 30 seconds. It's an approximation, not a measure of attention.</p>
      </Card>
      <Card title="Clicks and outbound links">
        <Table head={["Action", "Clicks", "Visitors"]} rows={r.clicks.map((c) => [c.kind === "outbound" ? `Outbound → ${c.host}${c.label ? ` (${c.label})` : ""}` : c.label, fmtNum(c.clicks), fmtNum(c.visitors)])} />
        <p className="mt-3 text-small text-ink-muted">Outbound shows the clicked hostname only, not later browsing.</p>
      </Card>
      {r.sections.length > 0 && (
        <Card title="Section reading time">
          <Table head={["Section", "Page", "Views", "Active time"]} rows={r.sections.map((s) => [s.label, s.path, fmtNum(s.views), fmtDuration(s.active_ms)])} />
          <p className="mt-3 text-small text-ink-muted">A breakdown of page time — not added to the page totals.</p>
        </Card>
      )}
    </div>
  );
}
