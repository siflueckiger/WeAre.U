/**
 * Entity storage owned by the Session. Modes spawn, move and remove Entities
 * through the EntityRegistry in their RoundContext; the Session copies the
 * visible ones into the Session View. Ids are never reused, so a Receiver can
 * key on them safely.
 */
import type { EntityType, Vec3 } from "../shared/protocol.js";
import type { EntityView } from "../shared/types.js";
import type { EntityHandle, EntityRegistry, EntitySpec } from "./modes/mode.js";

class Entity implements EntityHandle {
  visible = true;
  label: string;

  constructor(
    readonly id: number,
    readonly type: EntityType,
    public x: number,
    public y: number,
    readonly radius: number,
    readonly color: Vec3,
    label: string,
  ) {
    this.label = label;
  }
}

export class Entities implements EntityRegistry {
  private readonly byId = new Map<number, Entity>();
  private nextId = 0;

  spawn(spec: EntitySpec): EntityHandle {
    const e = new Entity(
      this.nextId++,
      spec.type,
      spec.x,
      spec.y,
      spec.radius,
      spec.color,
      spec.label ?? "",
    );
    this.byId.set(e.id, e);
    return e;
  }

  remove(entity: EntityHandle): void {
    this.byId.delete(entity.id);
  }

  clear(): void {
    this.byId.clear();
  }

  views(): EntityView[] {
    const out: EntityView[] = [];
    for (const e of this.byId.values()) {
      if (!e.visible) continue;
      out.push({
        id: e.id,
        type: e.type,
        x: e.x,
        y: e.y,
        radius: e.radius,
        color: e.color,
        label: e.label,
      });
    }
    return out;
  }
}
