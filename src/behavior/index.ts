import { activitiesAt } from "@/interaction";
import { config, resolveModel } from "@/core/config";
import { reportError, warn } from "@/core/errors";
import { type BehaviorData, store } from "@/core/state";
import { cellCenter, cellSize, toCell } from "@/maps";
import {
    type Actor,
    actors,
    destinationOf,
    gapBetween,
    isHeld,
    isSolid,
    type MoveToCommand,
    type Pursuit,
    spatialOf,
    VECTORS,
} from "@/movement/actor";
import { currentMap, isValidPosition, plan, turn, world } from "@/movement/engine";
import { emit } from "@/movement/events";
import {
    isNpc,
    moveToRoom,
    returnToRoutine,
    roomOf,
    suspendRoute,
    wanderOfRoutine,
} from "@/routine";
import type { WanderArea } from "@/routine/RpgCommitment";
import type { Direction, MovementModel, MoveToResult, Vector } from "@/types";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";

/** The least time between two searches of a path. */
const PLAN_SECONDS = 0.2;
/** How long `approach` waits for the other characters to clear the way. */
const MAX_WAIT_SECONDS = 3;

/* Following */

export function createPursuit(
    actor: Actor,
    targetId: string,
    distance: number | undefined,
    model: MovementModel,
    end?: (result: MoveToResult) => void,
): Pursuit {
    const target = actors.get(targetId);
    const isGrid = config.mode === "grid";
    let space = distance ?? (isGrid ? 1 : cellSize(currentMap()).width / 4);
    if (isGrid && target && isSolid(actor) && isSolid(target)) {
        // They can't be in the same cell.
        space = Math.max(1, space);
    }
    return {
        targetId,
        distance: space,
        model,
        nextPlan: 0,
        waited: 0,
        near: false,
        moved: false,
        end,
    };
}

function silentCommand(target: Vector, path: Vector[], model: MovementModel): MoveToCommand {
    return {
        kind: "moveTo",
        target: { x: target.x, y: target.y },
        path,
        model,
        toNearest: false,
        waited: 0,
        cooldown: 0,
        end: () => {},
        silent: true,
    };
}

export function turnTowards(actor: Actor, target: Actor) {
    const from = destinationOf(actor);
    const to = destinationOf(target);
    if (from.x !== to.x || from.y !== to.y) {
        turn(actor, { x: to.x - from.x, y: to.y - from.y });
    }
}

/** Stop a command given by a behavior, not one given by the game. */
function drop(actor: Actor, command: MoveToCommand | undefined) {
    if (command && actor.command === command) {
        actor.command = undefined;
    }
}

function endApproach(actor: Actor, pursuit: Pursuit, result: MoveToResult) {
    drop(actor, pursuit.command);
    if (actor.approach === pursuit) {
        actor.approach = undefined;
        pursuit.end?.(result);
    }
}

/** The free cell next to a position, if possible not the one of a door. */
function cellBeside(actor: Actor, position: Vector): Vector | undefined {
    const map = currentMap();
    const { x, y } = toCell(position, map);
    const free = Object.values(VECTORS)
        .map((vector) => cellCenter({ x: x + vector.x, y: y + vector.y }, map))
        .filter((point) => isValidPosition(actor, point, map, true));
    return free.find((point) => activitiesAt(point).length === 0) ?? free[0];
}

/** The target stopped where the character is: leave it the place. */
function stepAside(actor: Actor, pursuit: Pursuit, target: Actor) {
    if (actor.command || actor.step || target.moving || world.clock < pursuit.nextPlan) {
        return;
    }
    pursuit.nextPlan = world.clock + PLAN_SECONDS;
    const point = cellBeside(actor, destinationOf(actor));
    if (point) {
        pursuit.command = silentCommand(point, [point], pursuit.model);
        pursuit.aside = pursuit.command;
        actor.command = pursuit.command;
    }
}

function pursue(actor: Actor, pursuit: Pursuit) {
    const target = actors.get(pursuit.targetId);
    if (!target?.present) {
        drop(actor, pursuit.command);
        endApproach(actor, pursuit, { status: "unreachable" });
        return;
    }
    const map = currentMap();
    const isGrid = config.mode === "grid";
    // In free mode, once it is near it waits a little before starting again, or it would jerk.
    if (pursuit.aside && actor.command === pursuit.aside && !target.moving) {
        return;
    }
    const gap = gapBetween(actor, destinationOf(actor), target, map);
    if (gap === 0 && pursuit.distance > 0 && isSolid(actor) && isSolid(target)) {
        stepAside(actor, pursuit, target);
        return;
    }
    const tolerance = isGrid ? 0 : pursuit.near ? cellSize(map).width / 2 : 0.5;
    if (gap <= pursuit.distance + tolerance) {
        drop(actor, pursuit.command);
        // The end of an approach is decided by completeApproach.
        if (!pursuit.end && !pursuit.near && !actor.step) {
            pursuit.near = true;
            turnTowards(actor, target);
            emit("targetReached", {
                characterId: actor.id as CharacterIdType,
                targetId: pursuit.targetId as CharacterIdType,
            });
        }
        return;
    }
    pursuit.near = false;

    const own = actor.command === pursuit.command ? pursuit.command : undefined;
    const { x, y } = toCell(destinationOf(target), map);
    const goal = `${x},${y}`;
    const hasMoved = goal !== pursuit.goal;
    if (own?.path && !hasMoved) {
        return;
    }
    if (world.clock < pursuit.nextPlan && !(isGrid && hasMoved)) {
        return;
    }
    pursuit.goal = goal;
    pursuit.nextPlan = world.clock + PLAN_SECONDS;
    const destination = destinationOf(target);
    let { path, reaches } = plan(actor, destination, true, target);
    if (isGrid) {
        const end = path.findIndex(
            (point) => gapBetween(actor, point, target, map) <= pursuit.distance,
        );
        if (end >= 0) {
            path = path.slice(0, end + 1);
            reaches = true;
        }
    }
    if (!reaches && pursuit.end) {
        if (pursuit.waited < MAX_WAIT_SECONDS && plan(actor, destination, false, target).reaches) {
            // Only other characters are in the way: they may move.
            pursuit.waited += PLAN_SECONDS;
            return;
        }
        if (path.length === 0) {
            endApproach(actor, pursuit, {
                status: pursuit.moved ? "reached_nearest" : "unreachable",
            });
            return;
        }
    }
    if (path.length > 0) {
        pursuit.moved = true;
        pursuit.command = silentCommand(destination, path, pursuit.model);
        actor.command = pursuit.command;
    }
}

/**
 * End the approach of a character that is near its target. It is called when everyone has moved: the
 * target could begin another step in the same frame, and the player would find nobody in front.
 */
export function completeApproach(actor: Actor) {
    const { approach } = actor;
    const target = actors.get(approach?.targetId ?? "");
    if (!approach || !target?.present || !actor.present || actor.step || isHeld(actor)) {
        return;
    }
    const tolerance = config.mode === "grid" ? 0 : 0.5;
    const gap = gapBetween(actor, destinationOf(actor), target, currentMap());
    if (gap <= approach.distance + tolerance) {
        turnTowards(actor, target);
        endApproach(actor, approach, { status: "reached" });
    }
}

/* Wandering */

interface Wander extends WanderArea {
    home: Vector;
    model: MovementModel;
}

const between = (min: number, max: number) => min + Math.random() * (max - min);

function wander(
    actor: Actor,
    state: NonNullable<Actor["behavior"]>,
    { home, model, radius = 3, pause = [1, 4] }: Wander,
    deltaTime: number,
) {
    if (state.command && actor.command === state.command) {
        return;
    }
    if (state.wait > 0) {
        state.wait -= deltaTime;
        return;
    }
    // The next pause begins at the end of the walk.
    state.wait = Math.max(0.1, between(...pause));
    const map = currentMap();
    if (Math.random() < 0.25 && map?.rows !== 1) {
        // Sometimes it only looks around.
        const directions = Object.keys(VECTORS) as Direction[];
        turn(actor, VECTORS[directions[Math.floor(Math.random() * directions.length)]]);
        return;
    }
    const center = toCell(home, map);
    const here = toCell(spatialOf(actor), map);
    const size = cellSize(map);
    let searches = 0;
    for (let i = 0; i < 12 && searches < 3; i++) {
        const cell = {
            x: center.x + Math.round(between(-radius, radius)),
            y: center.y + Math.round(between(-radius, radius)),
        };
        const target = cellCenter(cell, map);
        if (
            Math.hypot(cell.x - center.x, cell.y - center.y) > radius ||
            (cell.x === here.x && cell.y === here.y) ||
            !isValidPosition(actor, target, map, true)
        ) {
            continue;
        }
        searches++;
        const { path, reaches } = plan(actor, target, true);
        let from: Vector = spatialOf(actor);
        let length = 0;
        for (const point of path) {
            length += Math.hypot(point.x - from.x, point.y - from.y);
            from = point;
        }
        // Not a point behind a wall, that needs a long way around.
        const direct = Math.abs(cell.x - here.x) + Math.abs(cell.y - here.y);
        if (reaches && length <= (direct + 2) * Math.max(size.width, size.height)) {
            state.command = silentCommand(target, path, model);
            actor.command = state.command;
            return;
        }
    }
}

/* Update */

function modelOf(actor: Actor, movement: string | undefined) {
    return resolveModel(movement ?? actor.element.movement);
}

function stateFor(actor: Actor, source: object) {
    if (actor.behavior?.source !== source) {
        actor.behavior = { source, wait: 0 };
    }
    return actor.behavior;
}

/** Decide where a character goes, if the game has not given it a command. */
export function updateBehavior(actor: Actor, deltaTime: number) {
    if (!actor.present || actor.teleport || isHeld(actor)) {
        return;
    }
    if (actor.approach) {
        pursue(actor, actor.approach);
        return;
    }
    const data = store.data.behaviors[actor.id];
    const isOwn =
        actor.command !== undefined &&
        (actor.command === actor.behavior?.command ||
            actor.command === actor.behavior?.pursuit?.command);
    if (actor.command && !isOwn) {
        return;
    }
    if (data?.kind === "follow") {
        const state = stateFor(actor, data);
        state.pursuit ??= createPursuit(
            actor,
            data.targetId,
            data.distance,
            modelOf(actor, data.movement),
        );
        pursue(actor, state.pursuit);
    } else if (data) {
        const model = modelOf(actor, data.movement);
        wander(actor, stateFor(actor, data), { ...data, model }, deltaTime);
    } else {
        const routine = wanderOfRoutine(actor);
        if (routine) {
            const { assignment, home, model, options } = routine;
            wander(actor, stateFor(actor, assignment), { ...options, home, model }, deltaTime);
        }
    }
}

/** The player changed room: bring the characters that follow it. */
export function bringFollowers(player: Actor) {
    const { roomId } = world;
    for (const [id, data] of Object.entries(store.data.behaviors)) {
        const actor = actors.get(id);
        if (
            actor &&
            roomId &&
            data.kind === "follow" &&
            data.betweenRooms &&
            data.targetId === player.id &&
            roomOf(id) !== roomId
        ) {
            const { x, y } = cellBeside(actor, spatialOf(player)) ?? spatialOf(player);
            moveToRoom(actor, roomId, { x, y }, {});
        }
    }
}

/* Public API */

export interface FollowOptions {
    /**
     * The space to leave: cells in grid mode, pixels in free mode.
     * @default side by side (1 cell, or a quarter of a cell)
     */
    distance?: number;
    /** The id of a movement model. @default the `movement` of the character */
    movement?: string;
    /**
     * Follow the player into the other rooms too. Until `behavior.stop`, the character leaves its
     * NQTR routine.
     * @default false
     */
    betweenRooms?: boolean;
}

export interface WanderOptions extends WanderArea {
    /** The id of a movement model. @default the `movement` of the character */
    movement?: string;
}

function begin(characterId: string, create: (actor: Actor) => BehaviorData | undefined) {
    const actor = actors.get(characterId);
    if (!actor || !isNpc(actor)) {
        warn(`behavior: "${characterId}" is not a registered NPC`);
        return;
    }
    behavior.stop(characterId as CharacterIdType);
    const data = create(actor);
    if (data) {
        suspendRoute(actor);
        // The walk of the route ends here, a command of the game doesn't.
        if (actor.command?.kind === "moveTo" && actor.command.silent) {
            actor.command = undefined;
        }
        store.data.behaviors[characterId] = data;
    }
}

/**
 * What the NPCs do by themselves. A behavior is saved, it suspends the route of the NPC and lasts
 * until `behavior.stop`, or until a new NQTR activity begins. A command (e.g. `movement.moveTo`)
 * has the precedence: at its end, the behavior continues.
 */
export const behavior = {
    /**
     * Follow a character, also to chase it. When it is reached, `targetReached` is emitted. The
     * character that is followed can walk through the one that follows it.
     * @example
     * ```ts
     * // A companion
     * rpgoria.behavior.follow("emma", "mc", { betweenRooms: true });
     * // A guard, that stops when it catches the player
     * rpgoria.behavior.follow("guard", "mc", { movement: "run" });
     * addMovementHandler({
     *     event: "targetReached",
     *     characterId: "guard",
     *     handler: () => rpgoria.behavior.stop("guard"),
     * });
     * ```
     */
    follow(
        characterId: CharacterIdType,
        targetId: CharacterIdType,
        options: FollowOptions = {},
    ): void {
        begin(characterId, (actor) => {
            const { distance, movement } = options;
            let { betweenRooms } = options;
            if (!actors.has(targetId) || targetId === characterId) {
                warn(`behavior.follow: "${characterId}" can't follow "${targetId}"`);
                return undefined;
            }
            if (betweenRooms && targetId !== config.player) {
                warn("behavior.follow: betweenRooms works only with the player");
                betweenRooms = false;
            }
            const player = actors.get(targetId);
            if (betweenRooms && player) {
                try {
                    // Even if it is already here, NQTR must not take it away.
                    const roomId = world.roomId;
                    if (roomId) {
                        const isHere = roomOf(characterId) === roomId && actor.present;
                        const { x, y } = spatialOf(isHere ? actor : player);
                        moveToRoom(actor, roomId, { x, y }, {});
                    }
                } catch (error) {
                    reportError("behavior.follow", error, characterId);
                    return undefined;
                }
            }
            return { kind: "follow", targetId, distance, movement, betweenRooms };
        });
    },
    /**
     * Walk around freely, with random pauses, without going far from the current position. To do it
     * during an activity, use the `wander` property of its `rpg`.
     */
    wander(characterId: CharacterIdType, options: WanderOptions = {}): void {
        begin(characterId, (actor) => {
            if (!actor.present) {
                warn(`behavior.wander: "${characterId}" is not in the current room`);
                return undefined;
            }
            const { x, y } = destinationOf(actor);
            const { radius, pause, movement } = options;
            return { kind: "wander", home: { x, y }, radius, pause, movement };
        });
    },
    /**
     * End the behavior. A character with `betweenRooms` goes back to its routine; for the others,
     * use `rpgoria.routine.continue`.
     */
    stop(characterId: CharacterIdType): void {
        const data = store.data.behaviors[characterId];
        const actor = actors.get(characterId);
        if (!data || !actor) {
            return;
        }
        delete store.data.behaviors[characterId];
        drop(actor, actor.behavior?.command);
        drop(actor, actor.behavior?.pursuit?.command);
        actor.behavior = undefined;
        if (data.kind === "follow" && data.betweenRooms) {
            returnToRoutine(actor);
        }
    },
    /** The current behavior of a character. The free walk of an activity is not included. */
    get(characterId: CharacterIdType): "follow" | "wander" | undefined {
        return store.data.behaviors[characterId]?.kind;
    },
};
