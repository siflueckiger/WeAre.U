# WeAre.U Receiver – Setup-Guide (Raspberry Pi)

Der **Receiver** (`receiver/receiver.py`) läuft auf dem Raspberry Pi 3 in jedem
**Headset**. Er empfängt per **OSC** (UDP, Port 8000) fertige Zustände vom **Sender**
und zeichnet sie nur — Spiellogik enthält er keine (ADR-0001). Er ist eine einzige
Python-Datei ohne Imports aus dem Sender.

> Kurzfassung (Pi mit Desktop-OS, Repo in `~/WeAre.U`):
> ```bash
> git clone https://github.com/siflueckiger/WeAre.U.git ~/WeAre.U
> sudo apt install -y python3-pygame python3-pip
> python3 -m venv --system-site-packages ~/WeAre.U/.venv
> ~/WeAre.U/.venv/bin/pip install python-osc
> mkdir -p ~/.config/autostart
> cp ~/WeAre.U/receiver/autostart/weareu-receiver.desktop ~/.config/autostart/
> sudo reboot
> ```

---

## 1. Voraussetzungen

- Raspberry Pi 3 mit VR-Display (800×480, links/rechts als zwei Augen)
- Raspberry Pi OS **mit Desktop** (diese Anleitung) oder Lite (siehe Abschnitt 6)
- WLAN/LAN im selben Netz wie der Sender
- **Feste IP-Adresse** für den Pi (im Router reservieren) — der Sender braucht sie für `--ip`

## 2. Installation (einmalig)

```bash
git clone https://github.com/siflueckiger/WeAre.U.git ~/WeAre.U
sudo apt install -y python3-pygame python3-pip
pip install python-osc
```

Das Repo ist öffentlich, `git clone` / `git pull` braucht also kein GitHub-Login.

Neuere Raspberry-Pi-OS-Versionen lehnen `pip install` systemweit mit
„externally-managed-environment“ ab. Zwei Wege:

- **venv (empfohlen):**
  ```bash
  python3 -m venv --system-site-packages ~/WeAre.U/.venv
  ~/WeAre.U/.venv/bin/pip install python-osc
  ```
  `--system-site-packages` lässt die venv das per `apt` installierte pygame mitbenutzen.
  Von Hand dann mit `~/WeAre.U/.venv/bin/python3 receiver/receiver.py` starten
  (oder vorher `source ~/WeAre.U/.venv/bin/activate`).
- **System-Python:** `pip install --break-system-packages python-osc`.

Der Autostart (Abschnitt 4) findet eine venv unter `~/WeAre.U/.venv`, `~/WeAre.U/venv`,
`~/WeAre.U/receiver/.venv`, `~/WeAre.U/receiver/venv`, `~/.venv` oder `~/venv` selbst.
Liegt sie woanders, verlinken: `ln -s <pfad-zur-venv> ~/WeAre.U/.venv`.

## 3. Starten (von Hand)

| Wo du startest | Befehl (in `~/WeAre.U`) |
| --- | --- |
| Terminal direkt am Pi (Desktop läuft) | `python3 receiver/receiver.py` |
| Per SSH, Anzeige auf dem Desktop des Pi | `DISPLAY=:0 python3 receiver/receiver.py` |
| Per SSH, Pi **ohne** Desktop (Lite / Konsole) | `SDL_VIDEODRIVER=KMSDRM python3 receiver/receiver.py` |

- **ESC** beendet den Receiver.
- `KMSDRM` zeichnet direkt über den Kernel aufs Display, ohne Desktop. Läuft ein
  Desktop, belegt der das Display — dann `KMSDRM` weglassen.
- Display steht nicht auf dem Kopf? Standard ist 180° gedreht; abschalten mit
  `BU03_FLIP_180=0` vor dem Befehl.

## 4. Autostart beim Login (Desktop-OS)

`receiver/autostart/start-receiver.sh` wird beim Desktop-Login gestartet und

1. wartet bis zu 30 s, bis GitHub erreichbar ist (WLAN braucht nach dem Booten etwas),
2. macht `git pull --ff-only` — klappt das nicht, startet die Version, die schon da ist,
3. sucht eine venv (siehe Abschnitt 2), sonst nimmt es das System-Python, und prüft,
   ob `python-osc` und `pygame` da sind,
4. startet `receiver.py` und startet ihn nach einem Absturz nach 2 s neu;
   **ESC** beendet ihn endgültig (bis zum nächsten Login),
5. schreibt alles nach `~/weareu-receiver.log`, inkl. welches Python benutzt wurde.

Einrichten:

```bash
mkdir -p ~/.config/autostart
cp ~/WeAre.U/receiver/autostart/weareu-receiver.desktop ~/.config/autostart/
sudo reboot
```

Abschalten: `rm ~/.config/autostart/weareu-receiver.desktop`.

Voraussetzung: Der Desktop meldet sich automatisch an (Raspberry Pi OS Standard;
sonst `sudo raspi-config` → System Options → Boot / Auto Login → Desktop Autologin).

## 5. Aktualisieren

Mit Autostart: einfach den Pi neu starten — er holt den neuesten Stand selbst.

Von Hand:

```bash
cd ~/WeAre.U && git pull
git log --oneline -1     # muss dem neuesten Commit auf GitHub entsprechen
```

`git status` allein sagt nichts über GitHub: „up to date“ bezieht sich nur auf den
Stand beim letzten `pull`.

**Sender und Receiver zusammen aktualisieren**, wenn sich das OSC-Protokoll ändert
(`docs/osc-protocol.md`). Beispiel: Ein alter Receiver zeichnet **Hazards** als Kreis
statt als Quadrat, weil der Entity-Typ früher `enemy` hiess.

## 6. Später: ohne Desktop (Dauerbetrieb)

Für die fertige Installation spart Booten in die Konsole auf dem Pi 3 (1 GB RAM)
Speicher und Bootzeit: `sudo raspi-config` → System Options → Boot → Console Autologin.
Dann mit `SDL_VIDEODRIVER=KMSDRM` starten. Die Desktop-Autostart-Datei aus Abschnitt 4
greift dort nicht; dafür bräuchte es einen systemd-Dienst (noch nicht im Repo).

## 7. Verbindung zum Sender

- Receiver hört auf **Port 8000** (`LISTEN_PORT` in `receiver.py`).
- Sender mit der IP jedes Pi starten, eine `--ip` pro Headset:
  ```bash
  npm start -- --ip <IP-des-Pi> --target-port 8000
  ```
- Der Sender schickt **Anchor Layout**, **Start Zones** und **Mode** alle 2 s erneut —
  ein Pi, der nach dem Sender bootet, zeigt also nach spätestens 2 s das richtige Field.
- **Player**-Zuordnung über die Tag-ID: `0x0000` = P1, `0x0001` = P2. Der Tag am
  Headset sollte zu dem Player passen, der die Brille trägt.

## 8. Troubleshooting

Oben links zeigt der Receiver eine Statuszeile:

| Anzeige | Bedeutung / Abhilfe |
| --- | --- |
| `Waiting for OSC on port 8000 ...` | Noch nie ein Paket bekommen: Sender läuft nicht, falsche `--ip`, anderes Netz, Firewall |
| `STALE: no packets for … s` | Pakete kamen, seit > 2 s nicht mehr: Sender gestoppt oder WLAN weg |
| `OSC :8000 \| packets: … \| age: … ms` | Alles gut |

- **Startet nach dem Booten nicht:** `~/weareu-receiver.log` ansehen. Steht dort nichts,
  wurde das Skript nicht gestartet → prüfen, ob die `.desktop`-Datei in
  `~/.config/autostart/` liegt und das Repo wirklich unter `~/WeAre.U` liegt.
- **„No available video device“:** Start per SSH ohne `DISPLAY=:0` bzw. `KMSDRM` (Abschnitt 3).
- **`ModuleNotFoundError: pythonosc` / `pygame`** oder im Log
  `python-osc or pygame missing for …`: Von Hand lief es, im Autostart nicht? Dann war
  von Hand eine venv aktiv, die der Autostart nicht findet → Zeile `python:` im Log
  prüfen und die venv nach `~/WeAre.U/.venv` verlinken (Abschnitt 2).
- **Bild auf dem Kopf:** `BU03_FLIP_180=0` setzen (Abschnitt 3).
