import { createPursuit } from "@/behavior";
import { updateCamera } from "@/camera";
import { config, resolveModel } from "@/core/config";
import { reportError, warn } from "@/core/errors";
import { flushViews, syncWorld, updateWorld } from "@/core/world";
import { resetActivities } from "@/interaction";
import { getRoomMap, maps, toPixels } from "@/maps";
import { moveToRoom, rememberPosition, roomOf, suspendRoute } from "@/routine";
import type {
    DestinationMarker,
    Direction,
    MoveToCancelReason,
    MoveToResult,
    MovementModelOrId,
    Position,
    TeleportResult,
    Vector,
} from "@/types";
import { type ActiveScheduling, RegisteredRooms } from "@drincs/nqtr";
import { navigator } from "@drincs/nqtr/handlers";
import type { RoomIdType } from "@drincs/nqtr/registries";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import { type Actor, actors, isHeld, type MoveToCommand, spatialOf, VECTORS } from "./actor";
import {
    cancelCommand,
    halt,
    nearestValidPosition,
    showMarker,
    startNextStep,
    toCardinal,
    turn,
    world,
} from "./engine";
import { emit } from "./events";
import {
    applyHeldDirections,
    type Controls,
    type ControlsOptions,
    createControls,
} from "./controls";

export interface MovementOptions {
    /** @default the `movement` of the character */
    movement?: MovementModelOrId;
}

export interface MoveToOptions extends MovementOptions {
    /**
     * Shows where the character is going: add it, hidden, to a layer created with `saved: false`.
     * It is shown at the point that will really be reached, and hidden at the end.
     */
    marker?: DestinationMarker;
}

export interface ApproachOptions extends MovementOptions {
    /**
     * The space to leave: cells in grid mode, pixels in free mode.
     * @default side by side (1 cell, or a quarter of a cell)
     */
    distance?: number;
}

export interface TeleportDestination extends Position {
    /** @default the current room of the character */
    roomId?: RoomIdType;
    /** @default the current one */
    facing?: Direction;
}

export interface TeleportOptions {
    /**
     * When an NPC goes to another room, how long it stays there before going back to its routine.
     * Use `{}` to keep it there until its next teleport.
     * @default one `defaultTimeSpent` of NQTR, from now
     */
    schedule?: ActiveScheduling;
}

function find(characterId: string): Actor | undefined {
    syncWorld();
    const actor = actors.get(characterId);
    if (!actor) {
        warn(`Character "${characterId}" is not registered in RegisteredCharacterMapElements`);
    }
    return actor;
}

/** Register a command of the game, that replaces what the character was doing. */
function takeControl(actor: Actor, reason: MoveToCancelReason) {
    actor.serial++;
    actor.serialReason = reason;
    suspendRoute(actor);
    cancelCommand(actor, reason);
}

function setDirection(
    characterId: CharacterIdType,
    direction: Direction | Vector | "stop",
    options: MovementOptions = {},
): void {
    const actor = find(characterId);
    if (!actor) {
        return;
    }
    if (direction === "stop") {
        if (actor.command?.kind === "direction") {
            actor.command = undefined;
        }
        return;
    }
    if (actor.teleport || isHeld(actor)) {
        return;
    }
    let vector = typeof direction === "string" ? VECTORS[direction] : direction;
    const length = Math.hypot(vector.x, vector.y);
    if (!Number.isFinite(length) || length === 0) {
        setDirection(characterId, "stop");
        return;
    }
    const model = resolveModel(options.movement ?? actor.element.movement);
    vector =
        config.mode === "grid"
            ? toCardinal(vector, actor)
            : { x: vector.x / length, y: vector.y / length };
    if (actor.command?.kind === "direction") {
        actor.command = { kind: "direction", vector, model };
    } else {
        takeControl(actor, "manual_input");
        actor.command = { kind: "direction", vector, model };
    }
    if (config.mode === "grid") {
        if (actor.step) {
            actor.buffered = { vector, model, at: world.clock };
        } else {
            startNextStep(actor);
        }
    } else if (actor.present) {
        turn(actor, vector);
    }
    flushViews(actor);
}

/** Take control of a character of the current room and make it walk. */
async function walk(
    characterId: string,
    start: (actor: Actor, end: (result: MoveToResult) => void) => void,
): Promise<MoveToResult> {
    const actor = find(characterId);
    if (!actor) {
        return { status: "cancelled", reason: "unregistered" };
    }
    if (actor.teleport) {
        return { status: "cancelled", reason: "teleport" };
    }
    takeControl(actor, "replaced");
    if (!world.ready && navigator.currentRoomId !== undefined) {
        const { serial } = actor;
        await maps.prepare(navigator.currentRoomId);
        syncWorld();
        if (actor.serial !== serial) {
            return { status: "cancelled", reason: actor.serialReason };
        }
    }
    if (!actor.present) {
        return { status: "unreachable" };
    }
    return new Promise((resolve) => start(actor, resolve));
}

function moveTo(
    characterId: CharacterIdType,
    position: Position,
    options: MoveToOptions = {},
): Promise<MoveToResult> {
    return walk(characterId, (actor, end) => {
        const target = toPixels(position, getRoomMap(world.roomId ?? undefined));
        const command: MoveToCommand = {
            kind: "moveTo",
            // In grid mode the characters are always in the center of a cell.
            target:
                config.mode === "grid"
                    ? maps.toPixels({ ...maps.toCell({ ...target, unit: "pixel" }), unit: "cell" })
                    : target,
            model: resolveModel(options.movement ?? actor.element.movement),
            toNearest: false,
            waited: 0,
            cooldown: 0,
            end,
            marker: options.marker,
        };
        actor.command = command;
        showMarker(command, command.target);
        if (config.mode === "grid") {
            startNextStep(actor);
            flushViews(actor);
        }
    });
}

function approach(
    characterId: CharacterIdType,
    targetId: CharacterIdType,
    options: ApproachOptions = {},
): Promise<MoveToResult> {
    return walk(characterId, (actor, end) => {
        const model = resolveModel(options.movement ?? actor.element.movement);
        actor.approach = createPursuit(actor, targetId, options.distance, model, end);
    });
}

async function cancelMoveTo(characterId: CharacterIdType): Promise<void> {
    const actor = find(characterId);
    if (!actor || (actor.command?.kind !== "moveTo" && !actor.approach)) {
        return;
    }
    takeControl(actor, "explicit");
    if (actor.moving) {
        await new Promise<void>((resolve) => actor.whenStopped.push(resolve));
    }
}

async function teleport(
    characterId: CharacterIdType,
    destination: TeleportDestination,
    options: TeleportOptions = {},
): Promise<TeleportResult> {
    const actor = find(characterId);
    if (!actor) {
        return { status: "failed" };
    }
    const result = (status: TeleportResult["status"]): TeleportResult => {
        const { x, y } = spatialOf(actor);
        return {
            status,
            position: actor.present ? { x, y } : undefined,
            roomId: roomOf(characterId),
        };
    };
    const token = {};
    actor.teleport = token;
    const isPlayer = characterId === config.player;
    try {
        const currentRoomId = roomOf(characterId);
        const roomId: string | undefined = destination.roomId ?? currentRoomId;
        if (roomId === undefined ? !isPlayer : !RegisteredRooms.has(roomId)) {
            warn(`teleport("${characterId}"): the room ${roomId ?? "of the character"} is unknown`);
            return result("failed");
        }
        // Always asynchronous, even if the map is already loaded.
        await (roomId === undefined ? undefined : maps.prepare(roomId));
        if (actor.teleport !== token) {
            return result("cancelled");
        }
        syncWorld();

        const map = getRoomMap(roomId);
        const requested = toPixels(destination, map);
        const isVisibleRoom = roomId === navigator.currentRoomId;
        const position = nearestValidPosition(actor, requested, map, isVisibleRoom);
        if (!position) {
            return result("unreachable");
        }
        const spatial = spatialOf(actor);
        const from = actor.present ? { x: spatial.x, y: spatial.y } : undefined;
        const sameRoom = roomId === currentRoomId;
        if (sameRoom && from?.x === position.x && from.y === position.y) {
            if (destination.facing) {
                turn(actor, VECTORS[destination.facing]);
                flushViews(actor);
            }
            return result("unchanged");
        }
        // NQTR first: if it fails, nothing has changed yet.
        if (!isPlayer && !sameRoom && roomId !== undefined) {
            moveToRoom(actor, roomId, position, options.schedule);
        }
        actor.serial++;
        actor.serialReason = "teleport";
        suspendRoute(actor);
        halt(actor, "teleport");
        spatial.x = position.x;
        spatial.y = position.y;
        spatial.roomId = roomId;
        actor.visual = { ...position };
        actor.unplaceable = false;
        if (destination.facing) {
            turn(actor, VECTORS[destination.facing]);
        }
        if (isPlayer) {
            if (roomId !== undefined && !sameRoom) {
                navigator.currentRoom = roomId;
            }
            actor.present = true;
        } else {
            actor.present = isVisibleRoom;
            if (sameRoom) {
                rememberInRoom(actor, position);
            }
        }
        actor.teleport = undefined;
        syncWorld();
        if (isPlayer) {
            resetActivities(actor);
        }
        flushViews(actor);
        updateCamera();
        emit("teleported", {
            characterId,
            from,
            fromRoomId: currentRoomId,
            to: { ...position },
            roomId,
        });
        const isExact =
            config.mode === "grid"
                ? isSameCell(position, requested, roomId)
                : position.x === requested.x && position.y === requested.y;
        return { ...result(isExact ? "reached" : "reached_nearest"), position: { ...position } };
    } catch (error) {
        reportError("teleport", error, characterId);
        return result("failed");
    } finally {
        if (actor.teleport === token || !actor.teleport) {
            actor.teleport = undefined;
            applyHeldDirections(characterId);
        }
    }
}

function isSameCell(a: Vector, b: Vector, roomId: string | undefined) {
    const first = maps.toCell({ ...a, unit: "pixel" }, roomId as RoomIdType);
    const second = maps.toCell({ ...b, unit: "pixel" }, roomId as RoomIdType);
    return first.x === second.x && first.y === second.y;
}

function rememberInRoom(actor: Actor, position: Vector) {
    const wasPresent = actor.present;
    const spatial = spatialOf(actor);
    Object.assign(spatial, position);
    actor.present = true;
    rememberPosition(actor);
    actor.present = wasPresent;
}

/** Move the characters. A new command replaces the previous one of the same character. */
export const movement = {
    /**
     * Move a character in a direction until the next command. In grid mode a step is always
     * completed, and a vector becomes its main axis; in free mode any vector is accepted.
     * It is ignored while the character is locked or is teleporting.
     * @param direction `"stop"` stops the character, but not a `moveTo`.
     */
    setDirection,
    /**
     * Move a character to a point of the current room, avoiding walls and solid characters.
     * If the point can't be reached, the character goes to the nearest one that can.
     */
    moveTo,
    /**
     * Walk near a character, even if it moves in the meantime, and turn towards it: e.g. when the
     * player clicks on it.
     */
    approach,
    /** Cancel the `moveTo` or the `approach` of a character. It resolves when the character is still. */
    cancelMoveTo,
    /**
     * Put a character in a point, immediately and also in another room. An NPC in another room gets
     * a temporary NQTR commitment; the player changes the NQTR current room.
     */
    teleport,
    /**
     * Prevent a character, or all the registered ones, from moving (e.g. during a dialogue).
     * In grid mode the step in progress is completed; a `moveTo` continues after the unlock.
     */
    lock(characterId?: CharacterIdType): void {
        for (const actor of characterId === undefined
            ? [...actors.values()]
            : [find(characterId)]) {
            if (actor) {
                actor.locked = true;
                actor.buffered = undefined;
                if (actor.command?.kind === "direction") {
                    actor.command = undefined;
                }
            }
        }
    },
    /** Let a character, or all the registered ones, move again. */
    unlock(characterId?: CharacterIdType): void {
        for (const actor of characterId === undefined
            ? [...actors.values()]
            : [find(characterId)]) {
            if (actor?.locked) {
                actor.locked = false;
                applyHeldDirections(actor.id);
            }
        }
    },
    /** Turn a character without moving it. It is ignored while the character is moving. */
    face(characterId: CharacterIdType, direction: Direction): void {
        const actor = find(characterId);
        if (actor && !actor.moving) {
            turn(actor, VECTORS[direction]);
            flushViews(actor);
        }
    },
    /**
     * Connect your buttons to a character. It remembers the directions that are held, so that the
     * character starts again after an unlock or a teleport. For an analog stick, use
     * {@link setDirection}.
     * @example
     * ```ts
     * const controls = movement.createControls("mc");
     * window.addEventListener("keydown", ({ code }) => code === "ArrowUp" && controls.press("up"));
     * window.addEventListener("keyup", ({ code }) => code === "ArrowUp" && controls.release("up"));
     * window.addEventListener("blur", controls.releaseAll);
     * ```
     */
    createControls(characterId: CharacterIdType, options: ControlsOptions = {}): Controls {
        return createControls(characterId, options, setDirection);
    },
    /**
     * Advance the simulation. Only with `updateMode: "manual"`.
     * @param deltaTime The seconds elapsed since the previous call.
     */
    update(deltaTime: number): void {
        if (config.updateMode !== "manual") {
            warn('movement.update is ignored: it needs updateMode: "manual"');
            return;
        }
        updateWorld(deltaTime);
    },
};
