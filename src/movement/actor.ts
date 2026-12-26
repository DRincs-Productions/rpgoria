import type { CharacterMapElement } from "@/characters/CharacterMapStoredClass";
import { config } from "@/core/config";
import { store, type SpatialData } from "@/core/state";
import { type RoomMap, cellSize, overlaps, toCell } from "@/maps";
import type {
    DestinationMarker,
    Direction,
    MoveToCancelReason,
    MoveToResult,
    MovementModel,
    Rect,
    Vector,
} from "@/types";

export interface DirectionCommand {
    kind: "direction";
    vector: Vector;
    model: MovementModel;
}

export interface MoveToCommand {
    kind: "moveTo";
    target: Vector;
    model: MovementModel;
    /** The points still to reach. `undefined` when the path must be found. */
    path?: Vector[];
    /** The path ends at the point nearest to the target. */
    toNearest: boolean;
    /** Seconds spent waiting for other characters to clear the way. */
    waited: number;
    /** Seconds before looking for a path again. */
    cooldown: number;
    end: (result: MoveToResult) => void;
    /** Shown at the destination. */
    marker?: DestinationMarker;
    /** Given by a behavior, not by the game: `moveToCompleted` is not emitted. */
    silent?: boolean;
}

/** The movement towards a character, which can move in the meantime. */
export interface Pursuit {
    targetId: string;
    distance: number;
    model: MovementModel;
    command?: MoveToCommand;
    /** The step to the side in progress: it is completed even if there is already enough space. */
    aside?: MoveToCommand;
    /** The cell of the target when the path was found. */
    goal?: string;
    /** When the path can be looked for again. */
    nextPlan: number;
    waited: number;
    near: boolean;
    moved: boolean;
    /** Only for `movement.approach`, which ends when the target is reached. */
    end?: (result: MoveToResult) => void;
}

export interface Step {
    from: Vector;
    to: Vector;
    elapsed: number;
    duration: number;
    model: MovementModel;
}

/** The runtime state of a registered character. Nothing here is saved. */
export interface Actor {
    readonly id: string;
    element: CharacterMapElement;
    /** Whether it occupies a position in the current room. */
    present: boolean;
    /** No valid position was found: don't look for it again until something changes. */
    unplaceable: boolean;
    visual: Vector;
    velocity: Vector;
    moving: boolean;
    movementId: string | null;
    /** Free mode: the current speed, while accelerating. */
    speed: number;
    command?: DirectionCommand | MoveToCommand;
    step?: Step;
    /** Grid mode: the last direction pressed during a step. */
    buffered?: { vector: Vector; model: MovementModel; at: number };
    /** The characters touched, and whether they block this one. */
    contacts: Map<string, boolean>;
    blockedBy?: string;
    locked: boolean;
    /** The `movement.approach` in progress. */
    approach?: Pursuit;
    /** The state of the behavior described by `source`. */
    behavior?: { source: object; pursuit?: Pursuit; command?: MoveToCommand; wait: number };
    /** The pending teleport. */
    teleport?: object;
    /** Seconds before the next point of the route. */
    routeWait: number;
    /** Changes at each command, to recognize the obsolete asynchronous requests. */
    serial: number;
    serialReason: MoveToCancelReason;
    whenStopped: (() => void)[];
}

/** The registered characters, in registration order. */
export const actors = new Map<string, Actor>();

export const DEFAULT_SPATIAL: SpatialData = { x: 0, y: 0, facing: "down", rotation: Math.PI / 2 };

export function createActor(element: CharacterMapElement): Actor {
    return {
        id: element.characterId,
        element,
        present: false,
        unplaceable: false,
        visual: { x: 0, y: 0 },
        velocity: { x: 0, y: 0 },
        moving: false,
        movementId: null,
        speed: 0,
        contacts: new Map(),
        locked: false,
        routeWait: 0,
        serial: 0,
        serialReason: "replaced",
        whenStopped: [],
    };
}

export const VECTORS: Record<Direction, Vector> = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
};

export function rotationOf(direction: Direction) {
    return Math.atan2(VECTORS[direction].y, VECTORS[direction].x);
}

/** The position of a character. Created with the initial facing the first time. */
export function spatialOf(actor: Actor): SpatialData {
    let data = store.data.characters[actor.id];
    if (!data) {
        const facing = actor.element.facing ?? "down";
        data = { ...DEFAULT_SPATIAL, facing, rotation: rotationOf(facing) };
        store.data.characters[actor.id] = data;
    }
    return data;
}

/** It can't start any movement: it is locked, or someone is interacting with it. */
export function isHeld(actor: Actor) {
    return actor.locked || actor.id in store.data.interactions;
}

/** Where the character is, or where its current step ends. */
export function destinationOf(actor: Actor): Vector {
    return actor.step?.to ?? spatialOf(actor);
}

export function isSolid(actor: Actor) {
    return actor.element.solid ?? config.solidCharacters;
}

/** The four-direction facing of a movement: the main axis, or the previous one on a perfect diagonal. */
export function facingOf(vector: Vector, previous: Direction): Direction {
    const x = Math.abs(vector.x);
    const y = Math.abs(vector.y);
    const horizontal = vector.x > 0 ? "right" : "left";
    const vertical = vector.y > 0 ? "down" : "up";
    if (Math.abs(x - y) < 1e-6) {
        return previous === vertical ? vertical : horizontal;
    }
    return x > y ? horizontal : vertical;
}

/** Grid mode: the cells occupied by a character placed in a cell. */
export function cellsAt(actor: Actor, cell: Vector, map: RoomMap | undefined): Vector[] {
    const { footprint } = actor.element;
    let columns = 1;
    let rows = 1;
    if (footprint) {
        const size = cellSize(map);
        const inPixels = footprint.unit === "pixel";
        columns = Math.max(1, Math.ceil(footprint.width / (inPixels ? size.width : 1)));
        rows = Math.max(1, Math.ceil(footprint.height / (inPixels ? size.height : 1)));
    }
    const left = cell.x - Math.floor((columns - 1) / 2);
    const top = cell.y - Math.floor((rows - 1) / 2);
    const cells: Vector[] = [];
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            cells.push({ x: left + column, y: top + row });
        }
    }
    return cells;
}

/** Free mode: the area occupied by a character placed in a position. */
export function areaAt(actor: Actor, position: Vector, map: RoomMap | undefined): Rect {
    const size = cellSize(map);
    const { footprint } = actor.element;
    const inCells = footprint?.unit === "cell";
    const width = footprint ? footprint.width * (inCells ? size.width : 1) : size.width * 0.6;
    const height = footprint ? footprint.height * (inCells ? size.height : 1) : size.height * 0.4;
    return { x: position.x - width / 2, y: position.y - height / 2, width, height };
}

/** Whether two characters occupy the same space, if the first one is placed in `position`. */
export function touches(
    actor: Actor,
    position: Vector,
    other: Actor,
    map: RoomMap | undefined,
): boolean {
    if (config.mode === "free") {
        return overlaps(areaAt(actor, position, map), areaAt(other, spatialOf(other), map));
    }
    const occupied = cellsAt(other, toCell(spatialOf(other), map), map);
    if (other.step) {
        // Both the cell it is leaving and the one it is reaching are reserved.
        occupied.push(...cellsAt(other, toCell(other.step.to, map), map));
    }
    return cellsAt(actor, toCell(position, map), map).some((a) =>
        occupied.some((b) => a.x === b.x && a.y === b.y),
    );
}

/**
 * The space between two characters, if the first one is placed in `position`: cells in grid mode
 * (1 is side by side), pixels in free mode.
 */
export function gapBetween(
    actor: Actor,
    position: Vector,
    other: Actor,
    map: RoomMap | undefined,
): number {
    const target = destinationOf(other);
    if (config.mode === "free") {
        const a = areaAt(actor, position, map);
        const b = areaAt(other, target, map);
        return Math.hypot(
            Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width),
            Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height),
        );
    }
    const occupied = cellsAt(other, toCell(target, map), map);
    return Math.min(
        ...cellsAt(actor, toCell(position, map), map).flatMap((a) =>
            occupied.map((b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)),
        ),
    );
}

/** Whether the walls of a room leave space for a character. */
export function fitsInMap(actor: Actor, position: Vector, map: RoomMap | undefined): boolean {
    if (!map) {
        return true;
    }
    return config.mode === "free"
        ? map.isAreaFree(areaAt(actor, position, map))
        : cellsAt(actor, toCell(position, map), map).every((c) => map.isCellFree(c.x, c.y));
}
