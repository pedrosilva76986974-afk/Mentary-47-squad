#!/bin/sh
# Restaura um backup feito por deploy/backup.sh.
# Uso (na pasta do projeto, com o app parado):
#   docker compose --profile app stop app
#   sh deploy/restaurar-backup.sh backups/mentary-20261211-0300
#   docker compose --profile app start app
# ATENÇÃO: substitui o banco e os uploads atuais pelos do backup.
set -eu
dir="${1:?Informe a pasta do backup, ex.: backups/mentary-20261211-0300}"
[ -f "$dir/banco.dump" ] || { echo "Não achei $dir/banco.dump" >&2; exit 1; }

docker exec -i mentary-postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$dir/banco.dump"
# --volumes-from usa o mesmo volume de uploads do container do app (parado serve).
docker run --rm --volumes-from mentary-app -v "$(cd "$dir" && pwd)":/b:ro alpine \
  sh -c 'cd /app/src/backend/uploads && find . -mindepth 1 -delete && tar -xzf /b/uploads.tar.gz -C .'
echo "Backup $dir restaurado."
