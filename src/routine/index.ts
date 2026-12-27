import { config, resolveModel } from "@/core/config";
import { isolate, warn } from "@/core/errors";
import { type AssignmentData, store } from "@/core/state";
import { getRoomMap, toPixels, type RoomMap } from "@/maps";
import { type Actor, actors, isHeld, spatialOf } from "@/movement/actor";
import { cancelCommand, halt, nearestValidPosition, plan, turn, world } from "@/movement/engine";
import { VECTORS } from "@/movement/actor";
import type { Vector } from "@/types";
import {
    type ActiveScheduling,
    CommitmentBaseModel,
    type CommitmentInterface,
    RegisteredCommitments,
    RegisteredRooms,
} from "@drincs/nqtr";
import { navigator, nqtrState, routine as nqtrRoutine, timeTracker } from "@drincs/nqtr/handlers";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import { RegisteredCharacters } from "@drincs/pixi-vn/characters";
import { placementOf, type RoutePoint, type RpgPlacement } from "./RpgCommitment";

const TELEPORT_PREFIX = "__rpgoria-teleport__:";

/** The NQTR date and time as a single number, that only grows. */
export function nqtrNow(): number {
    const dayLength = timeTracker.dayEndTime - timeTracker.dayStartTime;
    return timeTracker.currentDate * dayLength + timeTracker.currentTime - timeTracker.dayStartTime;
}

export function isNpc(actor: Actor) {
    return actor.id !== config.player;
}

/** The time went back: the routines wait for the last instant they already processed. */
function isFrozen() {
    const { lastProcessed } = store.data;
    return lastProcessed !== undefined && nqtrNow() < lastProcessed;
}

/** The room of a character according to NQTR. */
export function roomOf(characterId: string): string | undefined {
    if (characterId === config.player) {
        return navigator.currentRoomId;
    }
    const assignment = store.data.assignments[characterId];
    if (assignment && isFrozen()) {
        return assignment.roomId;
    }
    return nqtrRoutine.characterCommitments[characterId]?.[1];
}

/* Routes */

function routeOf(placement: RpgPlacement): RoutePoint[] {
    return [placement.position, ...(placement.path ?? [])];
}

function placementOfAssignment(assignment: AssignmentData): RpgPlacement | undefined {
    if (assignment.commitmentId.startsWith(TELEPORT_PREFIX)) {
        return undefined;
    }
    return placementOf(RegisteredCommitments.get(assignment.commitmentId));
}

function modelOf(actor: Actor, placement: RpgPlacement) {
    return resolveModel(placement.movement ?? actor.element.movement);
}

/** Pass to the next point. Returns `false` if the route is finished. */
function nextPoint(assignment: AssignmentData, placement: RpgPlacement): boolean {
    const length = routeOf(placement).length;
    assignment.index++;
    if (assignment.index >= length) {
        if (!placement.loop || length === 1) {
            assignment.status = "done";
            return false;
        }
        assignment.index = 0;
    }
    return true;
}

/** Where the character is after walking its route, in a straight line, until the instant `now`. */
function advance(actor: Actor, assignment: AssignmentData, map: RoomMap | undefined, now: number) {
    const placement = placementOfAssignment(assignment);
    const start = placement?.spawn && !assignment.skipSpawn ? placement.spawn : placement?.position;
    let position: Vector | undefined;
    if (assignment.x !== undefined && assignment.y !== undefined) {
        position = { x: assignment.x, y: assignment.y };
    } else if (start) {
        position = toPixels(start, map);
    }
    if (!position) {
        return;
    }
    if (placement && assignment.status === "following") {
        const points = routeOf(placement).map((p) => ({ ...toPixels(p, map), wait: p.wait ?? 0 }));
        const speed = Math.max(1, modelOf(actor, placement).speed);
        const secondsTo = (from: Vector, to: Vector) =>
            Math.hypot(to.x - from.x, to.y - from.y) / speed;
        const lap = points.reduce(
            (total, point, i) =>
                total + point.wait + secondsTo(point, points[(i + 1) % points.length]),
            0,
        );
        let seconds = Math.max(0, now - assignment.at) * config.secondsPerTimeUnit;
        let isFirstLap = true;
        for (;;) {
            const target = points[assignment.index];
            const needed = secondsTo(position, target);
            if (needed > seconds) {
                position = {
                    x: position.x + ((target.x - position.x) * seconds) / needed,
                    y: position.y + ((target.y - position.y) * seconds) / needed,
                };
                break;
            }
            position = { x: target.x, y: target.y };
            seconds -= needed;
            if (target.wait > seconds) {
                break;
            }
            seconds -= target.wait;
            if (!nextPoint(assignment, placement)) {
                break;
            }
            if (lap <= 0) {
                break;
            }
            if (isFirstLap && placement.loop) {
                seconds %= lap;
                isFirstLap = false;
            }
        }
    }
    assignment.x = position.x;
    assignment.y = position.y;
    assignment.at = now;
}

/** Save where the character is, because it is about to be no longer simulated. */
export function rememberPosition(actor: Actor, at = store.data.lastProcessed ?? nqtrNow()) {
    const assignment = store.data.assignments[actor.id];
    if (assignment && actor.present) {
        const { x, y } = spatialOf(actor);
        assignment.x = x;
        assignment.y = y;
        assignment.at = at;
    }
}

/** Put an NPC in the current room, where its routine has led it. */
export function placeNpc(actor: Actor) {
    const assignment = store.data.assignments[actor.id];
    if (actor.present || actor.unplaceable || assignment?.roomId !== world.roomId || !assignment) {
        return;
    }
    const map = getRoomMap(assignment.roomId);
    advance(actor, assignment, map, Math.max(nqtrNow(), store.data.lastProcessed ?? 0));
    if (assignment.x === undefined || assignment.y === undefined) {
        warn(
            `The commitment "${assignment.commitmentId}" of "${actor.id}" has no position (rpg.position): the character is not shown`,
        );
        actor.unplaceable = true;
        return;
    }
    const position = nearestValidPosition(actor, { x: assignment.x, y: assignment.y }, map, true);
    if (!position) {
        warn(`There is no free space for "${actor.id}" in the room "${assignment.roomId}"`);
        actor.unplaceable = true;
        return;
    }
    const spatial = spatialOf(actor);
    spatial.x = position.x;
    spatial.y = position.y;
    spatial.roomId = assignment.roomId;
    actor.visual = { ...position };
    actor.routeWait = 0;
    actor.present = true;
    if (assignment.status === "done") {
        faceAtEnd(actor, placementOfAssignment(assignment));
    }
}

function faceAtEnd(actor: Actor, placement: RpgPlacement | undefined) {
    if (placement?.facing) {
        turn(actor, VECTORS[placement.facing]);
    }
}

/** Send an NPC to the next point of its route, if it has nothing else to do. */
export function followRoute(actor: Actor, deltaTime: number) {
    const assignment = store.data.assignments[actor.id];
    if (
        !actor.present ||
        actor.command ||
        isHeld(actor) ||
        actor.teleport ||
        assignment?.status !== "following"
    ) {
        return;
    }
    if (actor.routeWait > 0) {
        actor.routeWait -= deltaTime;
        return;
    }
    const placement = placementOfAssignment(assignment);
    const point = placement && routeOf(placement)[assignment.index];
    if (!placement || !point) {
        assignment.status = "done";
        return;
    }
    actor.command = {
        kind: "moveTo",
        target: targetOf(point),
        model: modelOf(actor, placement),
        toNearest: false,
        waited: 0,
        cooldown: 0,
        end: ({ status }) => {
            if (status === "cancelled" || store.data.assignments[actor.id] !== assignment) {
                return;
            }
            if (status === "unreachable") {
                actor.routeWait = 1;
                return;
            }
            actor.routeWait = point.wait ?? 0;
            if (point.facing) {
                turn(actor, VECTORS[point.facing]);
            }
            isolate("onReach", () => point.onReach?.(actor.id as CharacterIdType), actor.id);
            if (assignment.status === "following" && !nextPoint(assignment, placement)) {
                faceAtEnd(actor, placement);
            }
        },
    };
}

function targetOf(point: RoutePoint): Vector {
    return toPixels(point, getRoomMap(world.roomId ?? undefined));
}

/** The game takes control of an NPC: its route waits for `routine.continue`. */
export function suspendRoute(actor: Actor) {
    const assignment = store.data.assignments[actor.id];
    if (assignment?.status === "following") {
        assignment.status = "suspended";
    }
}

/* Alignment with NQTR */

let lastEvaluation: unknown[] = [];

export function resetEvaluation() {
    lastEvaluation = [];
}

/** Read the activities from NQTR again, if something changed since the last time. */
export function alignWithNqtr(force = false) {
    const now = nqtrNow();
    const ids = [...actors.keys()].join("\n");
    const evaluation = [now, nqtrState.temporaryCommitments, ids];
    if (!force && evaluation.every((value, i) => value === lastEvaluation[i])) {
        return;
    }
    lastEvaluation = evaluation;
    const { data } = store;
    const frozen = !force && isFrozen();
    const previous = data.lastProcessed;
    if (!frozen) {
        data.lastProcessed = now;
    }
    const commitments = nqtrRoutine.characterCommitments;
    for (const actor of [...actors.values()].filter(isNpc)) {
        if (frozen && data.assignments[actor.id]) {
            continue;
        }
        const [commitment, roomId] = commitments[actor.id] ?? [];
        assign(actor, commitment, roomId, now, previous);
    }
}

function assign(
    actor: Actor,
    commitment: CommitmentInterface | undefined,
    roomId: string | undefined,
    now: number,
    lastProcessed: number | undefined,
) {
    const { assignments } = store.data;
    const old = assignments[actor.id];
    actor.unplaceable = false;
    if (!commitment || !roomId) {
        delete assignments[actor.id];
        delete store.data.behaviors[actor.id];
        leave(actor);
        return;
    }
    if (old?.commitmentId === commitment.id && old.roomId === roomId) {
        return;
    }
    if (!RegisteredRooms.has(roomId)) {
        warn(`The room "${roomId}" of the commitment "${commitment.id}" does not exist`);
    }
    if (old) {
        // A new activity begins.
        delete store.data.behaviors[actor.id];
    }
    const at = old ? startOf(commitment, now, lastProcessed ?? now) : now;
    const next: AssignmentData = {
        commitmentId: commitment.id,
        roomId,
        index: 0,
        at,
        status: "following",
    };
    if (!old) {
        next.skipSpawn = true;
    }
    if (old?.roomId === roomId) {
        // Same room: it walks from where it is.
        if (actor.present) {
            if (placementOf(commitment)) {
                rememberPosition(actor, now);
            }
        } else if (getRoomMap(roomId)) {
            advance(actor, old, getRoomMap(roomId), at);
        }
        next.x = old.x;
        next.y = old.y;
        next.skipSpawn = true;
    }
    assignments[actor.id] = next;
    if (actor.present && old?.roomId === roomId && placementOf(commitment)) {
        actor.routeWait = 0;
        cancelCommand(actor, "replaced");
        return;
    }
    if (!placementOf(commitment)) {
        next.x = undefined;
        next.y = undefined;
    }
    leave(actor);
}

/** Take a character out of the current room, without forgetting it. */
export function leave(actor: Actor) {
    if (actor.present) {
        delete store.data.interactions[actor.id];
        halt(actor, "teleport");
        actor.present = false;
    }
}

/** When an activity started, but not before the last instant processed. */
function startOf(commitment: CommitmentInterface, now: number, lastProcessed: number): number {
    const slots = [commitment.timeSlot ?? []].flat();
    const dayLength = timeTracker.dayEndTime - timeTracker.dayStartTime;
    const today = timeTracker.currentDate * dayLength - timeTracker.dayStartTime;
    const starts = slots.map((slot) => {
        const start = today + slot.from;
        return start > now ? start - dayLength : start;
    });
    return Math.min(now, Math.max(lastProcessed, ...starts));
}

/* Teleport to another room */

function teleportCommitment(characterId: string) {
    const id = TELEPORT_PREFIX + characterId;
    if (!RegisteredCommitments.has(id)) {
        RegisteredCommitments.add(
            new CommitmentBaseModel(id, characterId as CharacterIdType, {
                priority: Number.MAX_SAFE_INTEGER,
            }),
        );
    }
    return id;
}

/**
 * Tell NQTR that a character is in another room, with a temporary commitment.
 * @throws If NQTR can't do it.
 */
export function moveToRoom(
    actor: Actor,
    roomId: string,
    position: Vector,
    schedule: ActiveScheduling | undefined,
) {
    if (!RegisteredCharacters.has(actor.id)) {
        throw new Error(`The character "${actor.id}" is not registered in RegisteredCharacters`);
    }
    const { currentTime, currentDate, defaultTimeSpent } = timeTracker;
    const id = teleportCommitment(actor.id);
    nqtrRoutine.add(
        id,
        roomId,
        schedule ?? {
            timeSlot: { from: currentTime, to: currentTime + Math.max(defaultTimeSpent, 0.001) },
            dateScheduling: { from: currentDate, to: currentDate },
        },
    );
    store.data.assignments[actor.id] = {
        commitmentId: id,
        roomId,
        index: 0,
        at: nqtrNow(),
        status: "done",
        ...position,
    };
}

/** Give a character back to its routine, before the temporary commitment expires. */
export function returnToRoutine(actor: Actor) {
    const id = TELEPORT_PREFIX + actor.id;
    if (id in nqtrState.temporaryCommitments) {
        nqtrRoutine.remove(id);
    }
}

/** The NQTR commitment of a character, unless it is there because of a teleport. */
export function commitmentOf(characterId: string): CommitmentInterface | undefined {
    const commitment = nqtrRoutine.characterCommitments[characterId]?.[0];
    return commitment?.id.startsWith(TELEPORT_PREFIX) ? undefined : commitment;
}

/** The free walk at the end of the route, if the activity has one. */
export function wanderOfRoutine(actor: Actor) {
    const assignment = store.data.assignments[actor.id];
    const placement = assignment?.status === "done" ? placementOfAssignment(assignment) : undefined;
    if (!assignment || !placement?.wander) {
        return undefined;
    }
    const route = routeOf(placement);
    return {
        assignment,
        home: targetOf(route[route.length - 1]),
        model: modelOf(actor, placement),
        options: placement.wander === true ? {} : placement.wander,
    };
}

/** NQTR saves only the ids of the temporary commitments: those of the teleports must exist. */
export function registerTeleportCommitments() {
    for (const id of Object.keys(nqtrState.temporaryCommitments)) {
        if (id.startsWith(TELEPORT_PREFIX)) {
            teleportCommitment(id.slice(TELEPORT_PREFIX.length));
        }
    }
}

/* Public API */

export const routine = {
    /**
     * Resume the route that an NPC was following when the game took control of it, from where it is
     * now. It is never resumed automatically.
     * @returns `false` if there is nothing to resume, or if the next point can't be reached: in this
     * case the NPC does not move, and you can try again later.
     */
    continue(characterId: CharacterIdType): boolean {
        const actor = actors.get(characterId);
        const assignment = store.data.assignments[characterId];
        if (!actor?.present || actor.teleport || assignment?.status !== "suspended") {
            return false;
        }
        const placement = placementOfAssignment(assignment);
        const point = placement && routeOf(placement)[assignment.index];
        if (!point || !plan(actor, targetOf(point), true).reaches) {
            return false;
        }
        cancelCommand(actor, "replaced");
        actor.routeWait = 0;
        assignment.status = "following";
        return true;
    },
    /**
     * Align all the NPCs with the current NQTR activities. It is only needed to discard the
     * suspended routes, or to follow the time after moving it back: the normal changes of time and
     * room are detected automatically.
     */
    refresh(): void {
        for (const actor of actors.values()) {
            const assignment = store.data.assignments[actor.id];
            if (assignment?.status === "suspended") {
                cancelCommand(actor, "replaced");
                assignment.status = "following";
                assignment.index = 0;
            }
        }
        registerTeleportCommitments();
        alignWithNqtr(true);
    },
};
