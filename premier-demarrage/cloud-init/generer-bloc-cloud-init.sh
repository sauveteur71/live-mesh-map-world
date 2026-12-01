#!/bin/sh
# Generates bloc-a-coller-user-data.yaml from premier-demarrage.sh and premier-demarrage.service (the exact
# same two files used for firstrun.sh/Bookworm, see ../generer-bloc.sh), so the cloud-init path never drifts
# from the firstrun.sh one: both deliver the identical script and the identical systemd unit, only the
# packaging changes. Maintenance tool, not shipped to the end user.
#
# Why cloud-init's write_files + runcmd, and nothing else: write_files drops the two files verbatim (a YAML
# literal block, "content: |", needs no escaping of quotes, $ or backticks — the text is taken as-is), and
# runcmd enables and immediately starts the service. runcmd runs in cloud-init's "final" stage, late in the
# first boot, after users/hostname/network modules have already run — the same point in time, relative to
# Imager's own settings, where firstrun.sh hands off to this service on Bookworm. "--now" (not just "enable")
# matters here: unlike firstrun.sh, which Raspberry Pi OS always reboots after, cloud-init does not always
# reboot on its own, so the service must be started immediately or it might otherwise wait for a reboot that
# may never come on its own.
set -eu
cd "$(dirname "$0")/.."

indenter() {
  # Prefixes every non-empty line with 6 spaces (YAML literal-block body, nested under "content: |" at
  # 4 spaces); blank lines are left truly blank, never with trailing spaces.
  awk '{ if (length($0) == 0) print ""; else print "      " $0 }'
}

{
  echo '# --- Live mesh map: automatic install (paste at the end of user-data, see the wiki) ---'
  echo '# Paste this as new keys, at zero indentation, after the last line of your user-data file (the one'
  echo '# Raspberry Pi Imager wrote on the boot partition — keep its "#cloud-config" first line and its'
  echo '# existing keys as they are). If your file already has a "write_files:" or "runcmd:" key (unusual,'
  echo '# only if you had already customised it before), add these entries to the existing lists instead of'
  echo '# pasting the keys a second time — a duplicate top-level key is invalid YAML.'
  echo 'write_files:'
  echo '  - path: /usr/local/sbin/carte-live-premier-demarrage.sh'
  echo "    permissions: '0755'"
  echo '    owner: root:root'
  echo '    content: |'
  indenter < premier-demarrage.sh
  echo '  - path: /etc/systemd/system/carte-live-premier-demarrage.service'
  echo "    permissions: '0644'"
  echo '    owner: root:root'
  echo '    content: |'
  indenter < premier-demarrage.service
  echo 'runcmd:'
  echo '  - systemctl daemon-reload'
  echo '  - systemctl enable --now carte-live-premier-demarrage.service'
  echo '# --- end of the block to paste ---'
} > cloud-init/bloc-a-coller-user-data.yaml
