# Database section in settings — short design

**Intent:** See which database the clinic runs on and, at the server machine,
change the connection without editing `.env` by hand.

**Goals:** Status for everyone (type, host, port, database, user, version,
connected, row counts; never the password). Editing only from the machine
running the server: type, host, port, database, user, password (blank = keep
current), "test connection" required before save; save writes DATABASE_URL to
`.env` and switches live, creating tables if missing; optional sample data
for an empty database (off by default).

**Anti-goals:** Password in any response or log; a page on another site (or
another computer) changing the connection.

**Approaches:** (1) live switch inside the running server (picked: no restart,
immediate feedback). (2) write `.env` and ask for a restart: simpler, but a
wrong value means a server that will not start. (3) status only: safe, does
not meet the ask.

**Decided:** Edit routes require a loopback client address, a localhost Host
header (blocks DNS rebinding) and a JSON body (forces CORS preflight).
Connect timeout 5 s. Old pool closes only after the new one is ready.
