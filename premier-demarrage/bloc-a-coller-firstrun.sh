# --- Live mesh map: automatic install (paste into firstrun.sh, see the wiki) ---
# Insert this BEFORE the last lines of firstrun.sh (rm -f .../firstrun.sh then exit 0).
mkdir -p /usr/local/sbin
cat > /usr/local/sbin/carte-live-premier-demarrage.sh <<'BLOC_SCRIPT_CARTE_LIVE'
#!/bin/sh
# Automatic install of the live mesh map on a Raspberry Pi's first boot, with no command typed by the user.
# Run by the carte-live-premier-demarrage.service systemd service (see the wiki, "Installation with no command
# line" page), itself installed by Raspberry Pi Imager's own first-boot customisation — firstrun.sh on
# Raspberry Pi OS Bookworm, cloud-init (write_files + runcmd) on Trixie — whichever one Imager wrote for the
# system picked in "Edit settings".
#
# This file is NOT meant to be run by hand: it is written by copy-paste into firstrun.sh or into user-data,
# which copies it onto the system on first boot (this file in the repository is a reference copy, used to
# test it and to keep the wiki in sync with the same content, for both delivery mechanisms — see
# generer-bloc.sh and cloud-init/generer-bloc-cloud-init.sh).
#
# Logic: waits for the network, then reuses install.sh as-is (same script, same options as a manual install),
# with nothing typed on a keyboard. It only does one extra thing: once the map is running, it writes the
# address to open somewhere the user can find without a terminal (a file on the SD card, and a small temporary
# web page on port 80).
set -u

BOOT=/boot/firmware
PRET="$BOOT/CARTE-LIVE-PRET.txt"
ERREUR_FICHIER="$BOOT/CARTE-LIVE-ERREUR.txt"
ESSAIS_FICHIER=/var/lib/carte-live-premier-demarrage.essais
JOURNAL=/var/log/carte-live-premier-demarrage.log
DEPOT="https://raw.githubusercontent.com/sauveteur71/live-mesh-map-world/main"
UNITE=carte-live-premier-demarrage.service

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$JOURNAL" 2>/dev/null || true; }

# Already done: belt and braces, on top of the systemd unit's own ConditionPathExists (which normally
# prevents this script from running again).
if [ -f "$PRET" ]; then
  systemctl disable "$UNITE" > /dev/null 2>&1 || true
  exit 0
fi

# Attempt count: give up after 5 failed boots, so this does not loop forever on every reboot if the network
# or GitHub stay unreachable (wrong Wi-Fi details entered, no cable plugged in…).
essais=$(cat "$ESSAIS_FICHIER" 2>/dev/null || echo 0)
case "$essais" in ''|*[!0-9]*) essais=0 ;; esac
essais=$((essais + 1))
echo "$essais" > "$ESSAIS_FICHIER" 2>/dev/null || true

if [ "$essais" -gt 5 ]; then
  log "Giving up after $essais attempts."
  {
    echo "The live mesh map could not install itself after several reboots."
    echo "Plug in a screen and a keyboard (or connect over SSH if you enabled it in Raspberry Pi Imager)"
    echo "to see why: the log is at $JOURNAL"
    echo "Most likely cause: no network (wrong Wi-Fi details in Raspberry Pi Imager, or no network cable"
    echo "plugged in)."
  } > "$ERREUR_FICHIER" 2>/dev/null || true
  systemctl disable "$UNITE" > /dev/null 2>&1 || true
  exit 0
fi

log "Attempt $essais/5: waiting for the network…"

# Wait for the network, up to 5 minutes: the Wi-Fi set up by firstrun.sh can take a few seconds to associate
# after boot, even once network-online.target is already reached.
i=0
while ! curl -fsS --max-time 5 https://raw.githubusercontent.com > /dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -gt 60 ]; then
    log "No network after 5 minutes, trying again on the next boot."
    exit 1
  fi
  sleep 5
done
log "Network is up."

# curl is required for install.sh; almost always already present on Raspberry Pi OS Lite. Installed if
# missing, without touching anything else on the system.
if ! command -v curl > /dev/null 2>&1; then
  log "curl missing: installing…"
  if ! (apt-get update -qq && apt-get install -y -qq curl ca-certificates) >> "$JOURNAL" 2>&1; then
    log "Could not install curl, trying again on the next boot."
    exit 1
  fi
fi

# Installing the map: install.sh is reused as-is (same script as a manual install, no separate copy to
# maintain). Without a /dev/tty, its questions get an empty reply, which counts as "yes" everywhere except
# an explicit "no": it therefore runs on its own, asking nothing.
log "Starting the install (install.sh)…"
if ! curl -fsSL "$DEPOT/install.sh" 2>> "$JOURNAL" | MISE_A_JOUR=oui CARTE_PORT=8095 sh >> "$JOURNAL" 2>&1; then
  log "install.sh failed (attempt $essais/5), trying again on the next boot."
  exit 1
fi
log "Map installed and running."

# Address(es) to show
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
NOM=$(hostname 2>/dev/null || echo raspberrypi)
MSG="The live mesh map is ready!

Open a browser, on a phone, tablet or computer connected to the same network as this Raspberry Pi, at one
of these addresses:

  http://${NOM}.local:8095
  http://${IP:-unknown-IP-address}:8095

(the first address, ending in \".local\", does not always work on Windows without Bonjour installed: use the
second one, the IP address, instead; it can also change if you restart your internet router.)

The setup wizard that appears creates the admin account, then sets the network area and the
Meshtastic/MeshCore network to follow.

This web page (port 80) disappears after 6 hours; the CARTE-LIVE-PRET.txt file stays readable by plugging
this SD card back into a computer."

printf '%s\n' "$MSG" > "$PRET" 2>/dev/null || true
# Small HTML page, for anyone who prefers a double-click to a text file
{
  echo '<!doctype html><html lang="en"><meta charset="utf-8"><title>Live mesh map ready</title>'
  printf '<body style="font-family:sans-serif;max-width:40em;margin:3em auto;padding:0 1em"><pre style="white-space:pre-wrap">'
  printf '%s' "$MSG" | sed 's/&/\&amp;/g; s/</\&lt;/g'
  echo '</pre></body></html>'
} > "$BOOT/carte-live-prete.html" 2>/dev/null || true
rm -f "$ERREUR_FICHIER" 2>/dev/null || true

# Small temporary web server on port 80 (for anyone who cannot, or does not want to, plug the SD card back
# into a computer): shows the same address, in plain text, nothing else. Started in its own transient systemd
# unit (via systemd-run) so it survives this service exiting, and stops itself after 6 hours.
mkdir -p /run/carte-live-statut 2>/dev/null || true
cp "$BOOT/carte-live-prete.html" /run/carte-live-statut/index.html 2>/dev/null \
  || printf '%s' "$MSG" > /run/carte-live-statut/index.html 2>/dev/null || true

cat > /usr/local/sbin/carte-live-statut.sh <<'EOF'
#!/bin/sh
# Serves the temporary status page on port 80. Started by premier-demarrage.sh via systemd-run; stops itself
# after 6 hours (timeout). Does nothing sensitive: just the text already written to
# /run/carte-live-statut/index.html (the map's IP address and URL, no personal data).
set -eu
cd /run/carte-live-statut
if command -v busybox > /dev/null 2>&1 && busybox httpd --help 2>&1 | grep -q -- '-p'; then
  exec timeout 6h busybox httpd -f -p 80 -h /run/carte-live-statut
elif command -v python3 > /dev/null 2>&1; then
  exec timeout 6h python3 -m http.server 80
else
  echo "Neither busybox httpd nor python3: no temporary status page possible." >&2
  exit 1
fi
EOF
chmod +x /usr/local/sbin/carte-live-statut.sh

if systemd-run --unit=carte-live-statut \
    --description="Temporary status page for the live mesh map (6h)" \
    /usr/local/sbin/carte-live-statut.sh >> "$JOURNAL" 2>&1
then
  log "Temporary status page started (port 80, 6 hours)."
else
  log "Could not start the temporary status page (the file on the SD card still has the address)."
fi

rm -f "$ESSAIS_FICHIER" 2>/dev/null || true
systemctl disable "$UNITE" > /dev/null 2>&1 || true
log "Done."
exit 0
BLOC_SCRIPT_CARTE_LIVE
chmod +x /usr/local/sbin/carte-live-premier-demarrage.sh

cat > /etc/systemd/system/carte-live-premier-demarrage.service <<'BLOC_UNITE_CARTE_LIVE'
# systemd unit installed by Raspberry Pi Imager's own first-boot customisation (firstrun.sh on Bookworm,
# cloud-init's write_files on Trixie — see the wiki, "Installation with no command line" page). Runs
# premier-demarrage.sh once the network is ready — after firstrun.sh's own automatic reboot on Bookworm, or
# started directly by cloud-init's runcmd ("enable --now") on Trixie, which does not always reboot on its own.
# Does not run again once the map is installed (ConditionPathExists).
[Unit]
Description=Live mesh map: automatic install on first boot
Wants=network-online.target
After=network-online.target
ConditionPathExists=!/boot/firmware/CARTE-LIVE-PRET.txt

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/carte-live-premier-demarrage.sh
TimeoutStartSec=0
StandardOutput=append:/var/log/carte-live-premier-demarrage.log
StandardError=append:/var/log/carte-live-premier-demarrage.log

[Install]
WantedBy=multi-user.target
BLOC_UNITE_CARTE_LIVE

systemctl daemon-reload
systemctl enable carte-live-premier-demarrage.service
# --- end of the block to paste ---
