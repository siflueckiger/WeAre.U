# OSC-Protokoll: Sender → Receiver

- **Port:** 8000 (UDP)
- **Richtung:** `sender/` (Node.js/TypeScript) sendet, `receiver/` (Pygame, VR-Headsets auf Raspberry Pi 3) empfängt
- **Einheiten:** alle Koordinaten in mm, X/Y im Spielfeld-Koordinatensystem (Anchors definieren es)

## Adressen

| Address | Args | Frequenz | Beschreibung |
| --- | --- | --- | --- |
| `/p1/pos` | x, y (mm), heading (°, optional) | pro Frame | Position Spieler 1 (Tag `0x0000`) |
| `/p2/pos` | x, y (mm), heading (°, optional) | pro Frame | Position Spieler 2 (Tag `0x0001`) |

`heading` ist die **Gehrichtung** (nicht die Blickrichtung), geschätzt aus den letzten Positionen (`sender/src/server/heading.ts`, Issue #27): 0° = +x (Richtung A3), 90° = +y (Richtung A1). Fehlt das Argument, ist die Richtung unbekannt (der Player hat sich noch keine 250 mm bewegt). Im Stand bleibt die letzte Richtung stehen. Receiver zeichnen dann einen Pfeil am Player-Punkt.
| `/ent/upsert` | id, type, x, y, radius, r, g, b, label | bei Spawn/Änderung | Entity anlegen/aktualisieren (`label` optional) |
| `/ent/pos` | id, x, y (mm) | 100 ms (10 Hz) | Entity-Position (bewegte Entities) |
| `/ent/remove` | id | bei Despawn | Entity entfernen |
| `/game/stats` | state, time_left, p1_score, p2_score, winner | 100 ms + sofort bei State-Wechsel | Game-Status; `time_left` = -1: PLAYING ohne Round-Timer; `winner` = 1, 2 oder -1 (kein Winner / unentschieden) |
| `/game/oob` | player (0=P1, 1=P2), seconds_left, active (0/1) | 100 ms | Out-of-bounds-Warnung + Countdown |
| `/game/mode` | mode_id, display_name (Strings) | bei Start/Mode-Wechsel | aktiver Modus |
| `/game/result` | title, subtitle (Strings) | während GAMEOVER | Ergebnis-Anzeige (ersetzt hartkodierten Gewinnertext) |
| `/game/hit` | player (0=P1, 1=P2), seconds | bei Treffer | Roter Blitz + Blinken des getroffenen Spielers |
| `/hud` | line1, line2, … (Strings) | 100 ms (nur PLAYING) | modusspezifischer HUD-Text |
| `/start/p1` | x, y (mm) | bei Config-Änderung/Start/Mode-Wechsel | Startzone P1 |
| `/start/p2` | x, y (mm) | bei Config-Änderung/Start/Mode-Wechsel | Startzone P2 |
| `/anchors` | AX0–AX3, AY0–AY3 (8 floats) | bei Start/Mode-Wechsel/Layout-Änderung | Anchor-Geometrie |

## Entity-Typen (`/ent/upsert`, arg `type`)

> **Protokolländerung 2026-12:** `enemy` heisst jetzt `hazard`. Sender und Receiver müssen zusammen aktualisiert werden; ein alter Receiver zeichnet Hazards sonst als Kreis statt als Quadrat (das Spiel funktioniert weiter).

Receiver rendert Entities generisch aus `type` + Farbe (RGB kommt vom Sender).
Neue Typen brauchen nur eine zusätzliche Shape in `receiver.py` → `ENTITY_SHAPES`.

| type | Shape | Beispiel |
| --- | --- | --- |
| `coin` | Kreis (gefüllt) | Münze |
| `hazard` | Quadrat | Hazard |
| `powerup` | Ring | Powerup |
| `zone` | Ring (Umriss) | Zielfeld |
| `obstacle` | Rechteck | Hindernis |

## Round States (`/game/stats`, arg 1)

| Wert | Name | Bedeutung | `time_left` |
| --- | --- | --- | --- |
| 0 | `WAIT` | Spieler müssen in ihre Startzonen (Radius 250 mm) | – |
| 3 | `READY` | Countdown vor Rundenstart | Countdown-Sekunden |
| 1 | `PLAYING` | Runde läuft | Restzeit in Sekunden |
| 2 | `GAMEOVER` | Gewinneranzeige, Auto-Restart | – |

## Regeln (Sender-seitig)

- **Konstanten müssen in Sender und Receiver übereinstimmen:** Round States, Entity-Typen, `START_ZONE_RADIUS_MM`, Startzonen-Defaults (`MUST MATCH`).
- WAIT → beide Spieler in Startzone → READY (3 s Countdown); verlässt einer die Zone → zurück zu WAIT.
- PLAYING: Round-Timer läuft ab (pro Mode, `roundSeconds`; Coin Hunt 30 s, `null` = kein Timer). Bei Zeitablauf gewinnt standardmässig der höhere Score. GAMEOVER: 10 s Anzeige → automatisch zurück zu WAIT.

## Mode 1 – Coin Hunt (`coinHunt`)

- Münzen einsammeln: `< COLLECT_RADIUS_MM` (300) → Score++; Respawn (Feldrand 500 mm, min. 800 mm zu Spielern, Fairness `|d1-d2| <= 1200 mm`).
- **Hazards:** progressive — 1 roter Hazard nach 3, ein 2. nach 6 (`hazardAfterCoins`) gesammelten Münzen (beide zusammen). Hazards bewegen sich mit `hazardSpeedMmS` (600) diagonal, prallen an den Feldgrenzen ab und bedrohen **beide** Spieler (neutral). Bei Berührung prallt der Hazard ab (kein Teleport).
- **Lives:** je 3 (`startLives`). Hazard-Berührung (`hazardCatchRadiusMm` = 350) → −1 Life + 2 s Unverwundbarkeit. 0 Lives → Runde endet, der andere gewinnt; verlieren beide gleichzeitig das letzte Life → unentschieden.
- **Powerups** (spawnen alle `POWERUP_INTERVAL_S` = 8 s, Lebensdauer 15 s): MAGNET (zieht die nächste gefangene Münze, 5 s), INVIS (Spieler ist 5 s unberührbar für Hazards), FREEZE (Hazards stehen still, 4 s), DOUBLE (Münzen zählen doppelt), LIFE (+1, max 5).
- HUD via `/hud`: Lives beider Spieler + aktive Effekte.

## Mode-Registry (Sender, M-Taste)

- `M` wechselt den aktiven Mode; wird in `sender/config.json` unter `"MODE"` gespeichert.
- Mode-Wechsel sendet `/game/mode` an die Receiver, setzt State auf WAIT und leert Entities.

## Out-of-Bounds (`/game/oob`)

- Session-seitig, gilt in allen Modes: Spieler ausserhalb `fieldBounds()` + `OOB_MARGIN_MM` (400) → Countdown ab `OOB_TIMEOUT_S` (5 s) läuft, bei Rückkehr Reset.
- Countdown = 0 → Hook `Round.playerOut` (alle Players, deren Frist in diesem Tick abläuft). Mode 1 (Coin Hunt) überschreibt ihn: −1 Leben, 2 s Unverwundbarkeit, Countdown startet neu; erst bei 0 Leben endet die Runde (der andere Spieler gewinnt). Ohne Überschreibung (Default) endet die Runde sofort: der andere Player gewinnt, beide gleichzeitig = unentschieden.
- Warnung erscheint auf Sender und Receiver: `GO BACK NOW OR LOSE A LIFE` + Sekunden.
- Kein Positions-Fix → kein Countdown (Tracking-Verlust wird nie bestraft).

## Setup-Modus (Sender, TAB-Taste)

- Anchor-Distanzen eingeben → Auto-Layout; Startzonen per Tag-Capture (Z/X) oder Maus-Drag.
- `V` speichert `sender/config.json`, `R` setzt Standard-Layout 3x7 m zurück.
- Änderungen werden live per `/anchors`, `/start/p1`, `/start/p2` an die Receiver gesynct.
- Standard-Layout: A0=(0,0), A1=(0,3000), A2=(7000,3000), A3=(7000,0); P1_START=(3000,1500), P2_START=(4000,1500).
- **Feste Anchor-Anordnung auf jedem Display** (y zeigt nach oben): A0 unten links, A1 oben links, A2 oben rechts, A3 unten rechts. Standard-Layout und Auto-Layout (A0 im Ursprung, A1 gerade nach oben, A2/A3 rechts) halten sich beide daran. Die Anchors müssen physisch in dieser Reihenfolge stehen (von oben gesehen im Uhrzeigersinn), sonst ist das Bild gespiegelt.
