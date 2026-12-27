import { expect, test } from "vitest";
import { tiledToRoomMap, type TiledMap } from "../src/tiled";
import { applyEase } from "../src/movement/ease";
import { facingOf } from "../src/movement/actor";

const map: TiledMap = {
    width: 3,
    height: 2,
    tilewidth: 16,
    tileheight: 16,
    tilesets: [
        { firstgid: 1, tiles: [{ id: 1, properties: [{ name: "collides", value: true }] }] },
    ],
    layers: [
        // The second tile is solid, also when it is flipped.
        { name: "ground", type: "tilelayer", data: [1, 2, 1, 0x80000002, 1, 1] },
        {
            name: "group",
            type: "group",
            layers: [
                {
                    name: "walls",
                    type: "tilelayer",
                    encoding: "base64",
                    data: btoa(
                        String.fromCharCode(
                            ...new Uint8Array(new Uint32Array([0, 0, 1, 0, 0, 0]).buffer),
                        ),
                    ),
                    properties: [{ name: "collides", value: true }],
                },
            ],
        },
        {
            name: "things",
            type: "objectgroup",
            objects: [
                {
                    name: "table",
                    x: 20,
                    y: 30,
                    width: 5,
                    height: 4,
                    properties: [{ name: "collides", value: true }],
                },
                { name: "note", x: 0, y: 0, width: 5, height: 4 },
            ],
        },
        {
            name: "entrances",
            type: "objectgroup",
            objects: [{ name: "house", x: 32, y: 16, width: 16, height: 16 }],
        },
    ],
};

test("a Tiled map becomes a room map", () => {
    const { blocked, obstacles, entrances, columns, cellWidth } = tiledToRoomMap(map);
    expect(Array.from(blocked as Uint8Array)).toEqual([0, 1, 1, 1, 0, 0]);
    expect(obstacles).toEqual([{ x: 20, y: 30, width: 5, height: 4 }]);
    expect(entrances).toEqual({ house: { x: 40, y: 24, unit: "pixel" } });
    expect([columns, cellWidth]).toEqual([3, 16]);
});

test("the unsupported maps are refused", () => {
    expect(() => tiledToRoomMap({ ...map, orientation: "isometric" })).toThrow("orthogonal");
    expect(() =>
        tiledToRoomMap({
            ...map,
            layers: [{ name: "a", type: "tilelayer", data: "", compression: "zlib" }],
        }),
    ).toThrow();
});

test("an ease never goes beyond the cell", () => {
    expect(applyEase([0.5, 1.8, 0.5, 1.8], 0.7)).toBe(1);
    expect(applyEase([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3);
    expect(applyEase((t) => t * 2, 0.75)).toBe(1);
});

test("the facing of a perfect diagonal is stable", () => {
    expect(facingOf({ x: 1, y: 1 }, "down")).toBe("down");
    expect(facingOf({ x: 1, y: 1 }, "right")).toBe("right");
    expect(facingOf({ x: 1, y: 1 }, "up")).toBe("right");
});
