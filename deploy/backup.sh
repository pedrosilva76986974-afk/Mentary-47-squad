#!/bin/sh
# Backup automático do Mentary: banco (pg_dump) + arquivos enviados (uploads).
# Roda dentro do serviço "backup" do docker-compose (perfil server).
# Guarda em /backups e apaga cópias com mais de BACKUP_KEEP_DAYS dias.
set -eu

KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-24}"

run_backup() {
  stamp="$(date +%Y%m%d-%H%M)"
  tmp="/backups/.mentary-$stamp"
  mkdir -p "$tmp"
  pg_dump -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$tmp/banco.dump"
  tar -czf "$tmp/uploads.tar.gz" -C /uploads .
  mv "$tmp" "/backups/mentary-$stamp"
  find /backups -maxdepth 1 -type d -name 'mentary-*' -mtime "+$KEEP_DAYS" -exec rm -rf {} +
  echo "$(date -Iseconds) backup salvo em /backups/mentary-$stamp"
}

# Espera o banco aceitar conexões antes do primeiro backup.
until pg_isready -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; do sleep 5; done

while true; do
  run_backup || echo "$(date -Iseconds) FALHA no backup" >&2
  sleep "$((INTERVAL_HOURS * 3600))"
done
