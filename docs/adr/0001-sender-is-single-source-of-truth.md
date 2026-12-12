# Sender ist die einzige Quelle der Wahrheit, Receiver rendern nur

Die gesamte Spiellogik (Positions-Berechnung, Round States, Modes, Entities, Scores) läuft zentral im **Sender**; die **Receiver** auf den Headsets empfangen per OSC fertige Zustände und zeichnen sie nur. So sehen beide Headsets immer dieselbe Welt (kein Desync zwischen zwei Pis), und Änderungen an Spiellogik oder neuen Modes brauchen kein Redeploy auf die Headsets. OSC über UDP im LAN ist mit ~1–5 ms schnell genug dafür.

## Considered Options

- **Spiellogik auf jedem Pi:** verworfen, weil zwei unabhängige Simulationen auseinanderlaufen und jede Logik-Änderung auf beide Headsets deployt werden müsste.
- **Browser (Chromium) als Receiver statt Pygame:** verworfen, weil der Raspberry Pi 3 nur 1 GB RAM hat — Chromium braucht ~400 MB und 20 s+ Bootzeit, Pygame direkt auf SDL2/KMS ~35 MB, 1 s Start und stabile 60 FPS. Die Stereo-Ansicht ist stattdessen im Web-UI des Senders testbar.

## Consequences

- Neue **Entity**-Typen brauchen nur eine neue Shape im Receiver; neue **Modes** brauchen gar keine Receiver-Änderung (generisches Entity-Protokoll).
- Der Receiver darf keine Spiellogik enthalten und importiert nichts aus dem Sender. Konstanten, die beide kennen müssen (Round States, Start-Zone-Radius), sind dupliziert und als `MUST MATCH` markiert.
- Fällt der Sender aus, steht die ganze Installation.
