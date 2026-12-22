#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="${1:-./backups}"
DATA_DIR="${2:-./data}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

sqlite3 "$DATA_DIR/zettelbox.db" ".backup '$BACKUP_DIR/zettelbox-$STAMP.db'"
tar -czf "$BACKUP_DIR/zettelbox-full-$STAMP.tar.gz" -C "$BACKUP_DIR" "zettelbox-$STAMP.db" -C "$(realpath "$DATA_DIR")" assets
rm -f "$BACKUP_DIR/zettelbox-$STAMP.db"
find "$BACKUP_DIR" -name "zettelbox-full-*.tar.gz" -mtime +14 -delete
echo "Backup complete: $BACKUP_DIR/zettelbox-full-$STAMP.tar.gz"
