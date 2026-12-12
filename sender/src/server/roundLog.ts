/**
 * One line per Session event worth reading after a field test: Round State
 * changes, Hits, Mode changes and the result of every Round.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { STATE_GAMEOVER, STATE_NAMES, type RoundState } from "../shared/protocol.js";
import type { SessionUpdate } from "./session.js";

export type LogSink = (line: string) => void;

export class RoundLog {
  private lastState: RoundState | null = null;

  constructor(
    private readonly sink: LogSink,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  observe(u: SessionUpdate): void {
    const v = u.view;
    for (const e of u.events) {
      if (e.kind === "modeChanged") {
        this.write(`mode ${e.id} (${e.name})`);
      } else {
        const lives = v.players[e.player].lives;
        this.write(`hit P${e.player + 1}${lives === null ? "" : ` lives=${lives}`}`);
      }
    }

    if (v.state === this.lastState) return;
    const from = this.lastState === null ? "" : `${STATE_NAMES[this.lastState]} -> `;
    this.write(`state ${from}${STATE_NAMES[v.state]}`);
    this.lastState = v.state;

    if (v.state === STATE_GAMEOVER) {
      const winner = v.winner === null ? "none" : `P${v.winner + 1}`;
      const result = v.result ? ` result="${v.result.title} / ${v.result.subtitle}"` : "";
      this.write(
        `round-over mode=${v.mode.id} winner=${winner} score=${v.scores[0]}:${v.scores[1]}${result}`,
      );
    }
  }

  private write(msg: string): void {
    this.sink(`${this.clock().toISOString()} ${msg}`);
  }
}

/** Writes to the console and, if `file` is non-empty, appends to that file. */
export function consoleAndFile(file: string): LogSink {
  if (file !== "") mkdirSync(dirname(file), { recursive: true });
  return (line) => {
    console.log(line);
    if (file === "") return;
    try {
      appendFileSync(file, `${line}\n`);
    } catch {
      /* a full disk must not stop the installation */
    }
  };
}
