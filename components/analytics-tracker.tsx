"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/*
 * First-party, cookieless tracker. Anonymous tab session in sessionStorage; no IP, user agent,
 * typed text or query strings are sent. Honors DNT/GPC and the owner opt-out cookie.
 */
const ENDPOINT = "/api/analytics/collect";
const SKIP = /^\/(analytics|r\/|api\/)/;
const IDLE_CAP = 30_000;
const HEARTBEAT = 15_000;
const SESSION_TIMEOUT = 30 * 60_000;

type Ev = Record<string, unknown> & { id: string; kind: string; path: string };

function rid() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}
function store(): Storage | null {
  try {
    const s = window.sessionStorage;
    s.setItem("an_t", "1");
    return s;
  } catch {
    return null;
  }
}
function suppressed() {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  return n.doNotTrack === "1" || n.globalPrivacyControl === true || document.cookie.includes("an_optout=1");
}

export function AnalyticsTracker() {
  const pathname = usePathname();
  const t = useRef<ReturnType<typeof createTracker> | null>(null);

  useEffect(() => {
    if (suppressed()) return;
    const start = () => {
      t.current = createTracker();
      t.current.page(location.pathname);
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const h = idle ? idle(start, { timeout: 3000 }) : window.setTimeout(start, 1200);
    return () => {
      if (!idle) clearTimeout(h);
      t.current?.destroy();
      t.current = null;
    };
  }, []);

  useEffect(() => {
    t.current?.page(pathname);
  }, [pathname]);

  return null;
}

function createTracker() {
  const ss = store();
  const mem: Record<string, string> = {};
  const get = (k: string) => (ss ? ss.getItem(k) : mem[k] ?? null);
  const set = (k: string, v: string) => (ss ? ss.setItem(k, v) : (mem[k] = v));
  const del = (k: string) => (ss ? ss.removeItem(k) : delete mem[k]);

  // Campaign handoff from /r/:slug, removed from the address bar after capture.
  const url = new URL(location.href);
  const fromUrl = url.searchParams.get("c");
  if (fromUrl !== null) {
    url.searchParams.delete("c");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  }
  const validSlug = fromUrl && /^[a-z][a-z0-9-]{2,31}$/.test(fromUrl) ? fromUrl : null;

  let sid = get("an_sid");
  const last = Number(get("an_last") || 0);
  if (!sid || Date.now() - last > SESSION_TIMEOUT || (validSlug && validSlug !== get("an_c"))) {
    sid = rid();
    set("an_sid", sid);
    if (validSlug) set("an_c", validSlug);
    else if (!get("an_c")) del("an_c");
    let ref: string | null = null;
    try {
      const r = document.referrer ? new URL(document.referrer).hostname : null;
      ref = r && r !== location.hostname ? r : null;
    } catch {}
    if (ref) set("an_ref", ref);
    else del("an_ref");
  }
  const touch = () => set("an_last", String(Date.now()));
  touch();

  let interacted = false;
  let current: { id: string; path: string; active: number; scroll: number; sent: number } | null = null;
  let checkpoint = performance.now();
  let lastActivity = performance.now(); // initial view gets the same bounded grace period
  let visible = document.visibilityState === "visible";
  let focused = document.hasFocus();
  const queue: Ev[] = [];

  const tick = () => {
    const now = performance.now();
    if (current && visible && focused) {
      const end = Math.min(now, lastActivity + IDLE_CAP);
      current.active += Math.max(0, end - checkpoint);
    }
    checkpoint = now;
  };

  const maybeRotate = () => {
    if (Date.now() - Number(get("an_last") || 0) > SESSION_TIMEOUT) {
      sid = rid();
      set("an_sid", sid);
      if (current) current = { ...current, id: rid(), active: 0, sent: 0 };
    }
  };

  const snapshot = () => {
    if (!current) return;
    queue.push({ id: current.id, kind: "page", path: current.path, activeMs: Math.round(current.active), scrollPercent: current.scroll });
    current.sent = current.active;
  };

  const flush = (beacon = false) => {
    if (!queue.length || suppressed()) {
      queue.length = 0;
      return;
    }
    // Coalesce: keep only the latest snapshot per event id.
    const byId = new Map<string, Ev>();
    for (const e of queue) byId.set(e.id, e);
    queue.length = 0;
    const events = Array.from(byId.values()).slice(-50);
    const body = JSON.stringify({
      version: 1,
      sessionId: sid,
      campaign: get("an_c"),
      referrer: get("an_ref"),
      interacted,
      automation: (navigator as Navigator & { webdriver?: boolean }).webdriver === true,
      events,
    });
    if (body.length > 16_000) return;
    const blob = new Blob([body], { type: "application/json" });
    if (beacon && navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, blob)) return;
    fetch(ENDPOINT, { method: "POST", body: blob, keepalive: true, credentials: "same-origin" }).catch(() => {});
  };

  const activity = () => {
    maybeRotate();
    tick();
    lastActivity = performance.now();
    interacted = true;
    touch();
  };

  let scrollTimer = 0;
  const onScroll = () => {
    if (scrollTimer) return;
    scrollTimer = window.setTimeout(() => {
      scrollTimer = 0;
      activity();
      if (current) {
        const h = document.documentElement.scrollHeight - innerHeight;
        current.scroll = Math.max(current.scroll, h > 0 ? Math.min(100, Math.round((scrollY / h) * 100)) : 100);
      }
    }, 500);
  };

  const onClick = (ev: MouseEvent) => {
    const el = (ev.target as Element | null)?.closest?.("a[href], [data-analytics]");
    if (!el || !current) return;
    activity();
    const named = el.getAttribute("data-analytics");
    const href = el.getAttribute("href");
    if (href && !named) {
      if (href.startsWith("mailto:")) queue.push({ id: rid(), kind: "click", path: current.path, label: "email-link" });
      else if (/\.pdf($|\?)/i.test(href)) queue.push({ id: rid(), kind: "click", path: current.path, label: "resume-download" });
      else {
        try {
          const u = new URL(href, location.href);
          if (u.host !== location.host) queue.push({ id: rid(), kind: "outbound", path: current.path, host: u.hostname.toLowerCase(), label: u.hostname.includes("linkedin") ? "linkedin" : undefined });
        } catch {}
      }
    } else if (named && /^[a-z0-9][a-z0-9:_-]{0,47}$/.test(named)) {
      queue.push({ id: rid(), kind: "click", path: current.path, label: named });
    }
    flush();
  };

  const onVisibility = () => {
    tick();
    visible = document.visibilityState === "visible";
    if (!visible) {
      snapshot();
      flush(true);
    } else {
      maybeRotate();
      checkpoint = performance.now();
      lastActivity = performance.now();
    }
  };
  const onFocus = () => {
    tick();
    focused = true;
    checkpoint = performance.now();
  };
  const onBlur = () => {
    tick();
    focused = false;
  };
  const onPageHide = () => {
    tick();
    snapshot();
    flush(true);
  };
  const onPageShow = (e: PageTransitionEvent) => {
    if (!e.persisted) return;
    visible = true;
    focused = document.hasFocus();
    checkpoint = performance.now(); // a restored page is not credited for time spent in the cache
    maybeRotate();
  };

  const opts = { passive: true, capture: true } as const;
  addEventListener("pointerdown", activity, opts);
  addEventListener("keydown", activity, opts);
  addEventListener("scroll", onScroll, opts);
  document.addEventListener("click", onClick, true);
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("focus", onFocus);
  addEventListener("blur", onBlur);
  addEventListener("pagehide", onPageHide);
  addEventListener("pageshow", onPageShow);

  const timer = window.setInterval(() => {
    if (!visible) return;
    tick();
    if (current && current.active - current.sent >= 1000) {
      snapshot();
      flush();
    }
  }, HEARTBEAT);

  return {
    page(path: string) {
      if (current && current.path === path) return;
      tick();
      if (current) snapshot();
      if (SKIP.test(path)) {
        current = null;
        flush();
        return;
      }
      maybeRotate();
      current = { id: rid(), path, active: 0, scroll: 0, sent: 0 };
      checkpoint = performance.now();
      lastActivity = performance.now();
      touch();
      snapshot();
      flush();
    },
    destroy() {
      tick();
      snapshot();
      flush(true);
      clearInterval(timer);
      removeEventListener("pointerdown", activity, opts);
      removeEventListener("keydown", activity, opts);
      removeEventListener("scroll", onScroll, opts);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("visibilitychange", onVisibility);
      removeEventListener("focus", onFocus);
      removeEventListener("blur", onBlur);
      removeEventListener("pagehide", onPageHide);
      removeEventListener("pageshow", onPageShow);
    },
  };
}
