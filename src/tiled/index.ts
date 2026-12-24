import type { RoomMapData } from "@/maps";
import type { Position, Rect } from "@/types";
import {
    Assets,
    canvasComponentDecorator,
    Container,
    Rectangle,
    Texture,
} from "@drincs/pixi-vn/canvas";
import type { ContainerMemory } from "@drincs/pixi-vn/canvas";
import { PixiError } from "@drincs/pixi-vn/core";
import { default as PIXI } from "@drincs/pixi-vn/pixi.js";
import type { Texture as PixiTexture } from "@drincs/pixi-vn/pixi.js";

/* The part of the Tiled JSON format that is used: https://doc.mapeditor.org/en/stable/reference/json-map-format/ */

export interface TiledProperty {
    name: string;
    type?: string;
    value: unknown;
}

export interface TiledObject {
    name: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
    gid?: number;
    properties?: TiledProperty[];
}

export interface TiledLayerData {
    name: string;
    type: "tilelayer" | "objectgroup" | "group" | "imagelayer";
    data?: number[] | string;
    chunks?: unknown[];
    encoding?: string;
    compression?: string;
    objects?: TiledObject[];
    layers?: TiledLayerData[];
    opacity?: number;
    properties?: TiledProperty[];
}

export interface TiledTileset {
    firstgid: number;
    /** The file of an external tileset. */
    source?: string;
    image?: string;
    columns?: number;
    tilewidth?: number;
    tileheight?: number;
    margin?: number;
    spacing?: number;
    tiles?: { id: number; properties?: TiledProperty[] }[];
}

export interface TiledMap {
    width: number;
    height: number;
    tilewidth: number;
    tileheight: number;
    orientation?: string;
    infinite?: boolean;
    layers: TiledLayerData[];
    tilesets: TiledTileset[];
}

const FLIP_HORIZONTAL = 0x80000000;
const FLIP_VERTICAL = 0x40000000;
const FLIP_DIAGONAL = 0x20000000;
const GID_MASK = 0x0fffffff;

function invalid(message: string) {
    return new PixiError("invalid_usage", `[RPGoria] Tiled: ${message}`);
}

function isEnabled(item: { properties?: TiledProperty[] }, name: string) {
    return item.properties?.some((p) => p.name === name && p.value === true) ?? false;
}

function flatten(layers: TiledLayerData[]): TiledLayerData[] {
    return layers.flatMap((layer) =>
        layer.type === "group" ? flatten(layer.layers ?? []) : [layer],
    );
}

function gidsOf(layer: TiledLayerData): number[] {
    if (layer.chunks || !layer.data) {
        throw invalid(`the layer "${layer.name}" has no data: infinite maps are not supported`);
    }
    if (Array.isArray(layer.data)) {
        return layer.data;
    }
    if (layer.compression) {
        throw invalid(
            `the layer "${layer.name}" is compressed: set the Tile Layer Format to CSV or uncompressed Base64`,
        );
    }
    const bytes = Uint8Array.from(atob(layer.data), (char) => char.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    return Array.from({ length: bytes.length / 4 }, (_, i) => view.getUint32(i * 4, true));
}

function tilesetOf(map: TiledMap, gid: number): TiledTileset | undefined {
    let found: TiledTileset | undefined;
    for (const tileset of map.tilesets) {
        if (tileset.firstgid <= gid && (!found || tileset.firstgid > found.firstgid)) {
            found = tileset;
        }
    }
    return found;
}

/**
 * Read where the characters can walk from a Tiled map (orthogonal, not infinite, external tilesets
 * already loaded). In Tiled, use the boolean custom property `collides`:
 * - on a tile of a tileset: its cells are blocked, in any layer;
 * - on a Tile Layer: all its tiles are blocked;
 * - on an Object Layer, or on a single object: the rectangles are obstacles, not aligned to the cells.
 *
 * The objects of an Object Layer called `entrances` are the entrances of the room: their name is the
 * id of the room the player comes from, or `default`.
 */
export function tiledToRoomMap(map: TiledMap): RoomMapData {
    if (map.infinite || (map.orientation && map.orientation !== "orthogonal")) {
        throw invalid("only orthogonal maps with a fixed size are supported");
    }
    const blocked = new Uint8Array(map.width * map.height);
    const obstacles: Rect[] = [];
    const entrances: { [id: string]: Position } = {};
    const solidTiles = new Set<number>();
    for (const { firstgid, tiles = [] } of map.tilesets) {
        for (const tile of tiles) {
            if (isEnabled(tile, "collides")) {
                solidTiles.add(firstgid + tile.id);
            }
        }
    }
    for (const layer of flatten(map.layers)) {
        const isSolid = isEnabled(layer, "collides");
        if (layer.type === "tilelayer") {
            gidsOf(layer).forEach((value, i) => {
                const gid = value & GID_MASK;
                if (gid !== 0 && (isSolid || solidTiles.has(gid))) {
                    blocked[i] = 1;
                }
            });
        } else if (layer.type === "objectgroup") {
            for (const object of layer.objects ?? []) {
                const { x, y, width = 0, height = 0 } = object;
                // The origin of a tile object is its bottom left corner.
                const top = object.gid === undefined ? y : y - height;
                if (layer.name === "entrances") {
                    entrances[object.name || "default"] = {
                        x: x + width / 2,
                        y: top + height / 2,
                        unit: "pixel",
                    };
                } else if ((isSolid || isEnabled(object, "collides")) && width > 0 && height > 0) {
                    obstacles.push({ x, y: top, width, height });
                }
            }
        }
    }
    return {
        columns: map.width,
        rows: map.height,
        cellWidth: map.tilewidth,
        cellHeight: map.tileheight,
        blocked,
        obstacles,
        entrances,
    };
}

interface LoadedMap {
    map: TiledMap;
    /** The image of each tileset. */
    textures: Map<TiledTileset, PixiTexture>;
}

const loadedMaps = new Map<string, Promise<LoadedMap>>();

function loadMap(asset: string): Promise<LoadedMap> {
    let loading = loadedMaps.get(asset);
    if (!loading) {
        loading = readMap(asset);
        loadedMaps.set(asset, loading);
        // A failed loading can be tried again.
        loading.catch(() => loadedMaps.delete(asset));
    }
    return loading;
}

async function readMap(asset: string): Promise<LoadedMap> {
    const json = await Assets.load<TiledMap>(asset);
    if (!Array.isArray(json?.layers) || !Array.isArray(json.tilesets)) {
        throw invalid(`the asset "${asset}" is not a map in JSON format (use the .json extension)`);
    }
    const mapUrl = new URL(PIXI.Assets.resolver.resolve(asset).src ?? asset, document.baseURI);
    const textures = new Map<TiledTileset, PixiTexture>();
    const tilesets = await Promise.all(
        json.tilesets.map(async (tileset) => {
            let url = mapUrl;
            let full = tileset;
            if (tileset.source) {
                url = new URL(tileset.source, mapUrl);
                const response = await fetch(url);
                if (!response.ok) {
                    throw invalid(`the tileset ${url} can't be loaded (${response.status})`);
                }
                full = { ...(await response.json()), firstgid: tileset.firstgid };
            }
            if (full.image) {
                textures.set(full, await Assets.load<PixiTexture>(new URL(full.image, url).href));
            }
            return full;
        }),
    );
    return { map: { ...json, tilesets }, textures };
}

/**
 * Load a Tiled map and read where the characters can walk (see {@link tiledToRoomMap}).
 * @param asset The alias or URL of the map, exported as `.json`.
 * @example
 * ```ts
 * rpgoria.maps.register("village", () => loadTiledMap("village-map"));
 * ```
 */
export async function loadTiledMap(asset: string): Promise<RoomMapData> {
    return tiledToRoomMap((await loadMap(asset)).map);
}

export interface TiledLayerMemory extends ContainerMemory {
    map?: string;
    tileLayer?: string;
}

/**
 * The image of a Tile Layer of a Tiled map. Only the names of the map and of the layer are saved.
 * @example
 * ```ts
 * const ground = rpgoria.layers.create("ground");
 * ground.addChild(await TiledTileLayer.from("village-map", "ground"));
 * ```
 */
@canvasComponentDecorator({ name: "RpgTiledTileLayer" })
export class TiledTileLayer extends Container<any, TiledLayerMemory> {
    private map = "";
    private tileLayer = "";

    /**
     * @param map The alias or URL of the map, exported as `.json`.
     * @param tileLayer The name of the Tile Layer.
     */
    static async from(map: string, tileLayer: string): Promise<TiledTileLayer> {
        const layer = new TiledTileLayer();
        await layer.draw(map, tileLayer);
        return layer;
    }

    private async draw(asset: string, tileLayer: string) {
        this.map = asset;
        this.tileLayer = tileLayer;
        const { map, textures } = await loadMap(asset);
        const layer = flatten(map.layers).find(
            ({ name, type }) => name === tileLayer && type === "tilelayer",
        );
        if (!layer) {
            throw invalid(`the map "${asset}" has no Tile Layer "${tileLayer}"`);
        }
        this.removeChildren();
        const tiles = new Map<number, PixiTexture>();
        gidsOf(layer).forEach((value, i) => {
            const gid = value & GID_MASK;
            if (gid === 0) {
                return;
            }
            const texture = tiles.get(gid) ?? cutTile(map, textures, gid);
            if (!texture) {
                return;
            }
            tiles.set(gid, texture);
            const sprite = new PIXI.Sprite({ texture, anchor: 0.5 });
            sprite.x = ((i % map.width) + 0.5) * map.tilewidth;
            sprite.y = (Math.floor(i / map.width) + 0.5) * map.tileheight;
            // Tiled flips the diagonal first, then the axes.
            const isDiagonal = (value & FLIP_DIAGONAL) !== 0;
            const flipX = (value & FLIP_HORIZONTAL) !== 0 ? -1 : 1;
            const flipY = (value & FLIP_VERTICAL) !== 0 ? -1 : 1;
            if (isDiagonal) {
                sprite.rotation = Math.PI / 2;
                sprite.scale.set(flipY, -flipX);
            } else {
                sprite.scale.set(flipX, flipY);
            }
            this.addChild(sprite);
        });
        this.alpha = layer.opacity ?? 1;
    }

    override get memory(): TiledLayerMemory {
        const { map, tileLayer } = this;
        return { ...super.memory, elements: [], map, tileLayer };
    }
    override async setMemory(memory: TiledLayerMemory): Promise<void> {
        if (memory.map && memory.tileLayer) {
            await this.draw(memory.map, memory.tileLayer);
        }
        await super.setMemory({ ...memory, elements: [] });
    }
}

function cutTile(map: TiledMap, textures: Map<TiledTileset, PixiTexture>, gid: number) {
    const tileset = tilesetOf(map, gid);
    const image = tileset && textures.get(tileset);
    if (!tileset || !image) {
        return undefined;
    }
    const { tilewidth = map.tilewidth, tileheight = map.tileheight } = tileset;
    const { margin = 0, spacing = 0, firstgid } = tileset;
    const columns =
        tileset.columns || Math.floor((image.width - 2 * margin + spacing) / (tilewidth + spacing));
    const id = gid - firstgid;
    return new Texture({
        source: image.source,
        frame: new Rectangle(
            margin + (id % columns) * (tilewidth + spacing),
            margin + Math.floor(id / columns) * (tileheight + spacing),
            tilewidth,
            tileheight,
        ),
    });
}
