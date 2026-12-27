# ArchAgent Database

Local PostgreSQL 16 service managed with Docker Compose (`docker-compose.yml` + `docker-compose.dev.yml`) and `go-task`.

## Tasks

Run via root (`task db:<name>`) or inside `database/`:

```bash
task up           # Start Postgres and wait until healthy
task down         # Stop Postgres container
task restart      # Recreate/restart Postgres container
task status       # Show container status
task logs         # Tail Postgres logs
task psql         # Open psql shell as archagent
task tools        # Start optional Adminer UI on http://localhost:8080
task reset        # Stop container and wipe persistent volume
```
