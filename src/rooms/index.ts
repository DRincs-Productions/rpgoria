import { config } from "@/core/config";
import { reportError, warn } from "@/core/errors";
import { flushViews, refreshScreen, syncWorld } from "@/core/world";
import { maps } from "@/maps";
import { movement } from "@/movement";
import { actors, VECTORS } from "@/movement/actor";
import { turn, world } from "@/movement/engine";
import type { Direction, Position } from "@/types";
import { RegisteredRooms } from "@drincs/nqtr";
import { navigator } from "@drincs/nqtr/handlers";
import type { RoomIdType } from "@drincs/nqtr/registries";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";

export interface ChangeRoomOptions {
    /** Where the player appears. @default the entrance of the map */
    position?: Position;
    /** @default the current one */
    facing?: Direction;
    /** The direction to face before leaving, e.g. towards the door. @default the current one */
    leaveFacing?: Direction;
    /** Hide the old room, e.g. with a fade out. The room changes when the promise ends. */
    onLeave?: () => unknown;
    /**
     * Show the new room, e.g. with a fade in. The characters and the camera are already in place. It
     * is also called if the room could not be changed, so the screen is never left hidden.
     */
    onEnter?: () => unknown;
}

let isChanging = false;

async function runEffect(name: string, effect: (() => unknown) | undefined) {
    try {
        await effect?.();
    } catch (error) {
        reportError(name, error);
    }
}

/**
 * Take the player to another room, with your own effects. The player can't move until the end.
 * Without effects, setting `navigator.currentRoom` is enough.
 * @returns `false` if the room has not changed: it doesn't exist, another change is in progress, or a
 * game has been loaded in the meantime.
 * @example
 * ```ts
 * await rpgoria.changeRoom("house", {
 *     onLeave: () => overlay.animate({ opacity: [0, 1] }, { duration: 300, fill: "forwards" }).finished,
 *     onEnter: () => overlay.animate({ opacity: [1, 0] }, { duration: 300, fill: "forwards" }).finished,
 * });
 * ```
 */
export async function changeRoom(
    roomId: RoomIdType,
    { position, facing, leaveFacing, onLeave, onEnter }: ChangeRoomOptions = {},
): Promise<boolean> {
    if (isChanging) {
        return false;
    }
    if (!RegisteredRooms.has(roomId)) {
        warn(`changeRoom: the room "${roomId}" does not exist`);
        return false;
    }
    isChanging = true;
    const { session } = world;
    const player = actors.get(config.player ?? "");
    const playerId = player?.id as CharacterIdType | undefined;
    const wasLocked = player?.locked;
    if (playerId) {
        movement.lock(playerId);
    }
    if (player?.present && leaveFacing) {
        turn(player, VECTORS[leaveFacing]);
        flushViews(player);
    }
    let hasChanged = false;
    try {
        // The map is loaded during the effect.
        const loading = maps.prepare(roomId).then(
            () => true,
            (error) => {
                reportError(`Loading the map of the room "${roomId}"`, error);
                return false;
            },
        );
        await runEffect("onLeave", onLeave);
        if ((await loading) && world.session === session) {
            if (position && playerId) {
                const { status } = await movement.teleport(playerId, {
                    ...position,
                    roomId,
                    facing,
                });
                hasChanged = navigator.currentRoomId === roomId && status !== "cancelled";
            } else {
                navigator.currentRoom = roomId;
                syncWorld();
                if (facing && playerId) {
                    movement.face(playerId, facing);
                }
                hasChanged = true;
            }
            refreshScreen();
        }
        await runEffect("onEnter", onEnter);
    } finally {
        isChanging = false;
        if (playerId && !wasLocked && world.session === session) {
            movement.unlock(playerId);
        }
    }
    return hasChanged;
}
