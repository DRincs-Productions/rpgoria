import type {
    Direction,
    Footprint,
    MovementModelOrId,
    Position,
    VisualChanges,
    VisualState,
} from "@/types";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";

export interface CharacterMapProps {
    /**
     * Where the character is at the beginning of the game. Only for the player: the NPCs are placed
     * by their NQTR commitments.
     */
    position?: Position;
    /** @default "down" */
    facing?: Direction;
    /**
     * Whether it blocks, and is blocked by, the other solid characters.
     * @default the `solidCharacters` of `rpgoria.init`
     */
    solid?: boolean;
    /**
     * The area occupied by the character, whatever the size of its image.
     * @default one cell in grid mode, 60% x 40% of a cell in free mode
     */
    footprint?: Footprint;
    /** @default "walk" */
    movement?: MovementModelOrId;
}

/** What can be registered in `RegisteredCharacterMapElements`. */
export interface CharacterMapElement extends Readonly<CharacterMapProps> {
    readonly characterId: CharacterIdType;
    /** Optional: the images are usually updated by a {@link RpgCharacterInterface} in a layer. */
    onVisualUpdate?(state: VisualState, changes: VisualChanges): void;
}

/**
 * A character that can move on the maps. It describes the character, not its image: extend it to
 * add your own properties.
 * @example
 * ```ts
 * RegisteredCharacterMapElements.add(
 *     new CharacterMapStoredClass("mc", { position: { x: 5, y: 3, unit: "cell" } }),
 *     new CharacterMapStoredClass("emma", { movement: { id: "walk", speed: 60 } }),
 * );
 * ```
 */
export class CharacterMapStoredClass implements CharacterMapElement {
    readonly position?: Position;
    readonly facing?: Direction;
    readonly solid?: boolean;
    readonly footprint?: Footprint;
    readonly movement?: MovementModelOrId;

    constructor(
        /** The id of the Pixi'VN character. */
        readonly characterId: CharacterIdType,
        props: CharacterMapProps = {},
    ) {
        this.position = props.position;
        this.facing = props.facing;
        this.solid = props.solid;
        this.footprint = props.footprint;
        this.movement = props.movement;
    }
}
