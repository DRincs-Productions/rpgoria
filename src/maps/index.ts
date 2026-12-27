import { config } from "@/core/config";
import { reportError, warn } from "@/core/errors";
import type { Position, Rect, Vector } from "@/types";
import type { RoomIdType } from "@drincs/nqtr/registries";
import { navigator } from "@drincs/nqtr/handlers";

/** Where the characters can walk in a room. */
export interface RoomMapData {
    /** The number of columns. */
    columns: number;
    /** The number of rows. */
    rows: number;
    /** @default the `cellSize` of `rpgoria.init` */
    cellWidth?: number;
    /** @default the `cellSize` of `rpgoria.init` */
    cellHeight?: number;
    /**
     * The cells that can't be crossed: either the flat list of all the cells (row by row, a truthy
     * value is blocked), or one string per row where `#` is a blocked cell.
     */
    blocked?: ArrayLike<number | boolean> | string[];
    /** Obstacles that are not aligned to the cells, in pixels. */
    obstacles?: Rect[];
    /**
     * Where the player appears when it enters the room by changing `navigator.currentRoom`: by the
     * id of the previous room, or `default`.
     */
    entrances?: { default?: Position } & { [previousRoomId: string]: Position | undefined };
}

export type RoomMapSource = RoomMapData | (() => RoomMapData | Promise<RoomMapData>);

export class RoomMap {
    readonly columns: number;
    readonly rows: number;
    readonly cellWidth: number;
    readonly cellHeight: number;
    readonly entrances: NonNullable<RoomMapData["entrances"]>;
    private readonly blocked: Uint8Array;
    private readonly obstacles: Rect[];

    constructor(data: RoomMapData) {
        this.columns = data.columns;
        this.rows = data.rows;
        this.cellWidth = data.cellWidth ?? config.cellSize;
        this.cellHeight = data.cellHeight ?? config.cellSize;
        this.entrances = data.entrances ?? {};
        this.obstacles = data.obstacles ?? [];
        this.blocked = new Uint8Array(this.columns * this.rows);
        const { blocked = [] } = data;
        for (let row = 0; row < this.rows; row++) {
            for (let column = 0; column < this.columns; column++) {
                const line = blocked[row];
                const value =
                    typeof line === "string"
                        ? line[column] === "#"
                        : Boolean(blocked[row * this.columns + column]);
                this.blocked[row * this.columns + column] = value ? 1 : 0;
            }
        }
    }

    isCellFree(column: number, row: number): boolean {
        if (column < 0 || row < 0 || column >= this.columns || row >= this.rows) {
            return false;
        }
        if (this.blocked[row * this.columns + column]) {
            return false;
        }
        return (
            this.obstacles.length === 0 ||
            !this.hitsObstacle({
                x: column * this.cellWidth,
                y: row * this.cellHeight,
                width: this.cellWidth,
                height: this.cellHeight,
            })
        );
    }

    isAreaFree(area: Rect): boolean {
        const right = area.x + area.width;
        const bottom = area.y + area.height;
        if (
            area.x < 0 ||
            area.y < 0 ||
            right > this.columns * this.cellWidth ||
            bottom > this.rows * this.cellHeight
        ) {
            return false;
        }
        const lastColumn = Math.ceil(right / this.cellWidth) - 1;
        const lastRow = Math.ceil(bottom / this.cellHeight) - 1;
        for (let row = Math.floor(area.y / this.cellHeight); row <= lastRow; row++) {
            for (let column = Math.floor(area.x / this.cellWidth); column <= lastColumn; column++) {
                if (this.blocked[row * this.columns + column]) {
                    return false;
                }
            }
        }
        return !this.hitsObstacle(area);
    }

    private hitsObstacle(area: Rect) {
        return this.obstacles.some((obstacle) => overlaps(obstacle, area));
    }
}

export function overlaps(a: Rect, b: Rect): boolean {
    return (
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    );
}

interface MapEntry {
    source: RoomMapSource;
    map?: RoomMap;
    loading?: Promise<RoomMap | undefined>;
}

const entries = new Map<string, MapEntry>();

/** The map of a room, or `undefined` if it is not registered or not loaded yet. */
export function getRoomMap(roomId: string | undefined): RoomMap | undefined {
    return roomId === undefined ? undefined : entries.get(roomId)?.map;
}

/** `false` while the registered map of the room is not loaded. A room without a map is always ready. */
export function isRoomReady(roomId: string | undefined): boolean {
    const entry = roomId === undefined ? undefined : entries.get(roomId);
    return !entry || Boolean(entry.map);
}

function load(roomId: string): Promise<RoomMap | undefined> | undefined {
    const entry = entries.get(roomId);
    if (!entry || entry.map) {
        return undefined;
    }
    if (!entry.loading) {
        const loading = (async () => {
            try {
                const data =
                    typeof entry.source === "function" ? await entry.source() : entry.source;
                entry.map = new RoomMap(data);
                return entry.map;
            } finally {
                // A failed loading can be tried again.
                entry.loading = undefined;
            }
        })();
        entry.loading = loading;
    }
    return entry.loading;
}

let retryAt = 0;
/** Start loading the map in the background. Errors are reported and tried again after a while. */
export function loadInBackground(roomId: string) {
    if (Date.now() < retryAt) {
        return;
    }
    load(roomId)?.catch((error) => {
        retryAt = Date.now() + 1000;
        reportError(`Loading the map of the room "${roomId}"`, error);
    });
}

export const maps = {
    /**
     * Set where the characters can walk in a room. A room without a map has no walls.
     * @param roomId The id of the NQTR room.
     * @param source The map, or a function that loads it the first time it is needed.
     * @example
     * ```ts
     * rpgoria.maps.register("kitchen", {
     *     columns: 4,
     *     rows: 3,
     *     blocked: ["####", "#..#", "#..#"],
     *     entrances: { default: { x: 1, y: 2, unit: "cell" } },
     * });
     * rpgoria.maps.register("village", () => loadTiledMap("village"));
     * ```
     */
    register(roomId: RoomIdType, source: RoomMapSource): void {
        entries.set(roomId, {
            source,
            map: typeof source === "function" ? undefined : new RoomMap(source),
        });
    },
    /**
     * Load the map of a room in advance.
     * @throws If the loading fails. It can be tried again.
     */
    async prepare(roomId: RoomIdType): Promise<void> {
        await load(roomId);
    },
    has(roomId: RoomIdType): boolean {
        return entries.has(roomId);
    },
    /** Convert a position to pixels. */
    toPixels(position: Position, roomId: RoomIdType | undefined = navigator.currentRoomId): Vector {
        return toPixels(position, getRoomMap(roomId));
    },
    /** The cell that contains a position. */
    toCell(position: Position, roomId: RoomIdType | undefined = navigator.currentRoomId): Vector {
        const map = getRoomMap(roomId);
        return toCell(toPixels(position, map), map);
    },
};

export function cellSize(map: RoomMap | undefined) {
    return {
        width: map?.cellWidth ?? config.cellSize,
        height: map?.cellHeight ?? config.cellSize,
    };
}

export function toPixels(position: Position, map: RoomMap | undefined): Vector {
    const { x, y, unit = config.mode === "grid" ? "cell" : "pixel" } = position;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
        warn(`Invalid position (${x}, ${y})`);
        return { x: 0, y: 0 };
    }
    if (unit === "pixel") {
        return { x, y };
    }
    const size = cellSize(map);
    return { x: (x + 0.5) * size.width, y: (y + 0.5) * size.height };
}

export function toCell({ x, y }: Vector, map: RoomMap | undefined): Vector {
    const size = cellSize(map);
    return { x: Math.floor(x / size.width), y: Math.floor(y / size.height) };
}

export function cellCenter(cell: Vector, map: RoomMap | undefined): Vector {
    const size = cellSize(map);
    return { x: (cell.x + 0.5) * size.width, y: (cell.y + 0.5) * size.height };
}
