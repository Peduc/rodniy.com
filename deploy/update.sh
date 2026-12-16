#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p data/releases
exec 9>data/releases/lock
flock -w 120 9
repo=ghcr.io/peduc/rodniy.com
current=data/releases/current
previous=data/releases/previous
old=$(cat "$current" 2>/dev/null || true)
backup() {
  local file="/data/chess-$(date -u +%Y%m%dT%H%M%SZ).sqlite"
  docker compose exec -T web node --import tsx scripts/backup.ts "$file"
  docker compose exec -T web node -e '
    const db=new (require("node:sqlite").DatabaseSync)(process.argv[1],{readOnly:true});
    if(db.prepare("pragma integrity_check").get().integrity_check!=="ok" ||
       !db.prepare("select 1 from games limit 1").get()) process.exit(1)' "$file"
  docker compose exec -T web find /data -maxdepth 1 -name 'chess-????????T??????Z.sqlite' -mtime +7 -delete
}
case "${1:-update}" in
  backup) backup; exit ;;
  rollback) touch data/releases/paused; next=$(cat "$previous") ;;
  update)
    [[ ! -f data/releases/paused ]] || exit 0
    docker pull "$repo:stable"
    next=$(docker image inspect --format '{{index .RepoDigests 0}}' "$repo:stable")
    ;;
  *) exit 2 ;;
esac
[[ "$next" =~ ^ghcr\.io/peduc/rodniy\.com@sha256:[0-9a-f]{64}$ ]] || exit 1
[[ "$old" != "$next" ]] || exit 0
start() {
  CHESS_IMAGE="$1" docker compose up --no-build -d --wait --wait-timeout 150 web worker &&
  docker compose exec -T web node -e '
    Promise.all(["/chess/","/chess/api/games"].map(async (p,i)=>{
      if((await fetch("http://127.0.0.1:3000"+p)).status!==[200,401][i]) process.exit(1)
    }))'
}
if [[ -n "$old" ]]; then
  export CHESS_IMAGE="$old"
  backup
fi
if ! start "$next"; then
  touch data/releases/paused
  if [[ -n "$old" ]]; then start "$old"; fi
  exit 1
fi
if [[ -n "$old" ]]; then echo "$old" > "$previous"; fi
echo "$next" > "$current.tmp"
mv "$current.tmp" "$current"
