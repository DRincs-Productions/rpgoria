import { config } from "@/core/config";
import { store } from "@/core/state";
import { moveLayers } from "@/layers";
import { actors } from "@/movement/actor";
import { currentMap, world } from "@/movement/engine";
import type { Vector } from "@/types";
import { canvas } from "@drincs/pixi-vn/canvas";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";

function targetId(): string | undefined {
    const { target } = store.data.camera;
    return target === null ? undefined : (target ?? config.player);
}

/** Inside the map, or centered if the map is smaller than the screen. */
function limit(value: number, screen: number, size: number | undefined) {
    if (size === undefined) {
        return value;
    }
    return size <= screen ? (size - screen) / 2 : Math.max(0, Math.min(value, size - screen));
}

/** Follow the target and move the layers. */
export function updateCamera() {
    // While the map is loading, the old room stays where it is.
    if (!canvas.isInitialized || !config.initialized || !world.ready) {
        return;
    }
    const { camera } = store.data;
    const width = canvas.width / camera.zoom;
    const height = canvas.height / camera.zoom;
    const target = actors.get(targetId() ?? "");
    if (target?.present) {
        camera.x = target.visual.x - width / 2;
        camera.y = target.visual.y - height / 2;
    }
    const map = currentMap();
    camera.x =
        config.cameraAxis === "y" ? 0 : limit(camera.x, width, map && map.columns * map.cellWidth);
    camera.y =
        config.cameraAxis === "x" ? 0 : limit(camera.y, height, map && map.rows * map.cellHeight);
    moveLayers(camera, camera.zoom);
}

/** The camera moves the layers created with `rpgoria.layers.create`. At first it follows the player. */
export const camera = {
    /** The left side of the visible area, in pixels of the map. Setting it stops following. */
    get x(): number {
        return store.data.camera.x;
    },
    set x(value: number) {
        store.data.camera.x = value;
        store.data.camera.target = null;
        updateCamera();
    },
    /** The top side of the visible area, in pixels of the map. Setting it stops following. */
    get y(): number {
        return store.data.camera.y;
    },
    set y(value: number) {
        store.data.camera.y = value;
        store.data.camera.target = null;
        updateCamera();
    },
    /** How much the layers are enlarged. @default 1 */
    get zoom(): number {
        return store.data.camera.zoom;
    },
    set zoom(value: number) {
        if (Number.isFinite(value) && value > 0) {
            store.data.camera.zoom = value;
            updateCamera();
        }
    },
    /** The character kept in the center of the screen. */
    get target(): CharacterIdType | undefined {
        return targetId() as CharacterIdType | undefined;
    },
    /**
     * Keep a character in the center of the screen, without going beyond the limits of the map. A
     * map smaller than the screen is centered.
     */
    follow(characterId: CharacterIdType): void {
        store.data.camera.target = characterId;
        updateCamera();
    },
    /**
     * The point of the map, in pixels, under a point of the canvas: it turns a click into a
     * destination.
     * @example
     * ```ts
     * stage.on("pointerdown", (event) => {
     *     const point = camera.toMap(event.getLocalPosition(stage));
     *     movement.moveTo("mc", { ...point, unit: "pixel" });
     * });
     * ```
     */
    toMap({ x, y }: Vector): Vector {
        const { zoom, ...origin } = store.data.camera;
        return { x: x / zoom + origin.x, y: y / zoom + origin.y };
    },
    /** The point of the canvas where a point of the map, in pixels, is drawn. */
    toScreen({ x, y }: Vector): Vector {
        const { zoom, ...origin } = store.data.camera;
        return { x: (x - origin.x) * zoom, y: (y - origin.y) * zoom };
    },
};
