import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import type { ContainerChild } from "@drincs/pixi-vn/pixi.js";

declare global {
    namespace PixiMixins {
        interface Container<C extends ContainerChild = ContainerChild> {
            /**
             * The depth used by the layers with `sortMode: "y"`, instead of the local `y`.
             * It is ignored if it is not a finite number.
             */
            rpgDepth?: number;
        }
    }
}

export type Direction = "up" | "down" | "left" | "right";

/** A two-dimensional vector. As a direction, only its orientation matters, not its length. */
export interface Vector {
    x: number;
    y: number;
}

export interface Position extends Vector {
    /**
     * - `"pixel"`: pixels, relative to the origin of the map.
     * - `"cell"`: column and row of the map, starting from 0. The position is the center of the cell.
     * @default "cell" in grid mode, "pixel" in free mode
     */
    unit?: "pixel" | "cell";
}

/** An area in pixels. */
export interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** A timing function, or the four control points of a cubic Bézier curve (as in Motion and Anime.js). */
export type Ease = ((progress: number) => number) | readonly [number, number, number, number];

/** How a character moves. */
export interface MovementModel {
    /** The name of the movement (e.g. `"walk"`). The views receive it as `movementId`. */
    id: string;
    /** The speed, in pixels per second. */
    speed: number;
    /**
     * Grid mode only: the timing of a single step. The result is limited to 0-1, so a character
     * never goes beyond the cell.
     * @default linear
     */
    ease?: Ease;
    /**
     * Free mode only: how fast the character reaches {@link speed}, in pixels per second squared.
     * If it is not set, the speed is reached immediately. Stopping is always immediate.
     */
    acceleration?: number;
}

/**
 * What shows the destination of a `moveTo`: any PixiJS or Pixi'VN component. You add it to a layer,
 * RPGoria moves it and shows it only during the movement.
 */
export interface DestinationMarker {
    x: number;
    y: number;
    visible: boolean;
}

/** A movement model, or the id of a model declared in `rpgoria.init`. */
export type MovementModelOrId = "walk" | "run" | (string & {}) | MovementModel;

/** The area occupied by a character, centered on its position. */
export interface Footprint {
    width: number;
    height: number;
    /** @default "cell" in grid mode, "pixel" in free mode */
    unit?: "pixel" | "cell";
}

/** What the view of a character needs to draw it. */
export interface VisualState {
    /** The horizontal position in pixels, interpolated during the movement. */
    x: number;
    /** The vertical position in pixels, interpolated during the movement. */
    y: number;
    facing: Direction;
    /** The direction in radians (0 right, π/2 down). It is kept when the character stops. */
    rotation: number;
    /** The direction in degrees (0 right, 90 down). It is kept when the character stops. */
    angle: number;
    /** The effective horizontal speed, in pixels per second. */
    velocityX: number;
    /** The effective vertical speed, in pixels per second. */
    velocityY: number;
    /** The effective speed, in pixels per second. */
    speed: number;
    isMoving: boolean;
    /** The id of the {@link MovementModel} in use, or `null` when the character is not moving. */
    movementId: string | null;
    /** `false` when the character is not in the current room, so its view should be hidden. */
    isPresent: boolean;
    /** The seconds elapsed since the previous update. A change of this value alone is not notified. */
    deltaTime: number;
}

/** The properties of {@link VisualState} that changed since the last notification. */
export type VisualChanges = Partial<Omit<VisualState, "deltaTime">>;

/**
 * The contract of a canvas component that shows a character. Any Pixi'VN component can implement it:
 * add it as a direct child of a layer with `type: "characters"` and RPGoria will update it.
 */
export interface RpgCharacterInterface {
    readonly characterId: CharacterIdType;
    x: number;
    y: number;
    rpgDepth?: number;
    /** Called synchronously, only when something changed. */
    onVisualUpdate(state: VisualState, changes: VisualChanges): void;
    /** An additional callback, called after {@link onVisualUpdate}. */
    visualUpdateCallback?: OnVisualUpdate;
}

export type OnVisualUpdate = (state: VisualState, changes: VisualChanges) => void;

/** A readonly copy of the state of a character. */
export interface CharacterState {
    readonly characterId: CharacterIdType;
    /** The room of the character according to NQTR. */
    readonly roomId: string | undefined;
    /** `true` if the character is in the current room and occupies a position. */
    readonly isPresent: boolean;
    /** The position in pixels, or `undefined` if the character has no valid position. */
    readonly position: Readonly<Vector> | undefined;
    /** The cell of the position. */
    readonly cell: Readonly<Vector> | undefined;
    readonly facing: Direction;
    readonly rotation: number;
    readonly angle: number;
    readonly isMoving: boolean;
    /** `true` while a teleport of this character is being prepared. */
    readonly isTeleporting: boolean;
    readonly isLocked: boolean;
    /** `true` between `rpgoria.interaction.start` and `rpgoria.interaction.end`. */
    readonly isInteracting: boolean;
    readonly movementId: string | null;
}

export type MoveToCancelReason =
    "explicit" | "replaced" | "manual_input" | "teleport" | "unregistered";

export type MoveToResult =
    | { status: "reached" }
    /** The destination can't be reached: the character stopped at the nearest reachable point. */
    | { status: "reached_nearest" }
    /** The destination can't be reached, and no other point is nearer than the current one. */
    | { status: "unreachable" }
    | { status: "cancelled"; reason?: MoveToCancelReason };

export type TeleportStatus =
    "reached" | "reached_nearest" | "unchanged" | "unreachable" | "cancelled" | "failed";

export interface TeleportResult {
    status: TeleportStatus;
    /** The effective position in pixels, if the character has one. */
    position?: Vector;
    /** The room of the character after the operation. */
    roomId?: string;
}
