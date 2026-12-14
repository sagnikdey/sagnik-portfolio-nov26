import { Suspense } from "react";
import type { Metadata } from "next";
import { isOwner } from "@/lib/analytics/auth";
import { ANALYTICS } from "@/lib/analytics/config";
import { Dashboard } from "@/components/analytics/dashboard";

export const metadata: Metadata = { title: "Analytics · Sagnik Dey", robots: { index: false, follow: false } };

export default function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<div className="container-page py-12 text-small text-ink-muted">Loading…</div>}>
      <Gate searchParams={searchParams} />
    </Suspense>
  );
}

async function Gate({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (await isOwner()) return <Dashboard tz={ANALYTICS.timezone} />;
  const sp = await searchParams;
  const configured = Boolean(process.env.ANALYTICS_PASSWORD && process.env.ANALYTICS_SECRET && process.env.DATABASE_URL);
  return (
    <div className="container-page py-16">
      <div className="mx-auto max-w-md border border-ink bg-surface p-6">
        <h1 className="text-title font-medium text-ink">Analytics sign-in</h1>
        {!configured && <p className="mt-3 text-small text-ink-body">Analytics isn't configured on this deployment yet. Set DATABASE_URL, ANALYTICS_PASSWORD and ANALYTICS_SECRET.</p>}
        <form action="/api/analytics/login" method="post" className="mt-6 grid gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-mono text-label uppercase text-ink-muted">Password</span>
            <input name="password" type="password" autoComplete="current-password" required className="border border-ink bg-surface px-3 py-2 text-small text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
          </label>
          {sp.error === "1" && <p role="alert" className="text-small text-ink">That password didn't work.</p>}
          <button type="submit" className="bg-accent px-6 py-3 font-medium text-on-accent hover:text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">Sign in</button>
        </form>
      </div>
    </div>
  );
}
