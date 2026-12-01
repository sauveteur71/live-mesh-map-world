#!/bin/sh
# Generates bloc-a-coller-firstrun.sh from premier-demarrage.sh and premier-demarrage.service, so the wiki
# and the repository stay in sync (maintenance tool, not shipped to the end user).
set -eu
cd "$(dirname "$0")"
{
  echo '# --- Live mesh map: automatic install (paste into firstrun.sh, see the wiki) ---'
  echo '# Insert this BEFORE the last lines of firstrun.sh (rm -f .../firstrun.sh then exit 0).'
  echo 'mkdir -p /usr/local/sbin'
  echo "cat > /usr/local/sbin/carte-live-premier-demarrage.sh <<'BLOC_SCRIPT_CARTE_LIVE'"
  cat premier-demarrage.sh
  echo 'BLOC_SCRIPT_CARTE_LIVE'
  echo 'chmod +x /usr/local/sbin/carte-live-premier-demarrage.sh'
  echo
  echo "cat > /etc/systemd/system/carte-live-premier-demarrage.service <<'BLOC_UNITE_CARTE_LIVE'"
  cat premier-demarrage.service
  echo 'BLOC_UNITE_CARTE_LIVE'
  echo
  echo 'systemctl daemon-reload'
  echo 'systemctl enable carte-live-premier-demarrage.service'
  echo '# --- end of the block to paste ---'
} > bloc-a-coller-firstrun.sh
