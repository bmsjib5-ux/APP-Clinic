# Clinic DB Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Node backend that serves the clinic page and answers `api/<table>` from PostgreSQL or MySQL, with a local PostgreSQL on localhost for development.

**Architecture:** Express app; `DATABASE_URL` picks the driver (`postgres://` → `pg`, `mysql://` → `mysql2`). Tables/columns come only from `db-schema.json`; all values are bound parameters. Local DB = `embedded-postgres` (PG 18.7) on 127.0.0.1:5433, data in `.pgdata/`.

**Tech Stack:** Node 24, express, pg, mysql2, embedded-postgres (dev), node:test.

**Spec:** `docs/superpowers/specs/2026-12-18-db-backend-design.md`
(Change after spec: user chose a localhost database instead of Render Postgres, because the workspace already has its one free Render Postgres. Render deploy is out of scope for now.)

## Global Constraints
- API shape stays exactly what `index.html` calls: list → `{rows,total}`; GET/PUT by id → row; POST → created row; DELETE → `{ok:true}`; errors → `{error:"<Thai message>"}`.
- Dates/datetimes are returned as `YYYY-MM-DD` / `YYYY-MM-DD HH:MM:SS` strings; numbers as JS numbers; bool as true/false.
- Never serve `data.db`, `.env`, `.pgdata/`, `server/`, `node_modules/` over HTTP.
- Local DB binds 127.0.0.1 only; its password is generated on first run and written to `.env` (gitignored).

## Review Focus
1. Unknown table / column / sort name in the URL → 404/400, never SQL.
2. Deleting a patient who has visits → 409 with a Thai message, not a 500.
3. Empty string sent for a number/date field → stored as NULL.
4. `q` with `%` or `_` → matched literally.
5. MySQL returns TINYINT 0/1 for bools → converted to true/false.

---

### Task 1: Shared sample data
**Files:** Create `sample-data.js` (UMD: `window.ClinicSampleData` / `module.exports`), modify `mock-api.js` to use it, `index.html` loads it first.
**Produces:** `buildSampleData(now?: Date) -> {patients, medicines, visits, prescriptions, payments}`.
- [ ] Move `seed()` out of `mock-api.js`; verify demo page still shows 10 patients.

### Task 2: Schema + SQL layer
**Files:** Create `server/schema.js`, `server/db.js`, `server/repo.js`; test `test/repo.test.js`.
**Produces:** `loadSchema() -> Map<table,{columns}>`; `connect(url) -> {dialect, query(sql, params) -> rows, close()}` (`?` placeholders, rewritten to `$n` for pg); `ensureTables(db, schema)`; `seedIfEmpty(db, schema, data)`; `list(db, table, params)`, `get`, `create`, `update`, `remove`.
- [ ] Tests (against local PG): list filter by `status`, `q` search, sort/limit/offset + total, create→get round trip with bool/number types, update merges, delete FK-blocked → error code `IN_USE`, unknown table/column rejected, `q='%'` literal.
- [ ] Run `npm test` → all pass. Commit.

### Task 3: HTTP server + local DB scripts
**Files:** Create `server.js`, `scripts/local-db.js`, `package.json`, `.env.example`; modify `.gitignore`.
**Produces:** `npm run db` (start local PG, write `.env`), `npm start` (server on PORT=3000), `npm run dev` (both).
- [ ] curl checks: `GET /api/patients?limit=1` → JSON with total 10; `GET /data.db` → 404.
- [ ] Browser: page has no demo badge, data comes from DB, add a patient → survives server restart. Commit, push.
