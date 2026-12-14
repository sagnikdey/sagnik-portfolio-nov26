"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Card, Label, field, btn, btnPrimary, focus, fmtTime } from "./ui";

type Campaign = { id: string; slug: string; label: string; role: string | null; destination: string; resume_version: string; created_at: string; deleted_at: string | null; sessions: number; last_seen: string | null };
type Data = { origin: string; retentionDays: number; destinations: string[]; resumes: { id: string; label: string }[]; currentResume: string; campaigns: Campaign[] };

const WORDS = ["grid", "paper", "studio", "shape", "frame", "signal", "atlas", "north", "field", "canvas", "pixel", "orbit"];
const normalize = (s: string) => s.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
const SLUG_RE = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9])){2,31}$/;
const generate = () => {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return `${WORDS[a[0] % WORDS.length]}-${(a[1] % 900) + 100}`;
};

export function ResumePanel({ tz }: { tz: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ slug: "", label: "", role: "", destination: "/", resume: "" });
  const [fieldError, setFieldError] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Campaign | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/analytics/campaigns", { cache: "no-store" });
      if (!r.ok) throw new Error(`Couldn't load links (${r.status})`);
      const d: Data = await r.json();
      setData(d);
      setForm((f) => (f.resume ? f : { ...f, resume: d.currentResume }));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const slug = normalize(form.slug);
  const localProblem = form.slug && !SLUG_RE.test(slug) ? "Use 3–32 lowercase letters, digits and single hyphens, starting with a letter." : null;
  const preview = data ? `${data.origin}/r/${slug || "your-link-name"}` : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (localProblem || !slug) return setFieldError({ field: "slug", message: localProblem ?? "Choose a link name." });
    setSaving(true);
    setFieldError(null);
    try {
      const r = await fetch("/api/analytics/campaigns", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, slug }) });
      const d = await r.json();
      if (!r.ok) return setFieldError({ field: d.field, message: d.error || "Couldn't save the link." });
      setCreated(d.url);
      setForm((f) => ({ ...f, slug: "", label: "", role: "" }));
      await load();
    } catch {
      setFieldError({ message: "Network error — nothing was saved." });
    } finally {
      setSaving(false);
    }
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt("Copy this link", url);
    }
  };

  const openConfirm = (c: Campaign) => {
    returnFocus.current = document.activeElement as HTMLElement;
    setConfirm(c);
    requestAnimationFrame(() => dialog.current?.showModal());
  };
  const closeConfirm = () => {
    dialog.current?.close();
    setConfirm(null);
    returnFocus.current?.focus();
  };
  const doDelete = async () => {
    if (!confirm) return;
    const r = await fetch(`/api/analytics/campaigns/${confirm.id}`, { method: "DELETE" });
    if (!r.ok) setError("Couldn't deactivate the link.");
    closeConfirm();
    await load();
  };
  const restore = async (c: Campaign) => {
    await fetch(`/api/analytics/campaigns/${c.id}/restore`, { method: "POST" });
    await load();
  };

  const active = data?.campaigns.filter((c) => !c.deleted_at) ?? [];
  const deleted = data?.campaigns.filter((c) => c.deleted_at) ?? [];
  const errFor = (f: string) => (fieldError?.field === f ? fieldError.message : null);

  return (
    <div className="grid gap-4">
      {error && <p role="alert" className="border border-ink bg-surface p-4 text-small text-ink">{error}</p>}
      <Card title="Create a résumé link">
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" noValidate>
          <label className="flex flex-col gap-1">
            <Label>Company or recipient (private)</Label>
            <input className={field} value={form.label} maxLength={120} required aria-invalid={!!errFor("label")} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="e.g. Acme — Design Lead" />
            {errFor("label") && <span className="text-small text-ink">{errFor("label")}</span>}
          </label>
          <label className="flex flex-col gap-1">
            <Label>Role or note (private, optional)</Label>
            <input className={field} value={form.role} maxLength={120} onChange={(e) => setForm({ ...form, role: e.target.value })} />
          </label>
          <div className="flex flex-col gap-1 md:col-span-2">
            <label htmlFor="an-slug"><Label>Link name (public)</Label></label>
            <div className="flex flex-wrap gap-2">
              <input id="an-slug" className={`${field} min-w-0 flex-1`} value={form.slug} maxLength={40} aria-invalid={!!(localProblem || errFor("slug"))} aria-describedby="an-slug-preview"
                onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="design-42" autoComplete="off" />
              <button type="button" className={btn} onClick={() => setForm({ ...form, slug: generate() })}>Generate name</button>
            </div>
            <p id="an-slug-preview" className="font-mono text-label break-all text-ink-muted">{preview}</p>
            {(localProblem || errFor("slug")) && <span className="text-small text-ink">{localProblem || errFor("slug")}</span>}
            <span className="text-small text-ink-muted">Anyone who inspects the PDF can see this name, so keep company details in the private label.</span>
          </div>
          <label className="flex flex-col gap-1">
            <Label>Lands on</Label>
            <select className={field} value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })}>
              {data?.destinations.map((d) => <option key={d} value={d}>{d === "/" ? "Home" : d}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <Label>Résumé version</Label>
            <select className={field} value={form.resume} onChange={(e) => setForm({ ...form, resume: e.target.value })}>
              {data?.resumes.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-3 md:col-span-2">
            <button type="submit" className={btnPrimary} disabled={saving || !data}>{saving ? "Saving…" : "Save link"}</button>
            {fieldError && !fieldError.field && <span role="alert" className="text-small text-ink">{fieldError.message}</span>}
            {created && <span role="status" className="text-small text-ink-body">Saved: <span className="font-mono">{created}</span> — download its PDF below.</span>}
          </div>
        </form>
      </Card>

      <Card title="Your résumé links">
        <p className="mb-4 text-small text-ink-muted">Attributed sessions over the last {data?.retentionDays ?? 90} days, likely human + unknown traffic. A session is one browser tab, not a verified person or employee.</p>
        {!data ? <p className="text-small text-ink-muted">Loading…</p> : active.length === 0 ? <p className="text-small text-ink-muted">No active links yet.</p> : (
          <ul>
            {active.map((c) => {
              const url = `${data.origin}/r/${c.slug}`;
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle py-4 last:border-b-0">
                  <div className="min-w-0">
                    <div className="font-medium text-ink">{c.label}{c.role ? <span className="text-ink-muted"> · {c.role}</span> : null}</div>
                    <div className="font-mono text-label break-all text-ink-muted">{url}</div>
                    <div className="text-small text-ink-muted">{c.sessions} sessions · created {fmtTime(c.created_at, tz, false)}{c.last_seen ? ` · last activity ${fmtTime(c.last_seen, tz)}` : ""}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btn} onClick={() => copy(url)}>{copied === url ? "Copied" : "Copy link"}</button>
                    <a className={btn} href={`/api/analytics/campaigns/${c.id}/pdf`} download>Download PDF</a>
                    <button type="button" className={btn} onClick={() => openConfirm(c)}>Delete link</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {deleted.length > 0 && (
          <details className="mt-4">
            <summary className={`cursor-pointer text-small text-ink ${focus}`}>Deactivated links ({deleted.length})</summary>
            <ul className="mt-2">
              {deleted.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle py-3 last:border-b-0">
                  <span className="text-small text-ink-muted">{c.label} · /r/{c.slug} · deactivated {fmtTime(c.deleted_at!, tz)} · name stays reserved</span>
                  <button type="button" className={btn} onClick={() => restore(c)}>Restore</button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <dialog ref={dialog} aria-labelledby="an-del-title" onCancel={(e) => { e.preventDefault(); closeConfirm(); }} className="m-auto max-w-lg border border-ink bg-surface p-6 text-ink backdrop:bg-ink/40">
        {confirm && data && (
          <>
            <h3 id="an-del-title" className="text-lead font-medium">Deactivate this link?</h3>
            <p className="mt-2 font-mono text-label break-all">{data.origin}/r/{confirm.slug}</p>
            <p className="mt-3 text-small text-ink-body">The website, LinkedIn and email links in every PDF already sent with this name will stop working, and no new visits will be attributed. Past history stays in your reports, and the name stays reserved.</p>
            <div className="mt-6 flex gap-3">
              <button type="button" className={btn} autoFocus onClick={closeConfirm}>Cancel</button>
              <button type="button" className={btnPrimary} onClick={doDelete}>Deactivate link</button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
