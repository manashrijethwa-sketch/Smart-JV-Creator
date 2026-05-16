# Passbook ACE

A housing society accounting management tool for apartment complex administrators. Manage members, maintenance transactions, and journal vouchers — with an AI-powered JV generator from bank statements.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string, `SESSION_SECRET` — session signing key

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 + express-session (session-based auth)
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)
- Frontend: React + Vite + shadcn/ui + wouter + TanStack Query

## Where things live

- `lib/api-spec/openapi.yaml` — OpenAPI spec (source of truth)
- `lib/db/src/schema/` — DB schema files (users, members, transactions, journal-vouchers)
- `artifacts/api-server/src/routes/` — Express route handlers
- `artifacts/api-server/src/routes/upload.ts` — Excel bank statement upload (multer + xlsx)
- `artifacts/web/src/pages/` — Frontend pages

## Architecture decisions

- Session-based auth (express-session) with `credentials: 'include'` on all fetch calls
- Custom fetch in `lib/api-client-react/src/custom-fetch.ts` includes credentials globally
- Excel parsing is done server-side (multer + xlsx) at `/api/upload/bank-statement`
- JV prediction uses keyword matching rules in `artifacts/api-server/src/routes/journal-vouchers.ts`
- React Query configured to not retry on 401/403 so login page shows immediately

## Product

- **Login** — session-based auth (admin / admin123)
- **Dashboard** — summary stats and recent transactions
- **Members** — manage apartment members (name, flat no, phone, email, maintenance amount)
- **Transactions** — credit/debit ledger with member linkage
- **Journal Vouchers** — full JV CRUD
- **AI JV Generator** — upload Excel bank statement → auto-predict JV entries → edit → save to journal_vouchers table

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- Run codegen after any OpenAPI spec change: `pnpm --filter @workspace/api-spec run codegen`
- `bcrypt` has native build issues; use `bcryptjs` (pure JS) instead
- The `customFetch` sets `credentials: 'include'` globally — needed for session cookies through the Replit proxy

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
