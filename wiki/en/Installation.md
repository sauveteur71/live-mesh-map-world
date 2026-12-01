# Installation

You need a machine that is always on, with **Docker**: Synology NAS (Container Manager), Unraid, Raspberry Pi 4/5, Linux server, Proxmox virtual machine…

### Minimum hardware

| | Minimum | Recommended |
|---|---|---|
| CPU | 64-bit (x86-64 or ARM64), 2 cores | 4 cores |
| Memory | 2 GB | 4 GB or more (PostgreSQL archive, large network) |
| Disk | 8 GB free | SSD, 20 GB (terrain and coverage cache, history) |
| System | 64-bit Linux with Docker (Raspberry Pi OS **64-bit**, Debian, Ubuntu, DSM 7…) | |

- **Raspberry Pi**: **Pi 4 or Pi 5 with 2 GB or more**, running Raspberry Pi OS **64-bit** (`dpkg --print-architecture` must answer `arm64`; `uname -m` is not enough: it answers `aarch64` even with a 32-bit system). The install script refuses a 32-bit system. Prefer a USB 3 SSD to the SD card, which wears out quickly with the database. An official power supply avoids brownouts when a LoRa node is plugged in over USB. Pi 3, Pi Zero 2 or 32-bit Pi: **not supported** (1 GB of memory, no 32-bit image).
- **Synology NAS**: Intel/AMD or ARM64 model ("+" series recommended), DSM 7.2 with Container Manager, 2 GB of memory.
- The map is capped at 512 MB of memory; the update service, the Meshtastic client and the flasher take 64 MB each; the optional PostgreSQL archive 256 MB.
- Terrain and coverage calculations are the heaviest: they still run on a Pi 4, just more slowly.
- **LoRa node over USB on the server**: see [[Connect a node|Connect-a-Node]]. Bluetooth goes through the browser (Chrome or Edge, map over HTTPS), not the server's Bluetooth.

> The interface is in English by default, French available (*Settings › Display › 🌐 Language*). Coverage computations work worldwide (Copernicus terrain), with IGN terrain in France. In the wizard, choose the area with **🌍 Outside France: choose the position…**, and set `RADIO_FREQ_MHZ` in the `.env` for your region.

## 1. Get it and start it

### In one command (Linux: Debian, Ubuntu, Raspberry Pi OS, Proxmox VM…)
```bash
curl -fsSL https://raw.githubusercontent.com/sauveteur71/live-mesh-map-world/main/install.sh | sudo sh
```
The script installs Docker if it is missing (it asks first), creates `/opt/live-mesh-map-world` with the `docker-compose.yml` (including the one-click update service) and a `.env` (with a random team key), downloads the images, starts the map and shows the address to open. Everything else is then set in the map: the wizard creates the admin account and sets the MQTT server, with a **🔌 Test this MQTT server** button. Then *Settings › 🩺 Diagnostics* checks that everything works.

Options: `DOSSIER=/other/folder`, `CARTE_PORT=8080`, `MISE_A_JOUR=non` (without the update service), placed before `sh`: `… | sudo DOSSIER=/srv/map sh`. Run again on an existing installation, the script only updates the image.

### With no command line at all (Raspberry Pi, town hall, association, non-technical person)

No SSH, no terminal, no command line: just flash a card, plug it in, wait, and open a browser. Meant for
someone who is not comfortable with computers (and who does not have a Raspberry Pi handy right now: the
"in one command" method above stays the simplest for a technical audience, on any Linux).

Behind its **⚙️ (Edit Settings)** button, Raspberry Pi Imager writes a different file depending on the OS
you pick — it is **the same experience** for whoever flashes the card (hostname, Wi-Fi, SSH set the same
way); only the technical format changes, and so does which steps to follow below:
- **Raspberry Pi OS Bookworm** (and earlier releases) writes a **`firstrun.sh`** file → follow "Raspberry
  Pi OS Bookworm (`firstrun.sh`)" right below.
- **Raspberry Pi OS Trixie**, the default since November 2025 with **Raspberry Pi Imager 2.0**, writes three
  files — **`user-data`/`network-config`/`meta-data`** — in the **cloud-init** format, a different
  mechanism where `firstrun.sh` no longer exists → follow "Raspberry Pi OS Trixie (cloud-init)" further
  down.

If you are not sure which one Imager gave you: after writing the card, reopen it in your computer's file
explorer (it reappears under the name `bootfs` or `system-boot`) — a `firstrun.sh` file means Bookworm,
`user-data`/`network-config`/`meta-data` files mean Trixie.

#### Raspberry Pi OS Bookworm (`firstrun.sh`)

1. **Download [Raspberry Pi Imager](https://www.raspberrypi.com/software/)** (Windows, macOS, Linux) and open it.
2. **Choose the device** (Raspberry Pi 4 or 5), then as the OS **Raspberry Pi OS Lite (64-bit), based on Bookworm** (under *Other specific-purpose OS*; if Imager only offers you Trixie images, look for a Bookworm image, sometimes labelled "Legacy", in the OS list, or download it directly from [raspberrypi.com/software/operating-systems](https://www.raspberrypi.com/software/operating-systems/) — otherwise, skip to "Raspberry Pi OS Trixie (cloud-init)" further down), then the SD card (or USB SSD) to write to.
3. Click **⚙️ (Edit Settings)** before writing:
   - **Hostname**: pick a simple one, for example `carte-live` (you will then open `http://carte-live.local:8095`).
   - **Wi-Fi**: fill in the network name and password if the Pi is not wired by network cable.
   - **SSH** (optional): turn it on with a password if you want a safety net for remote troubleshooting; it is not needed for what follows.
   - Confirm, then click **Write**. Let Imager finish (writing, then verification).
4. Once writing is done, **reopen the card in your computer's file explorer** (it reappears under the name `bootfs` or `system-boot`). You will find a file named **`firstrun.sh`**: it is the one Raspberry Pi Imager filled in with the hostname, Wi-Fi and SSH from step 3.
5. **Open `firstrun.sh` with a plain text editor** (Notepad on Windows, TextEdit in plain-text mode on macOS — never Word). Find the file's **very last lines** (they look like `rm -f /boot/firstrun.sh` then `exit 0`), and **paste the block below just before them**. Save (keeping the name `firstrun.sh`, not `.txt`).

<details>
<summary>📋 Block to paste into <code>firstrun.sh</code></summary>

```sh
# --- Live mesh map: automatic install (paste into firstrun.sh, see the wiki) ---
# Insert this BEFORE the last lines of firstrun.sh (rm -f .../firstrun.sh then exit 0).
mkdir -p /usr/local/sbin
cat > /usr/local/sbin/carte-live-premier-demarrage.sh <<'BLOC_SCRIPT_CARTE_LIVE'
#!/bin/sh
# Automatic install of the live mesh map on a Raspberry Pi's first boot, with no command typed by the user.
# Run by the carte-live-premier-demarrage.service systemd service (see the wiki, "Installation with no command
# line" page), itself installed by Raspberry Pi Imager's firstrun.sh.
#
# This file is NOT meant to be run by hand: it is written by copy-paste into firstrun.sh, which copies it onto
# the system on first boot (this file in the repository is a reference copy, used to test it and to keep the
# wiki in sync with the same content).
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
# systemd unit installed by Raspberry Pi Imager's firstrun.sh (see the wiki, "Installation with no command
# line" page). Runs premier-demarrage.sh after firstrun.sh's own automatic reboot, once the network is ready.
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
```

</details>

This block does one thing only: it installs a small service that starts **after** `firstrun.sh`'s own automatic reboot, once the network is ready, and simply runs **`install.sh`** (the same script as the one-command install above, unchanged) without asking anything.

6. **Eject the card properly**, insert it into the Raspberry Pi, plug in power (and a network cable if there is no Wi-Fi).
7. **Wait**: the Pi reboots once on its own first (applying hostname, Wi-Fi, SSH), then installing Docker and downloading the images takes from a few minutes to about ten, depending on the connection. Nothing to watch for — that is exactly the point of not having anything to type.
8. **Open a browser** on a phone, tablet or computer on the **same network**, at `http://<hostname>.local:8095` (for example `http://carte-live.local:8095`). If that address does not answer (some versions of Windows need [Bonjour](https://support.apple.com/en-us/106380) for ".local" addresses):
   - try `http://<hostname>.local` **without** the port: a small temporary web page (6 hours) shows the exact address to open there, with its IP address;
   - or find the Pi's IP address in your internet router's admin page (list of connected devices);
   - or, as a last resort, plug the SD card back into a computer: a file named **`CARTE-LIVE-PRET.txt`** is written to the `bootfs` partition, with the address to open.
9. From here it is the same as the one-command install: the **setup wizard** appears in the browser and creates the admin account, sets the area and the Meshtastic/MeshCore network (see [3. The setup wizard](#3-the-setup-wizard) below).

**On failure** (wrong Wi-Fi details, no cable plugged in): the service retries on every reboot, up to 5 times, then writes a `CARTE-LIVE-ERREUR.txt` file to the `bootfs` partition explaining the likely cause. A screen and keyboard (or the SSH enabled in step 3) then let you check the log: `cat /var/log/carte-live-premier-demarrage.log`.

**Security**: this mechanism publishes nothing on the internet. The service it installs only runs `install.sh` locally (same logic, same defaults as the one-command install); the temporary web page on port 80 shows only an address, nothing personal, and stops itself after 6 hours.

> How it works: this block relies on `firstrun.sh`, Raspberry Pi Imager's official first-boot script for Raspberry Pi OS **Bookworm** (and earlier releases) generated when you use "Edit Settings". It writes a **systemd** service (`carte-live-premier-demarrage.service`) that waits for the network to be ready, then runs `install.sh` as-is. The reference files (`premier-demarrage.sh`, `.service`, `generer-bloc.sh`) are in the [`premier-demarrage/`](https://github.com/sauveteur71/live-mesh-map-world/tree/main/premier-demarrage) folder of the repository.

#### Raspberry Pi OS Trixie (cloud-init)

Since November 2025, Raspberry Pi OS **Trixie** and **Raspberry Pi Imager 2.0** default to **cloud-init**
instead of `firstrun.sh` for the first boot — a standard mechanism (the same one Ubuntu and Debian cloud
images use), with exactly the same **⚙️ (Edit Settings)** button and the same experience for whoever flashes
the card: only the technical format written to the card changes.

1. **Download [Raspberry Pi Imager](https://www.raspberrypi.com/software/)** (Windows, macOS, Linux) and open it.
2. **Choose the device** (Raspberry Pi 4 or 5), then as the OS **Raspberry Pi OS Lite (64-bit)** (under *Other specific-purpose OS*), then the SD card (or USB SSD) to write to.
3. Click **⚙️ (Edit Settings)** before writing: the same settings as above (**Hostname**, for example `carte-live`; **Wi-Fi** if not wired by cable; **SSH** optional). Confirm, then click **Write**. Let Imager finish (writing, then verification).
4. Once writing is done, **reopen the card in your computer's file explorer** (it reappears under the name `bootfs` or `system-boot`). This time you will find **three files**: `user-data`, `network-config` and `meta-data` — it is **`user-data`** that Raspberry Pi Imager filled in with the hostname, Wi-Fi and SSH from step 3 (`network-config` and `meta-data` need no change — leave them alone).
5. **Open `user-data` with a plain text editor** (Notepad on Windows, TextEdit in plain-text mode on macOS — never Word). It is a **YAML** file that starts with the line `#cloud-config`: do not touch that first line, nor any of the settings Imager already wrote (hostname, user, Wi-Fi…). **Go to the very end of the file and paste the block below**, starting at column zero (no indentation), as two new top-level settings. Save (keeping the name `user-data`, with no `.txt` or `.yaml` extension).

<details>
<summary>📋 Block to paste at the end of <code>user-data</code></summary>

```yaml
# --- Live mesh map: automatic install (paste at the end of user-data, see the wiki) ---
# Paste this as new keys, at zero indentation, after the last line of your user-data file (the one
# Raspberry Pi Imager wrote on the boot partition — keep its "#cloud-config" first line and its
# existing keys as they are). If your file already has a "write_files:" or "runcmd:" key (unusual,
# only if you had already customised it before), add these entries to the existing lists instead of
# pasting the keys a second time — a duplicate top-level key is invalid YAML.
write_files:
  - path: /usr/local/sbin/carte-live-premier-demarrage.sh
    permissions: '0755'
    owner: root:root
    content: |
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
  - path: /etc/systemd/system/carte-live-premier-demarrage.service
    permissions: '0644'
    owner: root:root
    content: |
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
runcmd:
  - systemctl daemon-reload
  - systemctl enable --now carte-live-premier-demarrage.service
# --- end of the block to paste ---
```

</details>

This block does exactly the same thing as the Bookworm one above, with the two cloud-init directives meant
for it: `write_files` drops the same two files — the script and its **systemd** service, character-for-
character identical to the ones used on Bookworm, nothing to maintain twice — and `runcmd` enables the
service and **starts it right away** (`enable --now`): unlike `firstrun.sh`, cloud-init does not always
reboot the Pi on its own after the first boot, so the service must not wait for a reboot that might never
come on its own.

6. **Eject the card properly**, insert it into the Raspberry Pi, plug in power (and a network cable if there is no Wi-Fi).
7. **Wait**: cloud-init applies the settings (hostname, Wi-Fi, SSH) on first boot, then installing Docker and downloading the images takes from a few minutes to about ten, depending on the connection. Nothing to watch for — that is exactly the point of not having anything to type.
8. **Open a browser** on a phone, tablet or computer on the **same network**, at `http://<hostname>.local:8095` (for example `http://carte-live.local:8095`). If that address does not answer (some versions of Windows need [Bonjour](https://support.apple.com/en-us/106380) for ".local" addresses):
   - try `http://<hostname>.local` **without** the port: a small temporary web page (6 hours) shows the exact address to open there, with its IP address;
   - or find the Pi's IP address in your internet router's admin page (list of connected devices);
   - or, as a last resort, plug the SD card back into a computer: a file named **`CARTE-LIVE-PRET.txt`** is written to the `bootfs` partition, with the address to open.
9. From here it is the same as the one-command install: the **setup wizard** appears in the browser and creates the admin account, sets the area and the Meshtastic/MeshCore network (see [3. The setup wizard](#3-the-setup-wizard) below).

**On failure** (wrong Wi-Fi details, no cable plugged in): the service retries on every reboot, up to 5 times, then writes a `CARTE-LIVE-ERREUR.txt` file to the `bootfs` partition explaining the likely cause. A screen and keyboard (or the SSH enabled in step 3) then let you check the log: `cat /var/log/carte-live-premier-demarrage.log`.

**Security**: this mechanism publishes nothing on the internet. The service it installs only runs `install.sh` locally (same logic, same defaults as the one-command install); the temporary web page on port 80 shows only an address, nothing personal, and stops itself after 6 hours.

> How it works: this block relies on **cloud-init**, the standard first-boot mechanism that Raspberry Pi OS **Trixie** and **Raspberry Pi Imager 2.0** default to since November 2025, instead of `firstrun.sh` (still available from the same "Edit Settings" button, see "Raspberry Pi OS Bookworm" above). The `write_files` directive drops the same two files as on Bookworm (the script and its **systemd** service), then `runcmd` enables them and starts them right away (`systemctl enable --now`). The reference files (`premier-demarrage.sh`, `.service`, the `user-data` block and its `generer-bloc-cloud-init.sh` generator) are in the [`premier-demarrage/cloud-init/`](https://github.com/sauveteur71/live-mesh-map-world/tree/main/premier-demarrage/cloud-init) folder of the repository.

### By hand
```bash
git clone https://github.com/sauveteur71/live-mesh-map-world.git
cd live-mesh-map-world
cp .env.exemple .env      # then adapt at least MQTT_URL
docker compose up -d
```

**Synology**: Container Manager › Project › Create, folder `/volume1/docker/live-mesh-map-world`, then paste the content of `docker-compose.yml`.

The `docker-compose.yml` also starts the **official Meshtastic client** (port 8096) and the **official flasher** (port 8097), reachable from the *Tools* menu.

## 2. The `.env` file

The minimum:

| Variable | Role | Example |
|---|---|---|
| `MQTT_URL` | broker address | `mqtt://mqtt.example.org:1883` |
| `MQTT_UTILISATEUR` / `MQTT_MOT_DE_PASSE` | your account on the broker | ask its administrator |
| `MQTT_RACINE` | start of the Meshtastic topics | `msh/EU_868` |
| `CANAUX` | channels to decrypt | `LongFast=AQ==;MyChannel=key…` |

Everything else is then set from the map (wizard, then *Manage › Settings*).

> **Which wins: the `.env` or the Settings page?**
> - A value **changed** in the wizard or in *Manage › Settings* (broker, channels, title…) **replaces** the `.env` one. The page says so (“these values replace those of the .env”) and offers **Back to .env**.
> - A value left as-is is still read from the `.env`: you can change it later in the `.env`.
> - After editing the `.env`, run **`docker compose up -d`**: a plain `docker compose restart` does **not** read the `.env` again.
> - **The area** (`ZONE_BBOX`, `DEPARTEMENT`, `ZONE_NOM`): these three variables only matter before the area is set for the very first time in the interface. Once you have chosen the department or the position (wizard, or *Manage › Settings › Department*), the area is saved in `reglages.json` and changing these variables in the `.env` afterwards has **no effect at all** any more, even after a restart. To change the area later, use *Manage › Settings › Department* — never the `.env`.

Default display (optional):

| Variable | Role | Values |
|---|---|---|
| `CARTE_FOND` | base map on first display | `sombre` (default, dark), `plan`, `plan-sombre`, `photos`, `topo` |
| `CARTE_RESEAUX` | networks offered | `les-deux` (default, both), `meshtastic`, `meshcore`: the Meshtastic / MeshCore / Both choice disappears |
| `MESHCORE_RADIO_ATTENDUE` | expected radio setting of the MeshCore companion (warning if different) | `869.618,62.5,8,8` (default), or `non` to never warn |
| `CARTE_COUCHES_MASQUEES` | layers hidden at start | e.g. `sommets` (high points and suggested sites), `routiers`, `animations`… |

Each visitor can then change the base map and layers in *Layers ▾*. Their choice is kept in their browser.

> ⚠️ Check the spelling of the broker address: a typo such as `mqttexample.org` instead of `mqtt.example.org` gives a looping `getaddrinfo ENOTFOUND` error in the log.

**Log language**: `LANGUE=en` makes the server log (`docker compose logs`) English; the interface follows each browser's language. `.env` values can be written in French or English (`oui`/`yes`, `non`/`no`, `CARTE_FOND=sombre` or `dark`, `CARTE_RESEAUX=les-deux` or `both`, `MESHCORE_PERIMETRE=voisins` or `neighbours`).

## 3. The setup wizard

Open `http://SERVER_IP:8095`. The wizard creates the **admin account** and sets the department, the broker and the channels.

- **From the machine's local network**: no code is asked.
- **From elsewhere** (remote server, reverse proxy, Tailscale): a **setup code** is asked.
  - If you filled in `ADMIN_MOT_DE_PASSE` in `.env`, it is this value.
  - Otherwise, the map draws a random code and shows it in its log:
    ```bash
    docker compose logs carte-live | grep -i installation
    ```
    It looks like `ABCD-EFGH`. It disappears as soon as the admin account is created.

The wizard takes the values from the `.env` (broker, channels): only touch them to change them. After setup, the map restarts (about ten seconds), then you are logged in.

**Logging in**: with the chosen username (case-insensitive) or the callsign. After 3 wrong attempts in 15 min, the address is blocked for 15 min (see [[Accounts and security|Accounts-and-Security]]).

## 4. Updating

Each image is tested (service startup) before being published. GitHub versions (*Releases* page, `:latest` image) are published on demand: *Actions › Image Docker › Run workflow*, “publier” box.

### In one click (recommended)
When a new version is published, the map header shows “vX available”. An **administrator** clicks it (or ⚙️🔎 › “Update the map”) then **⬆️ Update now**: the map downloads the new image, restarts with the same settings and data (1 to 3 minutes) and the page reloads by itself. If the new version doesn't start, the old one is brought back. The update is refused during remote programming (unless “Force”).

This needs the small **`maj`** service of the `docker-compose.yml` (in the repository's file since 2.14.0). On an older installation, add this block under `services:` then run `docker compose up -d` one last time:

```yaml
  maj:
    image: ghcr.io/sauveteur71/live-mesh-map-world:latest   # same image as the map
    container_name: carte-live-maj
    command: ["node", "src/majeur.js"]
    restart: unless-stopped
    user: "0"
    environment:
      MAJ_SERVICE: carte-live          # name of the map service in your docker-compose.yml
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - donnees:/data                  # the same data volume (or folder) as the map
    healthcheck:
      disable: true
    mem_limit: 64m
```

Security: this service has access to the Docker engine (like Watchtower or Portainer) but **publishes no port**; it can only do one thing, update the map's container, and only obeys the map, with a token created in the data folder (`maj-jeton.txt`). If you don't want to give it this access, delete the block and update by hand.

### Automatically at night (option)
In the “Map update” window: tick **Update automatically at night** and choose the time. The map only updates if a new version is published and no remote programming is running.

### By hand
```bash
docker compose pull && docker compose up -d
```

Data (database, accounts, settings, terrain cache) is in the `donnees` volume: back it up.

**Full backup** (*Settings › 📦 Full backup*, administrator): a single `carte-live-complete-DATE.tar.gz` file with the database, settings, accounts, teams and reports (terrain is not included: it is downloaded again). To change server: install the map on the new one, then, right in the setup wizard, click **♻️ Restore a full backup…** and pick the file (on a map that is already set up: *Settings › ♻️ Restore a full backup*, administrator). The archive is checked, the map restarts and takes everything back: database, settings, accounts. The replaced state is kept in the data folder, under `avant-restauration-DATE` (delete it by hand once all is well). The command line still works: stop the map (`docker compose stop carte-live`), extract the file into its data folder (`tar -xzf carte-live-complete-DATE.tar.gz -C /path/of/the/volume`), then start it again (`docker compose up -d`). The file contains accounts and channel keys: keep it somewhere safe. The map also backs up its settings every night (*Manage › Backups*).

Avoid updating during a running remote programming job: it resumes after the restart, but the current request starts again from scratch.

## Node plugged into the server over USB

To link a node directly to the server (no browser or agent), pass its port to the container in `docker-compose.yml`:

```yaml
    devices: ["/dev/ttyACM0:/dev/ttyACM0"]
    group_add: ["dialout"]
```

These two lines go in the `carte-live` service, at the same indentation as `mem_limit`. Placed under `volumes:`, Docker answers “invalid mount path: 'dialout'”.

Then *Tools › Connect a node › Server USB*. See [[Connect a node|Connect-a-Node]].

## Terrain for the whole of France (optional)

The terrain of the map's department downloads by itself. For coverage computations in all departments: *Tools › 🗺️ Whole of France › ⬇ Download and install the whole of France* (also in *Manage › Settings › Public map and terrain*) (≈ 110 MB package fetched automatically from GitHub). See [[Coverage and sites|Coverage-and-Sites]].

## Terrain of the area, outside France (world map)
With a world zone (a 1° square such as `MN40W075`), the terrain (Copernicus, 30 m) of the map's square downloads by itself. To prepare the 8 neighbouring squares too and let visitors compute coverage anywhere in the world: *Tools › 🗺️ Area terrain › ⬇ Download the area and neighbouring squares* (also in *Manage › Settings*). It takes a few minutes per square and continues if you close the page; when it is done the public map switches to “anywhere in the world”. Without it, the first calculation on a square downloads that square's terrain on demand.

## 5. Access from outside and HTTPS

The simplest and safest is **Tailscale** on the server and your devices. Bluetooth and USB in the browser require **HTTPS** and **Chrome or Edge**:

```bash
tailscale serve --bg --https=443   http://127.0.0.1:8095   # map
tailscale serve --bg --https=8443  http://127.0.0.1:8096   # Meshtastic client
tailscale serve --bg --https=10000 http://127.0.0.1:8097   # flasher
```

If you publish the map on the internet, put it behind an HTTPS reverse proxy (Nginx, Traefik, DSM proxy).

> 🔒 **Never forward port 4404 (agents) on your router.** It must only be reachable from the local network or a VPN.

## Building the image yourself
In `docker-compose.yml`, replace the `image:` line with `build: .`, then `docker compose up -d --build`.
