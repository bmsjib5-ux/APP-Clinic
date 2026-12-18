# Clinic backend with PostgreSQL / MySQL — design

## Intent
Let every computer in the clinic share one set of data that survives
redeploys, instead of the per-browser demo data in `mock-api.js`.

## Goals
- A backend that answers the `api/<table>` REST calls `index.html` already
  makes (list with q/sort/order/limit/offset/column filters → `{rows,total}`;
  GET/POST/PUT/DELETE by id). No front-end changes needed.
- One setting, `DATABASE_URL`: `postgres://…` → PostgreSQL, `mysql://…` → MySQL.
- On start, create missing tables from `db-schema.json`; seed the same sample
  data as `mock-api.js` when the tables are empty.
- Deploy on Render: new Render Postgres (free plan) + new Node web service.

## Non-goals
- Login / user accounts, migrations of existing `data.db` rows, schema changes.

## Anti-goals
- SQL built from user input: tables and columns come only from
  `db-schema.json`; every value is a bound parameter.

## Approaches
1. **Node + Express + `pg` / `mysql2`, own small SQL layer** (picked):
   few dependencies, works with the existing schema file, both drivers well
   known.
2. Knex / an ORM: more abstraction than five flat tables need.
3. Render Postgres only, no MySQL: simpler, but the user asked for pg/my.

## Decided
- Render Postgres, free plan, created new (user's choice). Free plan expires
  after ~30 days; upgrade before real use.
- Existing static site stays as the demo; the new web service gets its own URL.
- `mock-api.js` stays: it only activates when no API answers.

## Left to the builder
- Column type mapping, sample-data module shared between server and browser,
  error messages (Thai, matching the page).
