import type { MovementModel, MovementModelOrId } from "@/types";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import { warn } from "./errors";

export type MovementMode = "grid" | "free";
export type UpdateMode = "auto" | "manual";

export type CameraAxis = "both" | "x" | "y";

export interface RpgoriaOptions {
    /**
     * The id of the character controlled by the player. Its room is always the NQTR current room.
     * Every other character is an NPC, placed by its NQTR commitments.
     */
    player?: CharacterIdType;
    movement?: {
        /** @default "free" */
        mode?: MovementMode;
        /**
         * - `"auto"`: updated by the Pixi'VN ticker.
         * - `"manual"`: you call `movement.update(deltaTime)`.
         * @default "auto"
         */
        updateMode?: UpdateMode;
        /**
         * The size in pixels of a cell in the rooms without a registered map.
         * @default 32
         */
        cellSize?: number;
        /** Additional movement models, or replacements for `walk` (96 px/s) and `run` (176 px/s). */
        models?: MovementModel[];
        /**
         * If `false`, new characters are not solid unless they say otherwise.
         * @default true
         */
        solidCharacters?: boolean;
    };
    routine?: {
        /**
         * How many seconds of walking correspond to one unit of NQTR time. It is used to know how
         * far an NPC went while its room was not visible.
         * @default 60
         */
        secondsPerTimeUnit?: number;
    };
    camera?: {
        /**
         * The directions in which the camera moves.
         * @default "both"
         */
        axis?: CameraAxis;
        /** The smallest value of `camera.zoom`. @default no limit */
        minZoom?: number;
        /** The largest value of `camera.zoom`. @default no limit */
        maxZoom?: number;
    };
}

const DEFAULT_MODELS: MovementModel[] = [
    { id: "walk", speed: 96 },
    { id: "run", speed: 176 },
];

export const config = {
    initialized: false,
    player: undefined as CharacterIdType | undefined,
    mode: "free" as MovementMode,
    updateMode: "auto" as UpdateMode,
    cellSize: 32,
    solidCharacters: true,
    secondsPerTimeUnit: 60,
    cameraAxis: "both" as CameraAxis,
    minZoom: 0,
    maxZoom: Number.POSITIVE_INFINITY,
    models: new Map(DEFAULT_MODELS.map((m) => [m.id, m])),
};

export function applyOptions({ player, movement = {}, routine = {}, camera = {} }: RpgoriaOptions) {
    config.initialized = true;
    config.player = player;
    config.mode = movement.mode ?? "free";
    config.updateMode = movement.updateMode ?? "auto";
    config.cellSize = movement.cellSize ?? 32;
    config.solidCharacters = movement.solidCharacters ?? true;
    config.secondsPerTimeUnit = routine.secondsPerTimeUnit ?? 60;
    config.cameraAxis = camera.axis ?? "both";
    config.minZoom = camera.minZoom ?? 0;
    config.maxZoom = camera.maxZoom ?? Number.POSITIVE_INFINITY;
    config.models = new Map([...DEFAULT_MODELS, ...(movement.models ?? [])].map((m) => [m.id, m]));
}

export function resolveModel(model: MovementModelOrId = "walk"): MovementModel {
    if (typeof model !== "string") {
        return model;
    }
    const found = config.models.get(model);
    if (!found) {
        warn(`Movement model "${model}" not found, "walk" will be used`);
        return config.models.get("walk") ?? DEFAULT_MODELS[0];
    }
    return found;
}
