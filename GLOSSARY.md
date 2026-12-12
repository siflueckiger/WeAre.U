# WeAre.U

„Where are you?“ – eine VR-Installation, in der zwei Spieler sich selbst aus der Vogelperspektive als abstrakte Punkte sehen. Der physische Körper im Raum wird zur digitalen Koordinate.

## Installation & Hardware

**Player**:
Eine der zwei Personen, die mit einem **Headset** auf dem **Field** spielen. Immer genau zwei: P1 und P2.
_Avoid_: Spieler, User, Teilnehmer

**Headset**:
Was ein **Player** am Kopf trägt: ein **Tag** plus Display mit dem **Receiver**.
_Avoid_: VR-Brille, Brille, Pi

**Tag**:
Das UWB-Modul auf einem **Headset**, dessen Distanz zu den **Anchors** gemessen wird.
_Avoid_: Sensor, Tracker

**Anchor**:
Eines von vier fest um das **Field** platzierten UWB-Modulen; zusammen spannen sie das Koordinatensystem auf.
_Avoid_: Anker, Basisstation, Beacon

**Field**:
Die physische Spielfläche zwischen den **Anchors**, in der sich die **Player** bewegen.
_Avoid_: Spielfeld, Arena, Venue

**Anchor Layout**:
Die vermessene Lage der vier **Anchors** zueinander; bestimmt Grösse und Form des **Field**.
_Avoid_: Kalibrierung, Field-Profile

**Position**:
Der aus den **Tag**-Distanzen berechnete Ort eines **Players** auf dem **Field**.
_Avoid_: Koordinate, Location

**Sender**:
Das zentrale System, das **Positions** berechnet, die gesamte Spiellogik besitzt und die einzige Quelle der Wahrheit für beide **Headsets** ist.
_Avoid_: Processor, Server, GameEngine (als Hardware-Rolle)

**Receiver**:
Die Software auf einem **Headset**, die nur darstellt, was der **Sender** schickt; sie besitzt keine Spiellogik.
_Avoid_: Client, Renderer

**Operator**:
Die Person, die die Installation über die Web-Oberfläche des **Sender** bedient (Setup, Rundenstart, **Mode**-Wechsel).
_Avoid_: Admin, Spielleiter

**Setup Mode**:
Der Zustand des **Sender**, in dem der **Operator** das **Anchor Layout** und die **Start Zones** festlegt.
_Avoid_: Kalibriermodus, Konfiguration

**Virtual Play**:
Ersatzquelle für **Positions**, bei der die **Players** per Tastatur oder Touch statt über **Tags** gesteuert werden.
_Avoid_: Virtueller Spielmodus, Simulation, Sim-Mode

## Spielablauf

**Session**:
Die fortlaufende Folge von **Rounds** mit dem jeweils gewählten **Mode**, vom Start bis zum Stopp des **Sender**.
_Avoid_: Game, Engine, GameEngine, Spiel

**Round**:
Ein vollständiger Durchlauf von WAIT über READY und PLAYING bis GAMEOVER.
_Avoid_: Game, Match, Partie, Spiel

**Round State**:
Die Phase, in der sich eine **Round** gerade befindet: WAIT, READY, PLAYING oder GAMEOVER.
_Avoid_: GameState, Spielzustand

**Start Zone**:
Der Kreis auf dem **Field**, in dem ein **Player** stehen muss, damit eine **Round** beginnt. Jeder **Player** hat seine eigene.
_Avoid_: Zone, Startfeld, Startposition

**Countdown**:
Die kurze Wartezeit in READY, bevor PLAYING beginnt; verlässt ein **Player** seine **Start Zone**, fällt die **Round** zurück auf WAIT.
_Avoid_: Ready-Timer

**Out of Bounds**:
Ein **Player** steht ausserhalb des **Field**; nach Ablauf einer Frist wird er dafür bestraft. Fehlende **Position** zählt nie als Out of Bounds.
_Avoid_: OOB-Warnung, Grenzverletzung

**Mode**:
Ein austauschbarer Spielinhalt, der festlegt, was während PLAYING passiert; der **Round**-Ablauf selbst gehört nicht zum Mode.
_Avoid_: Spielmodus, GameMode, Spiel

**Winner**:
Der **Player**, der eine **Round** gewonnen hat, oder keiner bei Gleichstand und in kooperativen **Modes**.
_Avoid_: Sieger, roundWinner

## Entities

**Entity**:
Ein sichtbares Objekt auf dem **Field**, das ein **Mode** erzeugt und das kein **Player** ist.
_Avoid_: Objekt, Item, Sprite

**Coin**:
Eine **Entity**, die ein **Player** durch Berühren einsammelt und dafür **Score** erhält.
_Avoid_: Münze, Punkt

**Hazard**:
Eine sich bewegende **Entity**, die bei Berührung jeden **Player** trifft, egal welchen; sie gehört keinem **Player**.
_Avoid_: Enemy, Gegner, Gefahr

**Powerup**:
Eine zeitlich begrenzt liegende **Entity**, die beim Einsammeln einen **Effect** auslöst.
_Avoid_: Bonus, Item

**Goal Zone**:
Ein farbiges Zielfeld, auf dem ein bestimmter **Player** stehen muss, um ein **Level** abzuschliessen.
_Avoid_: Zone, Zielfeld, Target

**Obstacle**:
Eine sich auf festem Weg bewegende **Entity**, deren Berührung das aktuelle **Level** scheitern lässt.
_Avoid_: Hindernis, Wall

## Coin Hunt

**Coin Hunt**:
Der kompetitive **Mode**, in dem beide **Players** **Coins** sammeln und **Hazards** ausweichen.
_Avoid_: Mode 1, Münzjagd

**Score**:
Die Anzahl gesammelter **Coins** eines **Players** in der aktuellen **Round**.
_Avoid_: Punkte, Points

**Life**:
Eine von begrenzt vielen Reserven eines **Players**; verliert er die letzte, gewinnt der andere die **Round**.
_Avoid_: Leben, HP

**Hit**:
Der Verlust eines **Life** durch einen **Hazard** oder durch **Out of Bounds**.
_Avoid_: Treffer, Damage

**Invulnerability**:
Die kurze Zeit nach einem **Hit**, in der ein **Player** keinen weiteren **Hit** erleiden kann.
_Avoid_: Unverwundbarkeit, Schutz, Invuln

**Effect**:
Die befristete Wirkung eines **Powerups** auf einen **Player** oder auf die **Hazards**.
_Avoid_: Buff, Bonus

## Co-op

**Co-op**:
Der kooperative **Mode**, in dem beide **Players** gemeinsam **Levels** abschliessen, ohne Zeitdruck.
_Avoid_: Mode 2, Co-op Levels

**Level**:
Eine konkrete Anordnung von **Goal Zones** und **Obstacles**; in **Co-op** entspricht ein Versuch an einem Level genau einer **Round**.
_Avoid_: Stage, Stufe

**Hold**:
Die Zeit, die beide **Players** gleichzeitig auf ihren **Goal Zones** stehen müssen, damit das **Level** als geschafft gilt.
_Avoid_: Zonen-Hold, Wartezeit

**Run**:
Die Folge aller **Levels** von Anfang bis Ende in **Co-op**.
_Avoid_: Kampagne, Durchgang, Game
