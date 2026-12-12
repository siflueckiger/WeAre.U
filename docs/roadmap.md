# WeAre.U — Roadmap & Resume Notes

> Stand: 2026-10-10 · Branch: `main` · Sender: **Node.js/TypeScript** (`sender/`)
>
> Diese Datei ist der Einstiegspunkt nach einer Pause. Lies sie, dann weisst du
> wieder, wo du warst und was als Nächstes kommt.

---

## 1. Was ist das Projekt?

VR-Installation „WeAre.U“: 2 Spieler tragen VR-Headsets (Raspberry Pi 3) + UWB-Tags
und sehen sich aus der Vogelperspektive als farbige Punkte in einer digitalen Welt.
Der physische Körper wird zur digitalen Koordinate.

**Architektur (server-authoritative):**

- **`sender/`** (Node.js + TypeScript + Vite, läuft auf dem MacBook) = die
  **GameEngine**: liest UWB-Distanzen per Serial (`serialport`), berechnet
  Positionen (Trilateration + Filter), enthält die komplette Spiellogik, schickt
  alles per OSC an die Pis. Zusätzlich eine **Web-App** im Browser (Operator-UI:
  Retina-Canvas, Touch-Setup, Virtual Play, Stereo-Headset-Testansicht).
- **`receiver/`** (Python/Pygame, läuft auf den 2 Raspberry Pi 3) = **dummer
  Renderer**: empfängt OSC, zeichnet das Spiel (Split-Screen-Stereo pro Auge).
  Keine Spiellogik. Vollständig autark (keine Sender-Imports).
- **OSC-Protokoll v2:** siehe `docs/osc-protocol.md`.

> **Warum alles auf dem MacBook rechnen?** Eine Quelle der Wahrheit → beide Headsets
> sehen immer dieselbe Welt, kein Desync, und Game-Logik-Änderungen brauchen kein
> Redeploy auf die Pis. OSC über LAN ist schnell genug (UDP, ~1–5 ms).
>
> **Warum bleiben die Pi-Receiver Pygame?** Der Pi 3 hat nur 1 GB RAM. Pygame läuft
> direkt auf SDL2/KMS (~35 MB RAM, 1 s Start, stabile 60 FPS); ein Browser/Chromium
> würde ~400 MB belegen und 20 s+ booten. Die Stereo-Ansicht lässt sich aber im
> Sender-Web-UI mit `H` / `?view=vr` auf Laptop/Handy testen.

---

## 2. Dateistruktur (`sender/`)

```
sender/
├── package.json            # Scripts: dev, build, start, sim, test, typecheck
├── tsconfig.json           # Client/Shared
├── tsconfig.server.json    # Node-Server (NodeNext -> dist/)
├── vite.config.ts          # Frontend-Build + Dev-Proxy (/ws -> :3000)
├── index.html
├── config.json             # Anchor-Layout, Startzonen, Modus (gitignored)
├── src/shared/             # Protokoll-Konstanten + WebSocket-Typen (Single Source of Truth)
├── src/server/             # Node-Backend
│   ├── main.ts             # CLI (--headless/--sim/--ip …/--target-port/--web-port/--fps/--log-file)
│   ├── app.ts              # Orchestrator (Tracker, Session, OSC, Serial, Snapshot)
│   ├── serial.ts           # serialport (115200, usbmodem, Auto-Reconnect) + CmdM:4-Parser
│   ├── tracker.ts          # Trilateration (2x2-Det), Speed-Clamp 4200 mm/s, EMA 0.30
│   ├── session.ts          # Session: Round States, Countdown, Timer, Out of Bounds, Winner → Session View
│   ├── sessionOsc.ts       # Session View → OSC (Throttle, Entity-Diff, Wire-Encodings)
│   ├── roundLog.ts         # Round-Log (State-Wechsel, Hits, Ergebnis) für Feldversuche
│   ├── entities.ts         # Entity-Registry der Session
│   ├── modes/mode.ts       # Mode-Vertrag (Mode, Round, RoundContext)
│   ├── modes/coinHunt.ts   # Mode 1: Coin Hunt
│   ├── osc.ts              # OSC-UDP-Client (Port 8000)
│   ├── setup.ts            # Kalibrierung, applyLayout (Kreisschnitt), config.json
│   ├── virtualTags.ts      # Virtual Play (WASD/Pfeile)
│   └── wsServer.ts         # HTTP + WebSocket (statisch + Broadcast 30–60 Hz)
├── src/client/             # Web-Frontend (Vite)
│   ├── main.ts             # WS-Client, Render-Loop, Shortcuts, Setup-Drag
│   ├── canvas.ts           # Retina-Canvas + Stereo-Headset-Ansicht
│   ├── hud.ts              # Header/Footer/Warnungen (DOM)
│   ├── setupOverlay.ts     # Touch-Setup-Panel + Hit-Test
│   └── virtualInput.ts     # Tastatur + Touch-D-Pads
└── test/                   # vitest (parser, tracker, session, coinHunt, sessionOsc, osc)
```

### Die zwei Kern-Ideen

1. **Session vs. Modes trennen.** Die **Session** (`src/server/session.ts`) besitzt
   den Round-Ablauf (`WAIT → READY → PLAYING → GAMEOVER`), Start Zones, Countdown,
   Round-Timer, Out-of-Bounds-Timing, Winner und Ergebnis-Text. Zeit und Positions
   kommen bei jedem Aufruf herein; heraus kommt eine Session View, aus der sowohl
   OSC als auch der Operator-Snapshot gebaut werden. Ein Mode implementiert nur den
   Runden-Inhalt über den Vertrag in `src/server/modes/mode.ts`:

   ```ts
   interface Mode {                       // Instanz lebt bis zum nächsten Mode-Wechsel
     id: string; name: string;
     roundSeconds: number | null;         // null = kein Timer
     startRound(ctx: RoundContext): Round; // neues Round-Objekt pro Round
   }
   interface Round {                      // alles optional, Session hat Defaults
     update?(ctx): void;
     playerOut?(players, ctx): void;      // Default: anderer Player gewinnt, beide = unentschieden
     timeUp?(ctx): void;                  // Default: höherer Score gewinnt
     display?(): { scores?, hud?, players? };
   }
   // ctx: positions, bounds, dt, random(), entities, endRound({winner, title?, subtitle?}), hit(p, s)
   ```

2. **Generisches Entity-Protokoll.** Modes spawnen Entities (`coin`, `hazard`,
   `powerup`, `zone`, `obstacle`) über `ctx.entities.spawn({ type, x, y, radius, color })`.
   `sessionOsc.ts` synct sie per `/ent/upsert` + `/ent/pos` + `/ent/remove`. Der Receiver
   rendert sie generisch aus `type` + Farbe (`ENTITY_SHAPES` in `receiver.py`).
   **Neue Modes brauchen keine Receiver-Änderung.**

---

## 3. Status aller Phasen

| Phase | Ziel | Status |
|---|---|---|
| 0 | Shell-Refactor | ✅ done |
| 1 | Virtual Play (Debug ohne Hardware) | ✅ done |
| 2 | OSC v2: generisches Entity-Protokoll + Receiver-Renderer | ✅ done |
| 3 | Mode-Registry (`M`-Taste, `config.json`-Persistenz) | ✅ done |
| 4 | Mode 1 – Coin Hunt (Münzen, Hazards, Lives, Powerups) | ✅ done (getunt) |
| 4b | **Node.js/TypeScript-Umbau + Web-UI + Stereo-Testansicht** | ✅ done |
| **5** | **Mode 2 – Co-op Levels (Zielfelder + bewegliche Hindernisse)** | ⬅️ **NÄCHSTER SCHRITT** |
| 6 | Polish (Sound, Balance, Field-Profiles, Attract-Screen) | ⏳ offen |

---

## 4. Phase 5 — Mode 2 (Co-op Levels) · DER NÄCHSTE SCHRITT

### 4.1 Ziel

Kooperativ: beide Spieler müssen **gleichzeitig** auf ihren farbigen Zielfeldern
stehen, um ins nächste Level zu kommen. Zwischen den Levels bewegen sich Hindernisse.

### 4.2 Entscheidungen (bereits abgestimmt)

- **Hindernis-Berührung → Level zurücksetzen** für beide (Spieler laufen physisch
  zurück zu den Startzonen, Countdown, gleiches Level erneut).
- **Zonen-Hold:** beide müssen **gleichzeitig** 1.5 s in ihren Zonen stehen.
- **Kein Timer** (kein Zeitdruck pro Level).

### 4.3 Umsetzung

1. **Neue Datei `sender/src/server/modes/coop.ts`** gegen den Mode-Vertrag in
   `modes/mode.ts`; in `app.ts` registrieren: `createSession({ modes: [coinHunt, coop], … })`.

2. **Kein Timer:** `roundSeconds: null`. Die Session beendet die Round dann nie auf Zeit,
   die Session View hat `secondsLeft: null`, und `sessionOsc.ts` sendet in PLAYING
   `time_left = -1` an den Receiver (Engine-Erweiterung entfällt).

3. **Kleiner Receiver-Fix (`receiver.py`):**
   - `draw_game_hud()` zeichnet den Countdown nur wenn `time_left >= 0`.

4. **Mode-Logik (die Session besitzt WAIT/READY/Countdown/Start Zones):**
   - Die Mode-Instanz hält Level und Run (lebt bis zum nächsten Mode-Wechsel);
     jede Round ist ein neues Round-Objekt aus `startRound(ctx)`.
   - `startRound`: Goal Zones und Obstacles des *aktuellen* Levels spawnen.
   - `update`: beide auf ihren Goal Zones, 1.5 s Hold → Level fertig → Level++
     (bzw. Run komplett → Level 1) → `ctx.endRound({ winner: null, title: "LEVEL 2 GESCHAFFT!" })`.
   - Obstacle-Touch → `ctx.endRound({ winner: null, title: "GETROFFEN!", subtitle: "Nochmal!" })`,
     **ohne** Level zu erhöhen (gleiches Level wird wiederholt).
   - `playerOut` überschreiben: „AUSSERHALB!“ / „Nochmal!“, kein Winner (der
     kompetitive Default „anderer Player gewinnt“ passt nicht zu Co-op).

5. **Level-Daten (normalisiert [0..1]):**
   - Jedes Level = P1-Zone (nx, ny), P2-Zone (nx, ny), Liste von Hindernissen.
   - Hindernis = `{ax, ay, bx, by, speed}` (Patrouille hin/her entlang der Linie).
   - Positionen werden beim Setup mit `fieldBounds()` in mm umgerechnet →
     funktioniert auf 3×7 m **und** 7×7 m.
   - Ziel: 4 Start-Levels als Daten-Array.

6. **Entities:**
   - Zielfeld → `zone` (Ring, Spielerfarbe `C_P1`/`C_P2`, `ZONE_RADIUS_MM = 500`).
   - Hindernis → `obstacle` (Rechteck, `OBS_RADIUS_MM`), Bewegung über `/ent/pos`.

7. **Anzeige:** `display()` → `{ hud: ["LEVEL 1/4"] }`; Ergebnis-Text kommt über `ctx.endRound`.

### 4.4 Konzept-Skizze (Pseudocode)

```ts
export function coop(): Mode {
  let level = 0;                                     // überlebt Rounds, nicht Mode-Wechsel
  return {
    id: "coop", name: "Co-op Levels", roundSeconds: null,   // kein Timer
    startRound(ctx) {
      const zones = spawnGoalZones(ctx, LEVELS[level]);
      const obstacles = spawnObstacles(ctx, LEVELS[level]);
      let hold = 0;
      return {
        update(ctx) {
          moveObstacles(obstacles, ctx.dt);
          if (touchesAny(ctx.positions, obstacles))
            return ctx.endRound({ winner: null, title: "GETROFFEN!", subtitle: "Nochmal!" });
          hold = bothOnGoalZones(ctx.positions, zones) ? hold + ctx.dt : 0;
          if (hold < ZONE_HOLD_S) return;
          const runDone = ++level === LEVELS.length;
          if (runDone) level = 0;
          ctx.endRound({ winner: null, title: runDone ? "ALLE LEVELS GESCHAFFT!" : `LEVEL ${level} GESCHAFFT!` });
        },
        playerOut: (_players, ctx) =>
          ctx.endRound({ winner: null, title: "AUSSERHALB!", subtitle: "Nochmal!" }),
        display: () => ({ hud: [`LEVEL ${level + 1}/${LEVELS.length}`] }),
      };
    },
  };
}
```

---

## 5. Phase 6 — Polish (offen, Ideen)

- Audio/Haptik-Cues (Münze, Treffer, Level-Erfolg).
- Balance von Mode 1 (Hazard-Speed, Powerup-Raten, Lives).
- „Field-Profiles“ im Setup-Modus: mehrere Venue-Layouts speichern (3×7 m, 7×7 m, …).
- Attract/Idle-Screen für die Installation (wenn niemand spielt).
- Optional: OSC-Heartbeat / Reconnect-Robustheit.

---

## 6. Wie bauen & testen

### Sender (Node.js/TypeScript)

```bash
cd sender
npm install
npm run typecheck          # tsc, beide Configs
npm test                   # vitest
npm run build              # Vite-Client + tsc-Server -> dist/
npm run sim                # virtuelle Spieler (WASD = P1, Pfeile = P2), Web-UI :3000
npm start -- --headless    # reiner Daemon, kein Web-UI
```

### Receiver prüfen

```bash
python3 -m py_compile receiver/receiver.py
```

### Smoke-Test Receiver (ohne Hardware, SDL dummy + Fake-OSC)

```bash
# receiver mit Dummy-Video starten, dann OSC-Pakete schicken:
SDL_VIDEODRIVER=dummy BU03_FLIP_180=0 python3 receiver/receiver.py
# in anderem Terminal: pythonosc SimpleUDPClient auf 127.0.0.1:8000
```

### Operator-Shortcuts (Web-UI)

- `V` = Virtual Play, `R` = Reset, `SPACE` = Rundenstart, `M` = Mode wechseln,
  `TAB` = Setup-Modus, `H` = Stereo-Headset-Ansicht (`?view=vr`).

---

## 7. Wichtige Werte zum Nachjustieren (Mode 1)

Alle in `sender/src/server/modes/coinHunt.ts` (`COIN_HUNT`):

| Konstante | Wert | Bedeutung |
| --- | --- | --- |
| `collectRadiusMm` | 300 | Münz-Pickup-Distanz |
| `hazardAfterCoins` | 3 / 6 | Hazard 1 / 2 spawnen nach N Münzen (beide zusammen) |
| `hazardSpeedMmS` | 600 | Hazard-Geschwindigkeit (diagonal, prallt ab) |
| `hazardCatchRadiusMm` | 350 | Treffer-Distanz |
| `startLives` | 3 | Leben pro Spieler |
| `powerupIntervalS` | 8 | Abstand zwischen Powerups |
| `magnetPullMmS` | 700 | Magnet: Coin wird zum Spieler gezogen |
| `magnetS / invisS / freezeS` | 5 / 5 / 4 | Effekt-Dauer |

---

## 8. Git-Hinweise

- Aktiver Branch: `main` (Node-Stack ist gemergt und gepusht).
- Conventional Commits: `feat:`, `fix:`, `refactor:`, `docs:`.
- Session-Log nach Abschluss: `docs/agent-sessions/YYYY-MM-DD-<task>.md`.
