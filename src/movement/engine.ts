import { config } from "@/core/config";
import { store } from "@/core/state";
import { cellCenter, cellSize, getRoomMap, type RoomMap, toCell } from "@/maps";
import type { MoveToCancelReason, MoveToResult, MovementModel, Vector } from "@/types";
import {
    type Actor,
    actors,
    areaAt,
    facingOf,
    fitsInMap,
    destinationOf,
    isHeld,
    isSolid,
    type MoveToCommand,
    spatialOf,
    touches,
    VECTORS,
} from "./actor";
import { applyEase } from "./ease";
import { emit } from "./events";
import { findPath } from "./pathfinding";

/** How long a direction pressed during a step is remembered. */
const BUFFER_SECONDS = 0.15;
/** How long `moveTo` waits for the other characters before going to the nearest point. */
const MAX_WAIT_SECONDS = 3;
const RETRY_SECONDS = 0.25;
/** Without a map, how many cells around the start and the goal are explored. */
const OPEN_FIELD_MARGIN = 10;

/** The room being simulated, and the seconds simulated so far. */
export const world = {
    /** `null` before the first room is entered. */
    roomId: null as string | undefined | null,
    /** Whether the characters have been placed in the room. */
    ready: false,
    clock: 0,
    /** Changes when a game is loaded, cleared or initialized again. */
    session: 0,
};

export function currentMap(): RoomMap | undefined {
    return getRoomMap(world.roomId ?? undefined);
}

function others(actor: Actor): Actor[] {
    return [...actors.values()].filter((other) => other !== actor && other.present);
}

/* Orientation */

export function turn(actor: Actor, vector: Vector) {
    const spatial = spatialOf(actor);
    spatial.rotation = Math.atan2(vector.y, vector.x);
    const from = spatial.facing;
    const to = facingOf(vector, from);
    if (from !== to) {
        spatial.facing = to;
        emit("facingChanged", { characterId: actor.id, from, to });
    }
}

/* Collisions */

/** Whoever follows a character never blocks its way, or it could close it in a corner. */
function isObstacle(actor: Actor, other: Actor) {
    const behavior = store.data.behaviors[other.id];
    const isFollower = behavior?.kind === "follow" && behavior.targetId === actor.id;
    return isSolid(actor) && isSolid(other) && !isFollower;
}

function blocks(actor: Actor, other: Actor): boolean {
    const known = actor.contacts.get(other.id);
    if (known !== undefined) {
        return known;
    }
    const willBlock = isObstacle(actor, other);
    let prevented = false;
    const decision = emit("characterEncounter", {
        characterId: actor.id,
        otherId: other.id,
        willBlock,
        preventDefault: () => {
            prevented = true;
        },
    });
    const block = decision.block ?? (prevented ? false : willBlock);
    actor.contacts.set(other.id, block);
    return block;
}

type Obstacle = { by: "map" } | { by: "character"; otherId: string };

/** What prevents the character from moving to a position, asking the encounter handlers. */
function obstacleAt(actor: Actor, to: Vector, touched: Set<string>): Obstacle | undefined {
    const map = currentMap();
    if (!fitsInMap(actor, to, map)) {
        return { by: "map" };
    }
    const from = spatialOf(actor);
    let obstacle: Obstacle | undefined;
    for (const other of others(actor)) {
        if (!touches(actor, to, other, map)) {
            continue;
        }
        touched.add(other.id);
        // If they already overlap, let them separate.
        if (blocks(actor, other) && !touches(actor, from, other, map)) {
            obstacle ??= { by: "character", otherId: other.id };
        }
    }
    return obstacle;
}

function forgetContacts(actor: Actor, touched: Set<string>) {
    for (const id of [...actor.contacts.keys()]) {
        if (!touched.has(id)) {
            actor.contacts.delete(id);
        }
    }
}

function reportBlocked(actor: Actor, obstacle: Obstacle) {
    const spatial = spatialOf(actor);
    const key = `${spatial.facing}:${obstacle.by === "map" ? "" : obstacle.otherId}`;
    if (actor.blockedBy !== key) {
        actor.blockedBy = key;
        emit("movementBlocked", {
            characterId: actor.id,
            direction: spatial.facing,
            ...obstacle,
        });
    }
}

/** Whether a character can stay in a position. */
export function isValidPosition(
    actor: Actor,
    position: Vector,
    map: RoomMap | undefined,
    withCharacters: boolean,
    ignored?: Actor,
): boolean {
    return (
        fitsInMap(actor, position, map) &&
        !(withCharacters && isOccupied(actor, position, map, ignored))
    );
}

function isOccupied(
    actor: Actor,
    position: Vector,
    map: RoomMap | undefined,
    ignored: Actor | undefined,
) {
    return others(actor).some(
        (other) =>
            other !== ignored &&
            (actor.contacts.get(other.id) ?? isObstacle(actor, other)) &&
            touches(actor, position, other, map),
    );
}

/** The position itself if it is valid, or the center of the nearest valid cell. */
export function nearestValidPosition(
    actor: Actor,
    position: Vector,
    map: RoomMap | undefined,
    withCharacters: boolean,
): Vector | undefined {
    const cell = toCell(position, map);
    const exact = config.mode === "grid" ? cellCenter(cell, map) : { x: position.x, y: position.y };
    if (isValidPosition(actor, exact, map, withCharacters)) {
        return exact;
    }
    const left = map ? 0 : cell.x - OPEN_FIELD_MARGIN;
    const top = map ? 0 : cell.y - OPEN_FIELD_MARGIN;
    const right = map ? map.columns - 1 : cell.x + OPEN_FIELD_MARGIN;
    const bottom = map ? map.rows - 1 : cell.y + OPEN_FIELD_MARGIN;
    let best: Vector | undefined;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
            const candidate = cellCenter({ x, y }, map);
            const distance = Math.hypot(candidate.x - position.x, candidate.y - position.y);
            if (distance < bestDistance && isValidPosition(actor, candidate, map, withCharacters)) {
                best = candidate;
                bestDistance = distance;
            }
        }
    }
    return best;
}

/* Paths */

interface Plan {
    path: Vector[];
    reaches: boolean;
}

/**
 * Find a path from where the character is, or from where its current step ends.
 * @param ignored A character that is not an obstacle, because it is the one to reach.
 */
export function plan(actor: Actor, target: Vector, withCharacters: boolean, ignored?: Actor): Plan {
    const map = currentMap();
    const grid = config.mode === "grid";
    const from = destinationOf(actor);
    const start = toCell(from, map);
    const goal = toCell(target, map);
    const exactIsFree = isValidPosition(actor, target, map, withCharacters, ignored);
    const { cells, reachesGoal } = findPath({
        start,
        goal,
        diagonals: !grid,
        bounds: map
            ? { left: 0, top: 0, right: map.columns - 1, bottom: map.rows - 1 }
            : {
                  left: Math.min(start.x, goal.x) - OPEN_FIELD_MARGIN,
                  top: Math.min(start.y, goal.y) - OPEN_FIELD_MARGIN,
                  right: Math.max(start.x, goal.x) + OPEN_FIELD_MARGIN,
                  bottom: Math.max(start.y, goal.y) + OPEN_FIELD_MARGIN,
              },
        isFree: (cell) =>
            (exactIsFree && cell.x === goal.x && cell.y === goal.y) ||
            isValidPosition(actor, cellCenter(cell, map), map, withCharacters, ignored),
    });
    const path = cells.map((cell) => cellCenter(cell, map));
    const reaches = reachesGoal && exactIsFree;
    if (grid) {
        return { path, reaches };
    }
    if (reaches) {
        path.pop();
        if (path.length > 0 || Math.hypot(target.x - from.x, target.y - from.y) > 0) {
            path.push({ x: target.x, y: target.y });
        }
    }
    return { path: straighten(actor, from, path, map, withCharacters, ignored), reaches };
}

/** Remove the points that can be skipped by walking in a straight line. */
function straighten(
    actor: Actor,
    from: Vector,
    path: Vector[],
    map: RoomMap | undefined,
    withCharacters: boolean,
    ignored: Actor | undefined,
): Vector[] {
    const result: Vector[] = [];
    let anchor: Vector = from;
    for (let i = 0; i < path.length; i++) {
        const next = path[i + 1];
        if (next && isLineFree(actor, anchor, next, map, withCharacters, ignored)) {
            continue;
        }
        result.push(path[i]);
        anchor = path[i];
    }
    return result;
}

function isLineFree(
    actor: Actor,
    from: Vector,
    to: Vector,
    map: RoomMap | undefined,
    withCharacters: boolean,
    ignored: Actor | undefined,
) {
    const area = areaAt(actor, from, map);
    const samples = Math.ceil(
        Math.hypot(to.x - from.x, to.y - from.y) /
            Math.max(1, Math.min(area.width, area.height) / 4),
    );
    for (let i = 1; i <= samples; i++) {
        const point = {
            x: from.x + ((to.x - from.x) * i) / samples,
            y: from.y + ((to.y - from.y) * i) / samples,
        };
        if (!isValidPosition(actor, point, map, withCharacters, ignored)) {
            return false;
        }
    }
    return true;
}

/** Make sure `moveTo` has a path. Returns `false` if it is waiting, or if it ended. */
function ensurePath(actor: Actor, command: MoveToCommand): boolean {
    if (command.path) {
        return true;
    }
    if (command.cooldown > 0) {
        return false;
    }
    const found = plan(actor, command.target, true);
    if (found.reaches) {
        command.path = found.path;
        command.toNearest = false;
        showMarker(command, command.target);
        return true;
    }
    if (command.waited < MAX_WAIT_SECONDS && plan(actor, command.target, false).reaches) {
        // Only other characters are in the way: they may move.
        command.cooldown = RETRY_SECONDS;
        return false;
    }
    if (found.path.length === 0) {
        endMoveTo(actor, command, {
            status: command.toNearest ? "reached_nearest" : "unreachable",
        });
        return false;
    }
    command.path = found.path;
    command.toNearest = true;
    showMarker(command, found.path[found.path.length - 1]);
    return true;
}

export function showMarker({ marker }: MoveToCommand, { x, y }: Vector) {
    if (marker) {
        marker.x = x;
        marker.y = y;
        marker.visible = true;
    }
}

export function endMoveTo(actor: Actor, command: MoveToCommand, result: MoveToResult) {
    if (actor.command === command) {
        actor.command = undefined;
    }
    if (command.marker) {
        command.marker.visible = false;
    }
    command.end(result);
    if (result.status !== "cancelled" && !command.silent) {
        emit("moveToCompleted", { characterId: actor.id, target: { ...command.target }, result });
    }
}

function arrive(actor: Actor, command: MoveToCommand) {
    endMoveTo(actor, command, { status: command.toNearest ? "reached_nearest" : "reached" });
}

/** Cancel the current command. The step in progress, if any, is completed. */
export function cancelCommand(actor: Actor, reason: MoveToCancelReason) {
    const { command } = actor;
    actor.command = undefined;
    actor.buffered = undefined;
    if (command?.kind === "moveTo") {
        endMoveTo(actor, command, { status: "cancelled", reason });
    }
    const { approach } = actor;
    actor.approach = undefined;
    approach?.end?.({ status: "cancelled", reason });
}

/** Stop immediately, even in the middle of a step: the character goes back to its logical position. */
export function halt(actor: Actor, reason: MoveToCancelReason) {
    cancelCommand(actor, reason);
    actor.behavior = undefined;
    const wasMoving = actor.moving;
    actor.step = undefined;
    actor.speed = 0;
    actor.moving = false;
    actor.movementId = null;
    actor.velocity = { x: 0, y: 0 };
    actor.contacts.clear();
    actor.blockedBy = undefined;
    const { x, y } = spatialOf(actor);
    actor.visual = { x, y };
    if (wasMoving) {
        emit("movementEnd", { characterId: actor.id, position: { x, y } });
    }
    releaseWaiters(actor);
}

function releaseWaiters(actor: Actor) {
    for (const resolve of actor.whenStopped.splice(0)) {
        resolve();
    }
}

/* Movement */

function moveLogical(actor: Actor, to: Vector) {
    const spatial = spatialOf(actor);
    const from = { x: spatial.x, y: spatial.y };
    spatial.x = to.x;
    spatial.y = to.y;
    const map = currentMap();
    emit("positionChanged", {
        characterId: actor.id,
        from,
        to: { x: to.x, y: to.y },
        fromCell: toCell(from, map),
        toCell: toCell(to, map),
    });
    onMoved?.(actor);
}

let onMoved: ((actor: Actor) => void) | undefined;
/** Called after each change of position due to a movement. */
export function setOnMoved(handler: (actor: Actor) => void) {
    onMoved = handler;
}

function markMoving(actor: Actor, model: MovementModel) {
    actor.movementId = model.id;
    actor.blockedBy = undefined;
    if (!actor.moving) {
        actor.moving = true;
        const { x, y } = spatialOf(actor);
        emit("movementStart", {
            characterId: actor.id,
            position: { x, y },
            movementId: model.id,
        });
    }
}

/** Grid mode: try to start a step. */
function startStep(actor: Actor, vector: Vector, model: MovementModel): boolean {
    turn(actor, vector);
    const map = currentMap();
    const size = cellSize(map);
    const { x, y } = spatialOf(actor);
    const to = { x: x + vector.x * size.width, y: y + vector.y * size.height };
    const touched = new Set<string>();
    const obstacle = obstacleAt(actor, to, touched);
    forgetContacts(actor, touched);
    // A handler may have moved, or removed, the character.
    if (actor.step || !actor.present || actors.get(actor.id) !== actor) {
        return false;
    }
    if (obstacle) {
        reportBlocked(actor, obstacle);
        return false;
    }
    actor.step = {
        from: { x, y },
        to,
        elapsed: 0,
        duration: Math.hypot(to.x - x, to.y - y) / Math.max(1, model.speed),
        model,
    };
    markMoving(actor, model);
    return true;
}

/** Grid mode: start what the character has to do, if it is not already in the middle of a step. */
export function startNextStep(actor: Actor): boolean {
    if (actor.step || isHeld(actor) || !actor.present || !world.ready) {
        return false;
    }
    const { command, buffered } = actor;
    actor.buffered = undefined;
    if (command?.kind === "moveTo") {
        if (!ensurePath(actor, command) || actor.command !== command || !command.path) {
            return false;
        }
        const next = command.path[0];
        if (!next) {
            arrive(actor, command);
            return false;
        }
        const { x, y } = spatialOf(actor);
        const vector = { x: Math.sign(next.x - x), y: Math.sign(next.y - y) };
        if (startStep(actor, vector, command.model)) {
            command.path.shift();
            return true;
        }
        // Something is in the way: look for another path.
        command.path = undefined;
        command.cooldown = RETRY_SECONDS;
        return false;
    }
    if (command) {
        return startStep(actor, command.vector, command.model);
    }
    if (buffered && world.clock - buffered.at <= BUFFER_SECONDS) {
        return startStep(actor, buffered.vector, buffered.model);
    }
    return false;
}

function updateGrid(actor: Actor, deltaTime: number) {
    let time = deltaTime;
    // More than one step can fit in a single update.
    while (actor.present) {
        const { step } = actor;
        if (!step) {
            if (!startNextStep(actor)) {
                break;
            }
            continue;
        }
        const remaining = step.duration - step.elapsed;
        if (time < remaining) {
            step.elapsed += time;
            const progress = applyEase(step.model.ease, step.elapsed / step.duration);
            actor.visual = {
                x: step.from.x + (step.to.x - step.from.x) * progress,
                y: step.from.y + (step.to.y - step.from.y) * progress,
            };
            return;
        }
        time -= remaining;
        actor.step = undefined;
        actor.visual = { ...step.to };
        moveLogical(actor, step.to);
        const { command } = actor;
        if (command?.kind === "moveTo" && command.path?.length === 0) {
            arrive(actor, command);
        }
    }
}

/** Free mode: move along one axis, up to the obstacle. */
function slide(actor: Actor, delta: Vector, touched: Set<string>): Obstacle | undefined {
    const spatial = spatialOf(actor);
    const at = (part: number) => ({
        x: spatial.x + delta.x * part,
        y: spatial.y + delta.y * part,
    });
    const obstacle = obstacleAt(actor, at(1), touched);
    let part = 1;
    if (obstacle) {
        let low = 0;
        let high = 1;
        for (let i = 0; i < 8; i++) {
            const middle = (low + high) / 2;
            if (isValidPosition(actor, at(middle), currentMap(), true)) {
                low = middle;
            } else {
                high = middle;
            }
        }
        part = low;
    }
    const to = at(part);
    spatial.x = to.x;
    spatial.y = to.y;
    return obstacle;
}

/** Free mode: move and slide along the obstacles. */
function moveBy(actor: Actor, delta: Vector, touched: Set<string>): Obstacle | undefined {
    const area = areaAt(actor, spatialOf(actor), currentMap());
    const parts = Math.max(
        1,
        Math.ceil(
            Math.max(Math.abs(delta.x), Math.abs(delta.y)) /
                Math.max(1, Math.min(area.width, area.height) / 2),
        ),
    );
    let obstacle: Obstacle | undefined;
    for (let i = 0; i < parts; i++) {
        if (delta.x !== 0) {
            obstacle = slide(actor, { x: delta.x / parts, y: 0 }, touched) ?? obstacle;
        }
        if (delta.y !== 0) {
            obstacle = slide(actor, { x: 0, y: delta.y / parts }, touched) ?? obstacle;
        }
    }
    return obstacle;
}

function updateFree(actor: Actor, deltaTime: number) {
    const { command } = actor;
    const spatial = spatialOf(actor);
    const from = { x: spatial.x, y: spatial.y };
    const touched = new Set<string>();
    let obstacle: Obstacle | undefined;
    let intended: Vector | undefined;

    if (command && !isHeld(actor)) {
        const { speed, acceleration } = command.model;
        actor.speed = acceleration
            ? Math.min(speed, actor.speed + acceleration * deltaTime)
            : speed;
        let distance = actor.speed * deltaTime;
        if (command.kind === "direction") {
            const { x, y } = command.vector;
            intended = command.vector;
            obstacle = moveBy(actor, { x: x * distance, y: y * distance }, touched);
        } else if (ensurePath(actor, command) && command.path) {
            while (distance > 0 && !obstacle && command.path.length > 0) {
                const next: Vector = command.path[0];
                const left = { x: next.x - spatial.x, y: next.y - spatial.y };
                const length = Math.hypot(left.x, left.y);
                const part = length <= distance ? 1 : distance / length;
                if (length > 0) {
                    intended = left;
                    obstacle = moveBy(actor, { x: left.x * part, y: left.y * part }, touched);
                }
                if (part < 1) {
                    // Not a subtraction: a rounding error would leave a distance too small to ever end.
                    break;
                }
                distance -= length;
                if (!obstacle) {
                    command.path.shift();
                }
            }
            if (obstacle && Math.hypot(spatial.x - from.x, spatial.y - from.y) < 0.01) {
                command.path = undefined;
                command.cooldown = RETRY_SECONDS;
                if (command.waited >= MAX_WAIT_SECONDS) {
                    endMoveTo(actor, command, { status: "reached_nearest" });
                }
            }
        }
    } else {
        actor.speed = 0;
    }

    forgetContacts(actor, touched);
    const moved = { x: spatial.x - from.x, y: spatial.y - from.y };
    const hasMoved = Math.hypot(moved.x, moved.y) > 1e-6;
    actor.visual = { x: spatial.x, y: spatial.y };
    if (hasMoved && command) {
        turn(actor, moved);
        markMoving(actor, command.model);
        const to = { x: spatial.x, y: spatial.y };
        spatial.x = from.x;
        spatial.y = from.y;
        moveLogical(actor, to);
    } else if (intended && (intended.x !== 0 || intended.y !== 0)) {
        turn(actor, intended);
        actor.speed = 0;
    }
    if (obstacle && !hasMoved) {
        reportBlocked(actor, obstacle);
    }
    if (command?.kind === "moveTo" && actor.command === command && command.path?.length === 0) {
        arrive(actor, command);
    }
    if (!hasMoved) {
        stopMoving(actor);
    }
}

function stopMoving(actor: Actor) {
    actor.velocity = { x: 0, y: 0 };
    actor.movementId = null;
    if (actor.moving) {
        actor.moving = false;
        const { x, y } = spatialOf(actor);
        emit("movementEnd", { characterId: actor.id, position: { x, y } });
    }
    releaseWaiters(actor);
}

/** Advance the movement of a character. */
export function updateActor(actor: Actor, deltaTime: number) {
    if (!actor.present || deltaTime <= 0) {
        return;
    }
    const { command } = actor;
    if (command?.kind === "moveTo" && command.cooldown > 0 && !isHeld(actor)) {
        command.cooldown -= deltaTime;
        command.waited += deltaTime;
    }
    const before = actor.visual;
    if (config.mode === "free") {
        updateFree(actor, deltaTime);
    } else {
        updateGrid(actor, deltaTime);
        if (!actor.step) {
            stopMoving(actor);
        }
    }
    // A handler may have teleported or removed the character.
    if (actor.present && actor.moving) {
        actor.velocity = {
            x: (actor.visual.x - before.x) / deltaTime,
            y: (actor.visual.y - before.y) / deltaTime,
        };
    }
}

/** The dominant axis of a vector, for the grid mode. */
export function toCardinal(vector: Vector, actor: Actor): Vector {
    return VECTORS[facingOf(vector, spatialOf(actor).facing)];
}
