import "server-only";
import { site } from "@/content/site";

export const ANALYTICS = {
  origin: (process.env.ANALYTICS_SITE_ORIGIN || "https://sagnikdey.com").replace(/\/$/, ""),
  timezone: process.env.ANALYTICS_TIMEZONE || "America/Chicago",
  retentionDays: Number(process.env.ANALYTICS_RETENTION_DAYS || 90),
  linkedin: site.linkedin,
  email: site.email,
  linkedinHosts: ["www.linkedin.com", "linkedin.com"],
  // Allowlisted landing paths for campaign links.
  destinations: ["/", "/work/mdm", "/work/sales-analytics", "/work/sagui", "/work/carmelos"],
  reservedSlugs: ["api", "admin", "analytics", "login", "logout", "linkedin", "email", "resume", "new", "edit"],
};

export function db_configured() {
  return Boolean(process.env.DATABASE_URL);
}
