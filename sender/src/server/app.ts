/**
 * Application orchestrator: owns the tracker, Session, OSC output, serial input
 * and the virtual-play fallback. The WebSocket server drives it and reads
 * snapshots from it.
 */
import {
  DEFAULT_P1_START,
  DEFAULT_P2_START,
  STATE_NAMES,
  STATE_PLAYING,
  STATE_READY,
  STATE_WAIT,
  TAG0_ID,
  TAG1_ID,
  type Vec2,
} from "../shared/protocol.js";
import type {
  ClientMessage,
  GameView,
  PlayerView,
  StatusView,
  VirtualKey,
} from "../shared/types.js";
import { nowMs } from "./clock.js";
import { coinHunt } from "./modes/coinHunt.js";
import { OscClient } from "./osc.js";
import { SerialReader } from "./serial.js";
import {
  createSession,
  type Field,
  type OperatorCommand,
  type Positions,
  type Session,
  type SessionUpdate,
  type SessionView,
} from "./session.js";
import { RoundLog, consoleAndFile } from "./roundLog.js";
import { SessionOscPublisher } from "./sessionOsc.js";
import { SetupMode, type SetupHost } from "./setup.js";
import { Tracker } from "./tracker.js";
import { VirtualTags } from "./virtualTags.js";

export interface AppArgs {
  headless: boolean;
  sim: boolean;
  /** one OSC target per Headset */
  ips: string[];
  /** Round log file; "" = console only */
  logFile: string;
  targetPort: number;
  portHint: string;
  webPort: number;
  fps: number;
}

export type AppMode = "game" | "setup";

export class App implements SetupHost {
  readonly args: AppArgs;
  tracker: Tracker;
  osc: OscClient;
  session: Session;
  private sessionOsc: SessionOscPublisher;
  private roundLog: RoundLog;
  /** Headsets that boot after the Sender still get Mode, Start Zones and Anchors. */
  static CONFIG_RESEND_MS = 2000;
  private lastConfigMs = Number.NEGATIVE_INFINITY;
  startZones: [Vec2, Vec2] = [
    [DEFAULT_P1_START[0], DEFAULT_P1_START[1]],
    [DEFAULT_P2_START[0], DEFAULT_P2_START[1]],
  ];
  setup: SetupMode;
  virtual: VirtualTags;
  serial: SerialReader;

  appMode: AppMode = "game";
  serialStatus = "searching";
  private fps = 0;
  private fpsFrames = 0;
  private fpsLastMs = nowMs();

  constructor(args: AppArgs) {
    this.args = args;
    this.tracker = new Tracker();
    this.osc = new OscClient({ ips: args.ips, port: args.targetPort, enabled: true });
    this.sessionOsc = new SessionOscPublisher(this.osc);
    this.roundLog = new RoundLog(consoleAndFile(args.logFile));
    this.session = createSession({ modes: [coinHunt], field: this.field(), now: nowMs() });
    this.virtual = new VirtualTags(this.tracker, this.osc, this.startZones[0], this.startZones[1]);
    this.setup = new SetupMode(this);
    this.serial = new SerialReader({
      onFrame: (f) => this.onFrame(f.tagid, f.mask, f.kalman),
      onStatus: (t) => {
        this.serialStatus = t;
      },
      portHint: args.portHint,
    });
  }

  // ============================ startup ============================
  start(): void {
    this.setup.loadConfig();
    this.virtual.setZones(this.startZones[0], this.startZones[1]);
    this.sendConfig();
    if (this.args.sim) this.virtual.enable();
    this.serial.start();
  }

  shutdown(): void {
    this.serial.stop();
    this.osc.close();
  }

  // ============================ serial ============================
  onFrame(tagid: number, mask: number, kalman: number[]): void {
    if (this.virtual.on) return;
    this.tracker.handleFrame(tagid, mask, kalman);
    if (tagid === TAG0_ID || tagid === TAG1_ID) {
      const t = this.tracker.tags.get(tagid);
      if (t !== undefined && t.pos !== null) {
        this.osc.pos(tagid, t.pos[0], t.pos[1], t.heading.heading);
      }
    }
  }

  // ============================ per-frame ============================
  update(): void {
    this.virtual.update();
    const now = nowMs();
    if (this.appMode === "game") {
      this.publish(this.session.tick({ now, positions: this.positions(), field: this.field() }), now);
    }
    if (now - this.lastConfigMs >= App.CONFIG_RESEND_MS) this.sendConfig();
    this.tickFps();
  }

  private tickFps(): void {
    this.fpsFrames += 1;
    const now = nowMs();
    if (now - this.fpsLastMs >= 1000) {
      this.fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsLastMs));
      this.fpsFrames = 0;
      this.fpsLastMs = now;
    }
  }

  // ============================ app mode ============================
  setAppMode(mode: AppMode): void {
    if (mode === this.appMode) return;
    this.appMode = mode;
    this.command({ kind: "reset" });
    if (mode === "game") this.sendConfig();
  }

  toggleAppMode(): void {
    this.setAppMode(this.appMode === "game" ? "setup" : "game");
  }

  // ============================ commands ============================
  handleClientMessage(msg: ClientMessage): void {
    switch (msg.type) {
      case "mode":
        this.setAppMode(msg.mode);
        break;
      case "reset":
        this.command({ kind: "reset" });
        if (this.virtual.on) this.virtual.resetPlayers();
        console.log("round reset (R)");
        break;
      case "start":
        this.command({ kind: "startRound" });
        break;
      case "nextMode":
        this.command({ kind: "nextMode" });
        break;
      case "virtual":
        if (msg.on === this.virtual.on) break;
        this.command({ kind: "reset" });
        this.virtual.setZones(this.startZones[0], this.startZones[1]);
        if (msg.on) this.virtual.enable();
        else this.virtual.disable();
        break;
      case "keys":
        this.virtual.setKeys(msg.keys as VirtualKey[]);
        break;
      case "filters":
        if (msg.clamp !== undefined) this.tracker.useSpeedClamp = msg.clamp;
        if (msg.ema !== undefined) this.tracker.useEma = msg.ema;
        if (msg.alpha !== undefined) this.tracker.smoothAlpha = msg.alpha;
        break;
      case "setup.setDistances": {
        const next = [0, 0, 0, 0, 0, 0];
        for (let i = 0; i < 6; i++) next[i] = Number(msg.distances[i]) || 0;
        this.setup.anchorD = next;
        break;
      }
      case "setup.applyLayout":
        this.setup.applyLayout();
        break;
      case "setup.standardLayout":
        this.setup.standardLayout();
        break;
      case "setup.dragAnchor":
        this.setup.setAnchor(msg.index, [msg.x, msg.y], msg.commit);
        break;
      case "setup.dragZone":
        this.setup.setZone(msg.player, [msg.x, msg.y], msg.commit);
        break;
      case "setup.captureZone":
        this.setup.captureZone(msg.player);
        break;
      case "setup.save":
        this.setup.saveConfig();
        break;
    }
  }

  // ============================ Session ============================
  private command(cmd: OperatorCommand): SessionUpdate {
    const now = nowMs();
    const u = this.session.command(cmd, now);
    this.publish(u, now);
    return u;
  }

  private publish(u: SessionUpdate, now: number): void {
    this.sessionOsc.publish(u, now);
    this.roundLog.observe(u);
  }

  private positions(): Positions {
    return [this.tracker.tags.get(TAG0_ID)?.pos ?? null, this.tracker.tags.get(TAG1_ID)?.pos ?? null];
  }

  private field(): Field {
    return { bounds: this.tracker.fieldBounds(), startZones: this.startZones };
  }

  /** One-shot config the Headsets need: Mode, Start Zones, Anchor Layout. */
  private sendConfig(): void {
    this.lastConfigMs = nowMs();
    const { id, name } = this.session.view.mode;
    this.osc.mode(id, name);
    this.sendStartZones();
    this.sendAnchors();
  }

  // ============================ SetupHost ============================
  sendAnchors(): void {
    this.osc.anchors(this.tracker.ax, this.tracker.ay);
  }

  sendStartZones(): void {
    this.osc.startZones(this.startZones[0], this.startZones[1]);
  }

  selectMode(id: string): void {
    this.command({ kind: "selectMode", id });
  }

  modeId(): string {
    return this.session.view.mode.id;
  }

  // ============================ snapshots ============================
  snapshot(): { game: GameView; status: StatusView } {
    const now = nowMs();
    const v = this.session.view;
    const game: GameView = {
      state: v.state,
      stateName: STATE_NAMES[v.state] ?? "?",
      timeLeft: v.secondsLeft ?? 0,
      centerValue: centerValue(v),
      p1Score: v.scores[0],
      p2Score: v.scores[1],
      winner: v.winner === null ? -1 : v.winner + 1,
      modeId: v.mode.id,
      modeName: v.mode.name,
      hudLines: v.hud,
      resultTitle: v.result?.title ?? null,
      resultSubtitle: v.result?.subtitle ?? null,
      players: [this.buildPlayer(v, 0, now), this.buildPlayer(v, 1, now)],
      oob: [
        { seconds: v.players[0].outOfBounds.secondsLeft, active: v.players[0].outOfBounds.active },
        { seconds: v.players[1].outOfBounds.secondsLeft, active: v.players[1].outOfBounds.active },
      ],
      entities: v.entities,
      anchors: { ax: [...this.tracker.ax], ay: [...this.tracker.ay] },
      startZones: [[...this.startZones[0]], [...this.startZones[1]]],
    };

    let unknownTagId: number | null = null;
    for (const id of this.tracker.seenIds) {
      if (id !== TAG0_ID && id !== TAG1_ID) {
        unknownTagId = id;
        break;
      }
    }

    const status: StatusView = {
      serialConnected: this.serial.isConnected(),
      serialPort: this.serial.portName,
      serialStatus: this.serialStatus,
      oscIp: this.osc.ips.join(", "),
      oscPort: this.osc.port,
      oscSent: this.osc.sent,
      frames: this.tracker.frames,
      fps: this.fps,
      lastFrameAgeMs: this.tracker.lastFrameMs ? now - this.tracker.lastFrameMs : -1,
      unknownTagId,
      virtual: this.virtual.on,
      appMode: this.appMode,
      useSpeedClamp: this.tracker.useSpeedClamp,
      useEma: this.tracker.useEma,
      smoothAlpha: this.tracker.smoothAlpha,
      anchorDistances: [...this.setup.anchorD],
      setup: {
        active: this.appMode === "setup",
        distances: [...this.setup.anchorD],
        status: this.setup.status,
      },
    };

    return { game, status };
  }

  private buildPlayer(v: SessionView, id: 0 | 1, now: number): PlayerView {
    const tag = this.tracker.tags.get(id === 0 ? TAG0_ID : TAG1_ID);
    const p = v.players[id];
    return {
      id,
      pos: tag?.pos ?? null,
      trail: tag?.trail.map((q) => [q[0], q[1]] as Vec2) ?? [],
      heading: tag?.heading.heading ?? null,
      speed: tag?.speedMs ?? 0,
      lastFixAgeMs: tag && tag.lastFixMs ? now - tag.lastFixMs : -1,
      lives: p.lives ?? -1,
      effects: p.effects,
      inZone: p.inStartZone,
      invuln: p.invulnerableS,
    };
  }
}

/** The big centre text of the Operator HUD. */
function centerValue(v: SessionView): string {
  if (v.state === STATE_WAIT) {
    return v.players.every((p) => p.inStartZone) ? "STARTING" : "WAITING";
  }
  if (v.state === STATE_READY) return String(v.secondsLeft ?? "");
  if (v.state === STATE_PLAYING) return v.secondsLeft === null ? "" : `${v.secondsLeft}s`;
  return "GAME OVER";
}
