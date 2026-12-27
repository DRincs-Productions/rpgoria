import { turnTowards } from "@/behavior";
import { config } from "@/core/config";
import { warn } from "@/core/errors";
import { store } from "@/core/state";
import { cellSize, overlaps, toCell } from "@/maps";
import {
    type Actor,
    actors,
    areaAt,
    cellsAt,
    destinationOf,
    spatialOf,
    VECTORS,
} from "@/movement/actor";
import { currentMap, setOnMoved, world } from "@/movement/engine";
import { emit } from "@/movement/events";
import { commitmentOf, isNpc } from "@/routine";
import type { Rect, Vector } from "@/types";
import { type ActivityInterface, type CommitmentInterface, RegisteredRooms } from "@drincs/nqtr";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import type { ActivityPlacement } from "./RpgActivity";

/** What the player has in front. */
export type InteractionTarget =
    | {
          kind: "character";
          characterId: CharacterIdType;
          /** Its NQTR commitment: `commitment.run(props)` runs what happens when talking to it. */
          commitment: CommitmentInterface | undefined;
      }
    | {
          kind: "activity";
          /** `activity.run(props)` runs it. */
          activity: ActivityInterface;
      };

/* The activities of the room */

type PlacedActivity = ActivityInterface & {
    rpg?: ActivityPlacement;
    disabled?: boolean;
    hidden?: boolean;
};

function activitiesOf(trigger: "enter" | "interact") {
    const { roomId } = world;
    if (!roomId || !RegisteredRooms.has(roomId)) {
        return [];
    }
    const size = cellSize(currentMap());
    return (RegisteredRooms.get(roomId)?.activities ?? []).flatMap((activity) => {
        // NQTR has already checked the time and the date.
        const { rpg, disabled, hidden } = activity as PlacedActivity;
        if (!rpg || (rpg.trigger ?? "enter") !== trigger || disabled || hidden) {
            return [];
        }
        const inCells = (rpg.unit ?? (config.mode === "grid" ? "cell" : "pixel")) === "cell";
        const width = inCells ? size.width : 1;
        const height = inCells ? size.height : 1;
        const area: Rect = {
            x: rpg.x * width,
            y: rpg.y * height,
            width: (rpg.width ?? 1) * width,
            height: (rpg.height ?? 1) * height,
        };
        return [{ activity, area }];
    });
}

/** The areas where the player already is: it must leave them before entering again. */
let inside = new Set<string>();

/** The activities that start when the player walks into a point. */
export function activitiesAt({ x, y }: Vector) {
    return activitiesOf("enter").filter(
        ({ area }) =>
            x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height,
    );
}

/** The player has been put somewhere: the area where it is does not count as entered. */
export function resetActivities(player: Actor) {
    inside = new Set(
        player.present ? activitiesAt(spatialOf(player)).map(({ activity }) => activity.id) : [],
    );
}

setOnMoved((actor) => {
    if (isNpc(actor) || !actor.present) {
        return;
    }
    const found = activitiesAt(spatialOf(actor));
    const entered = found.filter(({ activity }) => !inside.has(activity.id));
    inside = new Set(found.map(({ activity }) => activity.id));
    for (const { activity } of entered) {
        emit("activityEntered", {
            characterId: actor.id as CharacterIdType,
            activity,
            roomId: world.roomId as string,
        });
    }
});

/* What is in front of a character */

/** The area in front of a character, including the one it occupies in free mode. */
function areaInFront(actor: Actor, reach: number | undefined): Rect {
    const map = currentMap();
    const size = cellSize(map);
    const vector = VECTORS[spatialOf(actor).facing];
    const position = destinationOf(actor);
    let area: Rect;
    let far: { x: number; y: number };
    if (config.mode === "grid") {
        const cells = cellsAt(actor, toCell(position, map), map);
        const [first, last] = [cells[0], cells[cells.length - 1]];
        area = {
            x: first.x * size.width,
            y: first.y * size.height,
            width: (last.x - first.x + 1) * size.width,
            height: (last.y - first.y + 1) * size.height,
        };
        far = { x: vector.x * (reach ?? size.width), y: vector.y * (reach ?? size.height) };
    } else {
        area = areaAt(actor, position, map);
        far = { x: vector.x * (reach ?? size.width / 2), y: vector.y * (reach ?? size.width / 2) };
    }
    return {
        x: area.x + Math.min(0, far.x),
        y: area.y + Math.min(0, far.y),
        width: area.width + Math.abs(far.x),
        height: area.height + Math.abs(far.y),
    };
}

function bodyOf(actor: Actor): Rect {
    const map = currentMap();
    if (config.mode === "free") {
        return areaAt(actor, spatialOf(actor), map);
    }
    const size = cellSize(map);
    const cells = cellsAt(actor, toCell(destinationOf(actor), map), map);
    const [first, last] = [cells[0], cells[cells.length - 1]];
    return {
        x: first.x * size.width,
        y: first.y * size.height,
        width: (last.x - first.x + 1) * size.width,
        height: (last.y - first.y + 1) * size.height,
    };
}

export interface InteractionOptions {
    /**
     * How far it can reach, in pixels.
     * @default one cell in grid mode, half a cell in free mode
     */
    reach?: number;
    /** Ignore what it returns `false` for, and look for something else. */
    filter?: (target: InteractionTarget) => boolean;
}

function find(
    characterId: string | undefined,
    { reach, filter = () => true }: InteractionOptions,
): InteractionTarget | undefined {
    const actor = actors.get(characterId ?? "");
    if (!actor?.present) {
        return undefined;
    }
    const front = areaInFront(actor, reach);
    const { x, y } = destinationOf(actor);
    const distance = (area: Rect) =>
        Math.hypot(area.x + area.width / 2 - x, area.y + area.height / 2 - y);
    const others = [...actors.values()]
        .filter((item) => item !== actor && item.present && overlaps(front, bodyOf(item)))
        .sort((a, b) => distance(bodyOf(a)) - distance(bodyOf(b)))
        .map(({ id }): InteractionTarget => {
            const characterId = id as CharacterIdType;
            return { kind: "character", characterId, commitment: commitmentOf(characterId) };
        });
    const activities = activitiesOf("interact")
        .filter(({ area }) => overlaps(front, area))
        .sort((a, b) => distance(a.area) - distance(b.area))
        .map(({ activity }): InteractionTarget => ({ kind: "activity", activity }));
    return [...others, ...activities].find(filter);
}

/** Turn the NPCs that were completing a step when the interaction began. */
export function updateInteraction(actor: Actor) {
    const interaction = store.data.interactions[actor.id];
    if (!interaction || interaction.turned || actor.step || !actor.present) {
        return;
    }
    interaction.turned = true;
    const other = actors.get(interaction.with);
    if (other?.present) {
        turnTowards(actor, other);
    }
}

/**
 * The interaction between the player and what it has in front. Call it from your button: RPGoria only
 * stops the NPC and turns it, everything else is up to your game.
 * @example
 * ```ts
 * async function onActionButton() {
 *     const target = rpgoria.interaction.start();
 *     if (target?.kind === "character") {
 *         movement.lock("mc");
 *         await target.commitment?.run({});
 *         movement.unlock("mc");
 *         rpgoria.interaction.end(target.characterId);
 *     } else {
 *         await target?.activity.run({});
 *     }
 * }
 * ```
 */
export const interaction = {
    /**
     * What a character has in front, without doing anything: e.g. to show the action button.
     * @param characterId The player, if omitted.
     */
    find(
        characterId: CharacterIdType | undefined = config.player,
        options: InteractionOptions = {},
    ): InteractionTarget | undefined {
        return find(characterId, options);
    },
    /**
     * As {@link find}, but an NPC also stops, after completing its step in grid mode, and turns
     * towards the character. It stays still until {@link end}, even if the game is saved and loaded.
     * @returns `undefined` if there is nothing in front.
     */
    start(
        characterId: CharacterIdType | undefined = config.player,
        options: InteractionOptions = {},
    ): InteractionTarget | undefined {
        const target = find(characterId, options);
        if (target?.kind === "character" && characterId) {
            interaction.hold(target.characterId, characterId);
        }
        return target;
    },
    /** Stop an NPC and turn it towards a character, wherever they are in the room. */
    hold(npcId: CharacterIdType, characterId: CharacterIdType | undefined = config.player): void {
        const actor = actors.get(npcId);
        if (!actor?.present || !isNpc(actor) || !characterId) {
            warn(`interaction: "${npcId}" is not an NPC of the current room`);
            return;
        }
        store.data.interactions[npcId] = { with: characterId };
        actor.buffered = undefined;
        updateInteraction(actor);
    },
    /**
     * Emit `activityEntered` for an activity of the current room, as if the player had walked into
     * it: for the activities that begin in your own way.
     * @returns `false` if NQTR says that the activity is not available now.
     */
    enter(activityId: string): boolean {
        const found = [...activitiesOf("enter"), ...activitiesOf("interact")].find(
            ({ activity }) => activity.id === activityId,
        );
        if (!found || !config.player) {
            return false;
        }
        emit("activityEntered", {
            characterId: config.player,
            activity: found.activity,
            roomId: world.roomId as string,
        });
        return true;
    },
    /** Let an NPC, or all of them, go back to what they were doing. */
    end(npcId?: CharacterIdType): void {
        for (const id of npcId === undefined ? Object.keys(store.data.interactions) : [npcId]) {
            delete store.data.interactions[id];
        }
    },
};
