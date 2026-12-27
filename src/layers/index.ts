import { isolate } from "@/core/errors";
import { canvas, Container } from "@drincs/pixi-vn/canvas";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import { PixiError } from "@drincs/pixi-vn/core";
import type { Container as PixiContainer } from "@drincs/pixi-vn/pixi.js";

/**
 * Remove the view of a character from a layer. It must be synchronous, and must tolerate a layer
 * without that view.
 */
export type OnCharacterRemove = (characterId: CharacterIdType, layer: Container<any>) => void;

/**
 * - `"y"`: at each update, the direct children are ordered by `rpgDepth`, or by `y`.
 * - `"none"`: the order is not changed.
 */
export type LayerSortMode = "y" | "none";

/** A layer that contains the views of the characters. */
export interface CharactersLayerOptions {
    type: "characters";
    /**
     * Called by `rpgoria.characters.removeFromMap`.
     */
    onCharacterRemove: OnCharacterRemove;
    /** @default "y" */
    sortMode?: LayerSortMode;
    /** See {@link StaticLayerOptions.parallax}. @default 1 */
    parallax?: number;
}

export interface StaticLayerOptions {
    /** @default "static" */
    type?: "static";
    /** @default "none" */
    sortMode?: LayerSortMode;
    /**
     * How much the layer follows the camera: 0 is still (e.g. the sky), 0.5 moves at half speed,
     * 1 is the place where the characters walk.
     * @default 1
     */
    parallax?: number;
}

export type LayerOptions = CharactersLayerOptions | StaticLayerOptions;

interface LayerRecord {
    id: string;
    container: Container<any>;
    type: "characters" | "static";
    sortMode: LayerSortMode;
    parallax: number;
    onCharacterRemove?: OnCharacterRemove;
}

/** In order of creation. */
let records: LayerRecord[] = [];

/** Whether Pixi'VN still shows the layer: the game can remove it, and add it again later. */
function isInCanvas(record: LayerRecord) {
    return canvas.isInitialized && canvas.layers.get(record.id) === record.container;
}

/** A ready-made `onCharacterRemove`: it removes, without destroying them, the views of the character. */
export function removeCharacterView(characterId: CharacterIdType, layer: Container<any>): void {
    for (const child of [...layer.children]) {
        if ((child as { characterId?: unknown }).characterId === characterId) {
            layer.removeChild(child);
        }
    }
}

function createLayer(id: string, options: LayerOptions): Container<any> {
    if (options.type === "characters" && typeof options.onCharacterRemove !== "function") {
        throw new PixiError(
            "invalid_usage",
            `[RPGoria] The layer "${id}" has type "characters", so it needs onCharacterRemove`,
        );
    }
    const container = new Container<any>();
    const added = canvas.layers.add(id, container);
    // Pixi'VN allows two layers with the same label, but only the first one can be found by its id.
    if (!added || canvas.layers.get(id) !== container) {
        container.removeFromParent();
        throw new PixiError("invalid_usage", `[RPGoria] The layer id "${id}" is not available`);
    }
    records = records.filter((record) => record.id !== id);
    const type = options.type ?? "static";
    records.push({
        id,
        container,
        type,
        sortMode: options.sortMode ?? (type === "characters" ? "y" : "none"),
        parallax: options.parallax ?? 1,
        onCharacterRemove: options.type === "characters" ? options.onCharacterRemove : undefined,
    });
    return container;
}

export const layers = {
    /**
     * Create a layer and add it to the canvas, above the existing ones. Then manage it with
     * `canvas.layers`. The layers belong to the game: they are not saved, and loading a save
     * doesn't touch them.
     * @throws {PixiError} if the id is already used by another layer.
     * @example
     * ```ts
     * const people = rpgoria.layers.create("people", {
     *     type: "characters",
     *     onCharacterRemove: removeCharacterView,
     * });
     * people.addChild(new CharacterAnimatedSprite({ characterId: "mc", defaultSpritesheet: "mc" }));
     * ```
     */
    create(id: string, options: LayerOptions = {}): Container<any> {
        return createLayer(id, options);
    },
};

/** The direct children of the layers with `type: "characters"`. */
export function characterLayerChildren(): PixiContainer[] {
    return records
        .filter((record) => record.type === "characters" && isInCanvas(record))
        .flatMap((record) => [...record.container.children]);
}

export function removeViews(characterId: string) {
    const eligible = records.filter((r) => r.type === "characters" && isInCanvas(r));
    for (const { id, container, onCharacterRemove } of eligible) {
        isolate(
            "onCharacterRemove",
            () => onCharacterRemove?.(characterId as CharacterIdType, container),
            characterId,
            id,
        );
    }
}

/* Camera */

/**
 * Move the layers according to the point of the map in the top left corner of the screen.
 * @param still The point in the same corner for a layer that doesn't follow the camera: with a zoom
 * it isn't 0, or the background would slide sideways while the camera zooms.
 */
export function moveLayers(
    { x, y }: { x: number; y: number },
    zoom: number,
    still: { x: number; y: number },
) {
    for (const { container, parallax } of records.filter(isInCanvas)) {
        // Whole pixels, or the pixel art would flicker. The sum avoids -0.
        container.x = 0 - Math.round((x * parallax + still.x * (1 - parallax)) * zoom);
        container.y = 0 - Math.round((y * parallax + still.y * (1 - parallax)) * zoom);
        container.scale.set(zoom);
    }
}

/* Y-sort */

function depthOf(child: PixiContainer): number {
    const { rpgDepth } = child;
    if (typeof rpgDepth === "number" && Number.isFinite(rpgDepth)) {
        return rpgDepth;
    }
    return Number.isFinite(child.y) ? child.y : 0;
}

/** Order the direct children of a container by depth, only if they are not already ordered. */
export function sortByDepth(container: PixiContainer) {
    // Setting `zIndex` on a child turns on the PixiJS sort, which would undo this one.
    container.sortableChildren = false;
    const items = container.children.map((child) => ({ child, depth: depthOf(child) }));
    if (items.every((item, i) => i === 0 || items[i - 1].depth <= item.depth)) {
        return;
    }
    items.sort((a, b) => a.depth - b.depth);
    let index = 0;
    for (const { child } of items) {
        if (child.parent !== container) {
            continue;
        }
        if (container.children[index] !== child) {
            container.setChildIndex(child, index);
        }
        index++;
    }
}

export function sortLayers() {
    for (const record of [...records]) {
        if (record.sortMode === "y" && records.includes(record) && isInCanvas(record)) {
            sortByDepth(record.container);
        }
    }
}
