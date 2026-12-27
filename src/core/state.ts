import type { Direction } from "@/types";

/** The last known position of a character. It is kept when the character is unregistered. */
export interface SpatialData {
    x: number;
    y: number;
    facing: Direction;
    rotation: number;
    /** The room the position refers to. */
    roomId?: string;
}

/** The activity RPGoria is following for an NPC. */
export interface AssignmentData {
    commitmentId: string;
    roomId: string;
    /** The point of the route to reach. */
    index: number;
    /** The NQTR instant the position refers to. */
    at: number;
    /**
     * - `"following"`: the NPC is walking its route.
     * - `"suspended"`: the game took control of the NPC (see `rpgoria.routine.continue`).
     * - `"done"`: the route is finished.
     */
    status: "following" | "suspended" | "done";
    /** The position at the instant {@link at}. If missing, the NPC is at the beginning of the route. */
    x?: number;
    y?: number;
    /** Begin from the position of the activity instead of its spawn point. */
    skipSpawn?: boolean;
}

/** What an NPC does by itself (see `rpgoria.behavior`). */
export type BehaviorData =
    | {
          kind: "follow";
          targetId: string;
          distance?: number;
          movement?: string;
          betweenRooms?: boolean;
      }
    | {
          kind: "wander";
          /** The center of the area, in pixels. */
          home: { x: number; y: number };
          radius?: number;
          pause?: [min: number, max: number];
          movement?: string;
      };

export interface CameraData {
    x: number;
    y: number;
    zoom: number;
    /** The zoom that the camera is smoothly reaching. */
    zoomGoal?: number;
    /** The character to follow: `undefined` is the player, `null` is nobody. */
    target?: string | null;
}

/** A layer created with `rpgoria.layers.create`. */
export interface LayerData {
    id: string;
    type?: string;
    sortMode: "y" | "none";
    parallax?: number;
    /** The name of the `onCharacterRemove` handler, as registered with `eventDecorator`. */
    onCharacterRemove?: string;
    memory?: unknown;
}

/** The RPGoria state: it is saved, restored with the save and rewound when the player goes back. */
export interface RpgoriaGameState {
    characters: { [characterId: string]: SpatialData };
    assignments: { [characterId: string]: AssignmentData };
    /** The most advanced NQTR instant processed: the routines never go back. */
    lastProcessed?: number;
    layers?: LayerData[];
    camera: CameraData;
    behaviors: { [characterId: string]: BehaviorData };
    /** The NPCs that are still because someone is interacting with them. */
    interactions: { [characterId: string]: { with: string; turned?: boolean } };
}

export function emptyState(): RpgoriaGameState {
    return {
        characters: {},
        assignments: {},
        camera: { x: 0, y: 0, zoom: 1 },
        behaviors: {},
        interactions: {},
    };
}

/** The live state. */
export const store = { data: emptyState() };
