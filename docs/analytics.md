# Site analytics and résumé links — runbook

Private, first-party analytics for sagnikdey.com plus per-application résumé links.
Google Analytics and Vercel Speed Insights are unchanged and keep running alongside.

## One-time setup (Vercel)

1. **Database:** Vercel → project → Storage → Marketplace → **Neon** → create and connect to this project
   (all environments). This adds `DATABASE_URL`.
2. **Secrets:** Vercel → Settings → Environment Variables (Production + Preview):
   - `ANALYTICS_PASSWORD`: your dashboard password, 12+ characters
   - `ANALYTICS_SECRET`: 32+ random characters (`openssl rand -base64 48`)
   - Optional: `ANALYTICS_TIMEZONE` (default `America/Chicago`), `ANALYTICS_RETENTION_DAYS` (default `90`),
     `ANALYTICS_SITE_ORIGIN` (default `https://sagnikdey.com`)
3. **Migrate:** automatic: `npm run build` applies pending migrations when `DATABASE_URL` is set (idempotent).
   Manual alternative: `vercel env pull .env.local` then `npm run db:migrate`.
4. **Recommended:** Vercel → Firewall → add a rate-limit rule for `/api/analytics/login` and `/api/analytics/collect`.
5. Merge the `analytics` branch and deploy.

Without these settings the site works normally; the collector does nothing and `/analytics` explains what is missing.

## Daily use

- Sign in at **/analytics**. Signing in also marks that browser as excluded from tracking (`an_optout` cookie).
- **Resume tab:** enter a private company label, type or generate a link name (the full URL previews live), choose
  the landing page and résumé version, then **Save link** → **Download PDF**. Open the PDF and click
  sagnikdey.com, LinkedIn and the email address once before sending it.
- **Delete link** asks for confirmation, then stops the website, LinkedIn and email links in every copy sent.
  History stays, the name is never reused, and **Restore** brings back the same link.
- **Overview / Visits / Audience / Activity:** traffic filter (default: likely humans + unknown), campaign,
  period (past N days/weeks/months, from date, inclusive date range) in your timezone. CSV export on Overview and Visits.

## What it measures, and what it doesn't

- Visitors = anonymous browser-tab sessions (not people). Active time counts only while the tab is visible,
  focused and used within the last 30 s. A résumé-link session shows that the link was used, not who used it.
- No IP addresses, user agents, typed text, query strings or email addresses are stored. Do-Not-Track and
  Global Privacy Control are honored. Location is the approximate country/region/city that Vercel supplies.
- Not measured: PDF opens, who a visitor is, anything after they leave the site. Bots that don't run JavaScript
  are absent; labels are heuristics. Turnstile browser verification is **not** configured.

## Adding a new résumé version

1. Copy the PDF to `private/resumes/resume-YYYY-MM.pdf` (keep old files: saved links point at them).
2. `shasum -a 256` it, and measure the contact text with `pdftotext -bbox -f 1 -l 1 file.pdf - | grep -E "gmail|linkedin|sagnikdey"`.
   PDF rect = `[xMin, 792 - yMax, xMax, 792 - yMin]` for a US Letter page.
3. Append an entry to `RESUME_VERSIONS` in `lib/analytics/resumes.ts`. Never edit existing entries.

## Files

- Tracker: `components/analytics-tracker.tsx` (in `app/layout.tsx`)
- APIs: `app/api/analytics/*`. Link routes: `app/r/[slug]` (+ `/linkedin`, `/email`)
- Dashboard: `app/analytics/page.tsx`, `components/analytics/*`. Server logic: `lib/analytics/*`
- Schema: `migrations/001_analytics.sql` (append new numbered files; never edit applied ones)

## Rollback

Revert the merge commit and redeploy. The data stays in Neon; drop the `an_*` tables only if you want it gone.
