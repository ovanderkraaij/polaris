#!/bin/sh
# Polaris backend container entrypoint.
#
# The deployment mounts a persistent volume at /app/data so live roadmap edits,
# the collab op-log (SQLite) and uploads survive pod restarts. That volume is
# EMPTY on first boot and shadows the image's baked-in defaults, so we seed it
# here from the read-only snapshot baked at /app/seed.
#
# `cp -n` (no-clobber) means: first boot populates the volume; later restarts
# keep whatever the running app has written (never overwrite live data); new
# default files introduced by a future image are still added.
set -e

SEED_DIR="${SEED_DIR:-/app/seed}"
DATA_DIR="${DATA_DIR:-/app/data}"

# Directories the app writes to at runtime must exist before it starts.
mkdir -p "$DATA_DIR/json/filters" "$DATA_DIR/collab" "$DATA_DIR/public" "$DATA_DIR/backup"

if [ -d "$SEED_DIR" ]; then
    # -R recursive, -n no-clobber. The trailing /. copies contents, not the dir.
    cp -Rn "$SEED_DIR/." "$DATA_DIR/" 2>/dev/null || true
fi

exec "$@"
