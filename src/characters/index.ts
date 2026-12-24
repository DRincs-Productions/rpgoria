import { store } from "@/core/state";
import { removeViews } from "@/layers";
import { getRoomMap, toCell } from "@/maps";
import { type Actor, actors, spatialOf } from "@/movement/actor";
import { halt } from "@/movement/engine";
import { roomOf } from "@/routine";
import type { CharacterState } from "@/types";
import type { RoomIdType } from "@drincs/nqtr/registries";
import { navigator } from "@drincs/nqtr/handlers";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import type { CharacterMapElement } from "./CharacterMapStoredClass";
import { forget } from "./RegisteredCharacterMapElements";

function inRoom(roomId: string | undefined): CharacterMapElement[] {
    return roomId === undefined
        ? []
        : [...actors.values()]
              .filter((actor) => roomOf(actor.id) === roomId)
              .map((actor) => actor.element);
}

export function stateOf(actor: Actor): CharacterState {
    const spatial = spatialOf(actor);
    const map = getRoomMap(navigator.currentRoomId);
    const position = actor.present ? { x: spatial.x, y: spatial.y } : undefined;
    return Object.freeze({
        characterId: actor.id as CharacterIdType,
        roomId: roomOf(actor.id),
        isPresent: actor.present,
        position: position && Object.freeze(position),
        cell: position && Object.freeze(toCell(position, map)),
        facing: spatial.facing,
        rotation: spatial.rotation,
        angle: (spatial.rotation * 180) / Math.PI,
        isMoving: actor.moving,
        isTeleporting: Boolean(actor.teleport),
        isLocked: actor.locked,
        movementId: actor.movementId,
    });
}

export const characters = {
    /** The registered characters that are in a room according to NQTR, including the player. */
    getByRoom(roomId: RoomIdType): readonly CharacterMapElement[] {
        return inRoom(roomId);
    },
    /** The registered characters in the current room, including the player. */
    get current(): readonly CharacterMapElement[] {
        return inRoom(navigator.currentRoomId);
    },
    /** A copy of the current state of a character, or `undefined` if it is not registered. */
    getState(characterId: CharacterIdType): CharacterState | undefined {
        const actor = actors.get(characterId);
        return actor && stateOf(actor);
    },
    /**
     * Permanently remove a character: its movements are cancelled, its views are removed by the
     * `onCharacterRemove` of the layers, it is unregistered and its saved position is deleted.
     */
    removeFromMap(characterId: CharacterIdType): void {
        const actor = actors.get(characterId);
        if (actor) {
            actor.serial++;
            actor.serialReason = "unregistered";
            actor.teleport = undefined;
            halt(actor, "unregistered");
            actor.present = false;
            removeViews(characterId);
        } else if (!store.data.characters[characterId] && !store.data.assignments[characterId]) {
            return;
        }
        forget(characterId);
    },
};
