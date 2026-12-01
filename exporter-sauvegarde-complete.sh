#!/usr/bin/env bash
# Survival backup of the project itself (code + relief/offline map tiles already downloaded) into a single
# archive, to keep on a USB key or an external drive, away from the server. Goal: if GitHub and internet
# disappear (a long, total outage), someone with only this archive should be able to get the map running again
# without depending on any online service. See the wiki, "Working without internet" page, "Survival backup of
# the project itself" section.
#
# Does not replace the "Full backup" built into the admin interface (Management > Backup): that one holds the
# accounts, settings, teams, messages... and assumes internet stays available afterwards to re-download the
# relief and rebuild the image. This script covers exactly what the other one leaves out.
#
# Usage:
#   ./exporter-sauvegarde-complete.sh [options]
#
# Options:
#   --donnees FOLDER        Map's data folder (the container's /data), if directly reachable on this machine
#                           (bind mount). Default: read from the running Docker container (--conteneur).
#   --conteneur NAME        Name of the map's Docker container (default: read from docker-compose.yml).
#   --sans-relief           Do not include the relief or the offline map tiles (source code only).
#   --avec-image-docker     Also include the already-built Docker image (docker save), for the architecture of
#                           this machine only (amd64 OR arm64, not both). A large file (several hundred MB):
#                           only turn this on if a genuinely 100% offline restart, without even rebuilding the
#                           image, is the scenario you are worried about.
#   --ref REFERENCE         Git reference to export (default: HEAD, the folder's current state).
#   --sortie FOLDER         Folder to write the archive into (default: current folder).
#   -h, --help              This help.
#
# The produced archive can be read back without this script: it is a plain tar.gz (tar -tzf, tar -xzf).

# Re-launches itself under bash if run with "sh script.sh" or another shell (needs arrays and [[ ]])
if [ -z "${BASH_VERSION:-}" ]; then
  command -v bash >/dev/null 2>&1 || { echo "bash is required for this script (not found)" >&2; exit 1; }
  exec bash "$0" "$@"
fi
set -euo pipefail

info() { printf '\033[1;36m▶ %s\033[0m\n' "$*"; }
ok() { printf '\033[1;32m✔ %s\033[0m\n' "$*"; }
attention() { printf '\033[1;33m⚠ %s\033[0m\n' "$*"; }
erreur() { printf '\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

aide() {
  sed -n '2,29p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

DEPOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DEPOT"

REF="HEAD"
DOSSIER_SORTIE="$PWD"
DOSSIER_DONNEES=""
CONTENEUR=""
AVEC_RELIEF=1
AVEC_IMAGE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --donnees) DOSSIER_DONNEES="${2:-}"; [ -n "$DOSSIER_DONNEES" ] || erreur "--donnees needs a folder"; shift 2 ;;
    --conteneur) CONTENEUR="${2:-}"; [ -n "$CONTENEUR" ] || erreur "--conteneur needs a name"; shift 2 ;;
    --sans-relief) AVEC_RELIEF=0; shift ;;
    --avec-image-docker) AVEC_IMAGE=1; shift ;;
    --ref) REF="${2:-}"; [ -n "$REF" ] || erreur "--ref needs a git reference"; shift 2 ;;
    --sortie) DOSSIER_SORTIE="${2:-}"; [ -n "$DOSSIER_SORTIE" ] || erreur "--sortie needs a folder"; shift 2 ;;
    -h|--help) aide; exit 0 ;;
    *) erreur "Unknown option: $1 (--help for help)" ;;
  esac
done

command -v git >/dev/null 2>&1 || erreur "git is required"
command -v tar >/dev/null 2>&1 || erreur "tar is required"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || erreur "$DEPOT is not a git repository (this script must stay inside the cloned repository)"
git rev-parse --verify "$REF" >/dev/null 2>&1 || erreur "unknown git reference: $REF"

NOM_PROJET="$(grep -m1 '"name"' carte-live/package.json | sed -E 's/.*: *"([^"]+)".*/\1/')"
[ -n "$NOM_PROJET" ] || NOM_PROJET="$(basename "$DEPOT")"
DATE="$(date +%Y-%m-%d)"
COMMIT="$(git rev-parse --short "$REF")"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

info "Exporting the source code (git archive, $REF -> $COMMIT)…"
git archive --format=tar.gz --output="$TMP/code-source.tar.gz" "$REF" || erreur "git archive failed"
ok "Source code: $(du -h "$TMP/code-source.tar.gz" | cut -f1)"

# Pattern for relief and high-point files (see src/relief.js, src/fonds.js, and the RE_FICHIER_PAQUET list in
# src/server.js: same naming convention, with or without a region/zone suffix). The offline map tiles (PMTiles)
# are a whole folder (fonds/) rather than a name pattern.
MOTIF_RELIEF='^(mnt|sommets-osm|acces-sommets|realisme)(-[0-9A-Za-z]+)?\.(bin|json)$|^communes-sommets\.json$|^relief-monde-[0-9]+m(\.reprise)?\.(bin|json)$|^relief-public\.json$'

copier_relief_depuis_dossier() {
  local src="$1" dst="$2" trouve=0 f b
  mkdir -p "$dst"
  for f in "$src"/*; do
    [ -f "$f" ] || continue
    b="$(basename "$f")"
    if [[ "$b" =~ $MOTIF_RELIEF ]]; then cp -p "$f" "$dst/$b"; trouve=1; fi
  done
  if [ -d "$src/fonds" ]; then cp -rp "$src/fonds" "$dst/fonds"; trouve=1; fi
  [ "$trouve" = 1 ]
}

copier_relief_depuis_conteneur() {
  local c="$1" dst="$2" trouve=0 liste b
  mkdir -p "$dst"
  liste="$(docker exec "$c" sh -c 'cd /data 2>/dev/null && ls -1' 2>/dev/null || true)"
  while IFS= read -r b; do
    [ -n "$b" ] || continue
    if [[ "$b" =~ $MOTIF_RELIEF ]]; then
      docker cp "$c:/data/$b" "$dst/$b" >/dev/null 2>&1 && trouve=1
    fi
  done <<< "$liste"
  if docker exec "$c" sh -c '[ -d /data/fonds ]' >/dev/null 2>&1; then
    docker cp "$c:/data/fonds" "$dst/fonds" >/dev/null 2>&1 && trouve=1
  fi
  [ "$trouve" = 1 ]
}

# Main container's name: the first "container_name" in the repository's docker-compose.yml (the map's own
# service is always listed first), unless --conteneur was given
conteneur_par_defaut() {
  [ -f docker-compose.yml ] || return 1
  grep -m1 'container_name:' docker-compose.yml | awk '{print $2}'
}

if [ "$AVEC_RELIEF" = 1 ]; then
  info "Looking for relief and offline map tiles already downloaded…"
  RELIEF_TROUVE=0
  if [ -n "$DOSSIER_DONNEES" ]; then
    [ -d "$DOSSIER_DONNEES" ] || erreur "--donnees $DOSSIER_DONNEES: folder not found"
    copier_relief_depuis_dossier "$DOSSIER_DONNEES" "$TMP/relief-et-fonds" && RELIEF_TROUVE=1
  elif command -v docker >/dev/null 2>&1; then
    [ -n "$CONTENEUR" ] || CONTENEUR="$(conteneur_par_defaut || true)"
    if [ -n "$CONTENEUR" ] && docker inspect "$CONTENEUR" >/dev/null 2>&1; then
      copier_relief_depuis_conteneur "$CONTENEUR" "$TMP/relief-et-fonds" && RELIEF_TROUVE=1
    fi
  fi
  if [ "$RELIEF_TROUVE" = 1 ]; then
    ok "Relief and offline map tiles: $(du -sh "$TMP/relief-et-fonds" | cut -f1)"
  else
    attention "No relief or offline map tiles found (not downloaded yet, or folder/container not found: see --donnees and --conteneur). The archive will contain the source code only."
  fi
fi

if [ "$AVEC_IMAGE" = 1 ]; then
  command -v docker >/dev/null 2>&1 || erreur "--avec-image-docker needs Docker on this machine"
  [ -n "$CONTENEUR" ] || CONTENEUR="$(conteneur_par_defaut || true)"
  IMAGE="$(docker inspect "$CONTENEUR" --format '{{.Config.Image}}' 2>/dev/null || true)"
  [ -n "$IMAGE" ] || IMAGE="$(grep -m1 'image:' docker-compose.yml 2>/dev/null | awk '{print $2}')"
  [ -n "$IMAGE" ] || erreur "Docker image not found (container stopped and no 'image:' line in docker-compose.yml)"
  info "Exporting the Docker image $IMAGE (this machine's architecture only: $(uname -m))…"
  docker image inspect "$IMAGE" >/dev/null 2>&1 || erreur "image $IMAGE not found locally (docker pull $IMAGE while you still have internet, then run this script again)"
  docker save "$IMAGE" | gzip -1 > "$TMP/image-docker.tar.gz"
  ok "Docker image: $(du -h "$TMP/image-docker.tar.gz" | cut -f1)"
fi

cat > "$TMP/READ-ME.txt" <<EOF
SURVIVAL BACKUP -- $NOM_PROJET
Made on $DATE from commit $COMMIT.

If you are reading this file, GitHub (or internet in general) is unreachable and the map needs to be brought
back up from this one archive alone.

Contents:
- code-source.tar.gz   the project's code, at the state it was in when this backup was made (git archive)
- relief-et-fonds/     IGN/Copernicus relief, high points and offline map tiles already downloaded, if any
                       existed (missing if the map had not downloaded anything yet, or with --sans-relief)
- image-docker.tar.gz  (if present) the already-built Docker image, for a single machine architecture
- this file

NOT in this archive: accounts, settings, teams, messages and other data entered into the map. Keep, separately,
a copy of the "Full backup" from the admin interface (Management > Backup) for that -- it becomes usable again
once the map is reinstalled thanks to this archive.

Offline reinstall, step by step
--------------------------------
1. You need a 64-bit Linux computer (or a NAS) with Docker already installed. Reinstalling Docker itself
   without internet is out of scope for this archive (Docker's own official installer needs internet): keep an
   offline Docker package separately if this risk worries you in particular.
2. Unpack the source code:
     mkdir -p live-mesh-map-restored && cd live-mesh-map-restored
     tar -xzf /path/to/code-source.tar.gz
3. Docker image:
   - If image-docker.tar.gz is present: docker load -i /path/to/image-docker.tar.gz, then check with
     "docker images" that docker-compose.yml points to that exact image (same name, same tag).
   - Otherwise: rebuild the image (docker compose build, or replace "image:" with "build: ." in
     docker-compose.yml). This step downloads dependencies (npm, Go): it needs internet. Only an already
     loaded image (docker load) allows a genuinely 100% offline restart.
4. Start it once to create the data volume: docker compose up -d
5. If there is a relief-et-fonds/ folder: copy its contents into the map's data volume, for example:
     docker cp relief-et-fonds/. <container-name>:/data/
   then restart: docker compose restart <container-name>
6. Open http://MACHINE_IP:8095: the setup wizard creates the administrator account. If you kept a "Full
   backup" (accounts, settings…) separately, offer it to that wizard, or restore it from Management > Backup
   once logged in.

Full documentation (inside code-source.tar.gz, wiki/ folder): "Working without internet" page.
EOF

mkdir -p "$DOSSIER_SORTIE"
ARCHIVE="$DOSSIER_SORTIE/sauvegarde-survie-${NOM_PROJET}-${DATE}.tar.gz"
tar -czf "$ARCHIVE" -C "$TMP" .
NB="$(tar -tzf "$ARCHIVE" | wc -l)"
[ "$NB" -gt 0 ] || erreur "the produced archive is empty"

ok "Archive ready: $ARCHIVE ($(du -h "$ARCHIVE" | cut -f1), $NB files)"
info "Keep it on a USB key or an external drive, away from the server (not only on the computer hosting the map)."
