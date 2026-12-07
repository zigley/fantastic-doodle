# @mrd/db

Drizzle schema plus a hand-written SQL migrator. Timescale hypertables are created in SQL, not by drizzle-kit.

```bash
pnpm db:migrate
```

Do not use `drizzle-kit push` against a shared database.
