import { config } from "@/core/config";
import { isolate } from "@/core/errors";
import type { Direction, MoveToResult, Vector } from "@/types";
import type { ActivityInterface } from "@drincs/nqtr";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";

interface BaseEvent {
    readonly characterId: CharacterIdType;
}

export interface MovementEvents {
    movementStart: BaseEvent & { readonly position: Vector; readonly movementId: string };
    movementEnd: BaseEvent & { readonly position: Vector };
    /** In grid mode it is emitted at the end of each step, in free mode at each update. */
    positionChanged: BaseEvent & {
        readonly from: Vector;
        readonly to: Vector;
        readonly fromCell: Vector;
        readonly toCell: Vector;
    };
    facingChanged: BaseEvent & { readonly from: Direction; readonly to: Direction };
    /** Emitted once until the character moves again, or is blocked by something else. */
    movementBlocked: BaseEvent & {
        readonly by: "map" | "character";
        readonly otherId?: CharacterIdType;
        readonly direction: Direction;
    };
    teleported: BaseEvent & {
        readonly from: Vector | undefined;
        readonly fromRoomId: string | undefined;
        readonly to: Vector;
        readonly roomId: string | undefined;
    };
    /**
     * The player enters the area of an NQTR activity with `trigger: "enter"`. RPGoria doesn't run
     * the activity: call `activity.run(props)`.
     */
    activityEntered: BaseEvent & { readonly activity: ActivityInterface; readonly roomId: string };
    /**
     * A character reaches the one it is following. It is emitted again only after it has been far
     * from it.
     */
    targetReached: BaseEvent & { readonly targetId: CharacterIdType };
    /** Emitted when `moveTo` ends by itself, not when it is cancelled. */
    moveToCompleted: BaseEvent & { readonly target: Vector; readonly result: MoveToResult };
    /** A character walks into another one. Emitted once per contact. */
    characterEncounter: BaseEvent & {
        readonly otherId: CharacterIdType;
        /** Whether the other character stops this one, unless a handler decides otherwise. */
        readonly willBlock: boolean;
        /** Let the character pass, like returning `{ block: false }`. */
        preventDefault(): void;
    };
}

export type MovementEventName = keyof MovementEvents;

/** What a `characterEncounter` handler can decide. */
export interface EncounterDecision {
    block?: boolean;
}

export type MovementHandler<E extends MovementEventName> = (
    event: MovementEvents[E],
) => // biome-ignore lint/suspicious/noConfusingVoidType: a handler without a decision returns nothing
E extends "characterEncounter" ? EncounterDecision | void : void;

export interface MovementHandlerOptions<E extends MovementEventName = MovementEventName> {
    event: E;
    /** Only the events of the player, or only those of the other characters. */
    actor?: "player" | "npc";
    /** Only the events of this character. */
    characterId?: CharacterIdType;
    /** Remove the handler after the first call. */
    once?: boolean;
    handler: MovementHandler<E>;
}

const handlers: MovementHandlerOptions<any>[] = [];

/**
 * Listen to the movement of the characters. Handlers are synchronous and are not saved: register
 * them when the game starts.
 * @returns A function that removes the handler.
 * @example
 * ```ts
 * addMovementHandler({
 *     event: "positionChanged",
 *     actor: "player",
 *     handler: ({ toCell }) => {
 *         if (toCell.x === 5 && toCell.y === 2) enterHouse();
 *     },
 * });
 * ```
 */
export function addMovementHandler<E extends MovementEventName>(
    options: MovementHandlerOptions<E>,
): () => void {
    const entry = { ...options };
    handlers.push(entry);
    return () => remove(entry);
}

function remove(entry: MovementHandlerOptions<any>) {
    const index = handlers.indexOf(entry);
    if (index >= 0) {
        handlers.splice(index, 1);
    }
}

/**
 * Call the handlers: first the general ones, then those of the specific character.
 * @returns The decision, where the last explicit value wins.
 */
export function emit<E extends MovementEventName>(
    name: E,
    event: MovementEvents[E],
): EncounterDecision {
    const decision: EncounterDecision = {};
    const actor = event.characterId === config.player ? "player" : "npc";
    const matching = handlers.filter(
        (h) =>
            h.event === name &&
            (h.actor === undefined || h.actor === actor) &&
            (h.characterId === undefined || h.characterId === event.characterId),
    );
    for (const isLocal of [false, true]) {
        for (const entry of matching) {
            if ((entry.characterId !== undefined) !== isLocal) {
                continue;
            }
            if (entry.once) {
                remove(entry);
            }
            const result = isolate(
                `The "${name}" handler`,
                () => entry.handler(event) as EncounterDecision | undefined,
                event.characterId,
            );
            if (typeof result?.block === "boolean") {
                decision.block = result.block;
            }
        }
    }
    return decision;
}
