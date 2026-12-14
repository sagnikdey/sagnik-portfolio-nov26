// Applies migrations/*.sql in order, once each. Usage: DATABASE_URL=... npm run db:migrate
import fs from "node:fs";
import path from "node:path";

const url = process.env.DATABASE_URL;
if (!url && process.argv.includes("--if-configured")) {
  console.log("analytics: DATABASE_URL not set, skipping migrations");
  process.exit(0);
}
if (!url) {
  console.error("DATABASE_URL is not set. Run `vercel env pull .env.local` and `node --env-file=.env.local scripts/analytics-migrate.mjs`.");
  process.exit(1);
}
const { neon } = await import("@neondatabase/serverless");
const sql = neon(url);
await sql.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
const dir = path.join(process.cwd(), "migrations");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const applied = new Set((await sql.query("select name from schema_migrations")).map((r) => r.name));
for (const f of files) {
  if (applied.has(f)) continue;
  const text = fs.readFileSync(path.join(dir, f), "utf8");
  const statements = text.split(/;\s*$/m).map((s) => s.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean);
  await sql.transaction([...statements.map((s) => sql.query(s)), sql.query("insert into schema_migrations (name) values ($1)", [f])]);
  console.log("applied", f);
}
console.log("migrations up to date");
