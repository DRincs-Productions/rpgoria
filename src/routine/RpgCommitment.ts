import type { Direction, MovementModelOrId, Position } from "@/types";
import { CommitmentBaseModel, type CommitmentInterface, type CommitmentProps } from "@drincs/nqtr";
import type { CharacterIdType, CharacterInterface } from "@drincs/pixi-vn/characters";

export interface RoutePoint extends Position {
    /** How many seconds the character stays here. */
    wait?: number;
    /** The direction to face here, e.g. while waiting. @default the direction of the walk */
    facing?: Direction;
    /** Called when the character gets here in the current room, not while the room is not visible. */
    onReach?: (characterId: CharacterIdType) => void;
}

export interface WanderArea {
    /**
     * How far the character goes, in cells.
     * @default 3
     */
    radius?: number;
    /**
     * The shortest and the longest pause between two walks, in seconds.
     * @default [1, 4]
     */
    pause?: [min: number, max: number];
}

/** Where a character carries out its activity. */
export interface RpgPlacement {
    /** Where the activity takes place. */
    position: RoutePoint;
    /**
     * Where the character appears when it comes from another room (e.g. a door), before walking to
     * {@link position}.
     * @default the {@link position}
     */
    spawn?: Position;
    /** Other points to reach in order, after {@link position}. */
    path?: RoutePoint[];
    /** Start again from {@link position} after the last point of the {@link path}. */
    loop?: boolean;
    /** Walk around freely after the end of the route, until the activity ends. */
    wander?: boolean | WanderArea;
    /** The direction to face at the end of the route. */
    facing?: Direction;
    /** @default the `movement` of the character */
    movement?: MovementModelOrId;
}

/**
 * A NQTR commitment that also says where the character is inside the room. Any other commitment
 * class works too, if its instances have a `rpg` property.
 * @example
 * ```ts
 * const emmaWalk = new RpgCommitment("emma_walk", "emma", {
 *     timeSlot: { from: 8, to: 12 },
 *     rpg: {
 *         position: { x: 3, y: 4, unit: "cell" },
 *         path: [{ x: 9, y: 4, unit: "cell", wait: 2 }],
 *         loop: true,
 *     },
 * });
 * RegisteredCommitments.add(emmaWalk);
 * RegisteredRooms.add(new RoomBaseModel("village", town, { name: "Village", routine: [emmaWalk] }));
 * ```
 */
export class RpgCommitment extends CommitmentBaseModel {
    readonly rpg: RpgPlacement;

    constructor(
        id: string,
        character:
            | (CharacterInterface | CharacterIdType)
            | (CharacterInterface | CharacterIdType)[]
            | undefined,
        props: CommitmentProps & { rpg: RpgPlacement },
    ) {
        super(id, character, props);
        this.rpg = props.rpg;
    }
}

export function placementOf(commitment: CommitmentInterface | undefined): RpgPlacement | undefined {
    const placement = (commitment as { rpg?: RpgPlacement } | undefined)?.rpg;
    return placement?.position ? placement : undefined;
}
