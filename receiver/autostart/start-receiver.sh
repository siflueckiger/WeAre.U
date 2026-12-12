#!/usr/bin/env bash
# Started by the desktop on login (see weareu-receiver.desktop).
# Fetches the latest receiver from GitHub, then runs it. Restarts it after a
# crash; quitting with ESC ends it for good. Log: ~/weareu-receiver.log
set -u
cd "$(dirname "$0")/../.." || exit 1
LOG="$HOME/weareu-receiver.log"
echo "=== $(date '+%F %T') boot" >>"$LOG"

# Wi-Fi may not be up yet right after login: wait up to 30 s for GitHub.
for _ in $(seq 30); do
  git ls-remote --exit-code origin HEAD >/dev/null 2>&1 && break
  sleep 1
done
if git pull --ff-only >>"$LOG" 2>&1; then
  echo "pulled: $(git log --oneline -1)" >>"$LOG"
else
  echo "git pull failed, starting the version already here: $(git log --oneline -1)" >>"$LOG"
fi

# Python with python-osc + pygame: the first venv found wins, else the system
# Python. Any other venv can be linked in: ln -s <venv> ~/WeAre.U/.venv
PY=python3
for v in .venv venv receiver/.venv receiver/venv "$HOME/.venv" "$HOME/venv"; do
  if [ -x "$v/bin/python3" ]; then PY="$v/bin/python3"; break; fi
done
echo "python: $PY" >>"$LOG"
if ! "$PY" -c "import pythonosc, pygame" >>"$LOG" 2>&1; then
  echo "python-osc or pygame missing for $PY, see receiver/SETUP.md section 2" >>"$LOG"
  exit 1
fi

while true; do
  "$PY" receiver/receiver.py >>"$LOG" 2>&1
  code=$?
  [ "$code" -eq 0 ] && break   # ESC / window closed on purpose
  echo "$(date '+%T') receiver exited with $code, restarting in 2 s" >>"$LOG"
  sleep 2
done
