import {
    navigator,
    RegisteredActivities,
    RegisteredCommitments,
    RegisteredLocations,
    RegisteredRooms,
    RoomBaseModel,
    timeTracker,
} from "@drincs/nqtr";
import { canvas, Container, Game } from "@drincs/pixi-vn";
import { CanvasManagerStatic } from "@drincs/pixi-vn/canvas";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
    addMovementHandler,
    camera,
    movement,
    removeCharacterView,
    RpgActivity,
    RpgCommitment,
    rpgoria,
} from "../src";
import { cell, cellOf, fakeCanvas, pixel, run, settle, start, state } from "./utils";

const signRun = vi.fn();
const door = new RpgActivity("yard_door", () => {}, { rpg: { ...cell(5, 0) } });
const sign = new RpgActivity("yard_sign", signRun, {
    timeSlot: { from: 8, to: 12 },
    rpg: { ...cell(0, 1), trigger: "interact" },
});
const noraWander = new RpgCommitment("ghost_wander", "ghost", {
    priority: 1,
    timeSlot: { from: 8, to: 12 },
    rpg: { position: cell(7, 7), wander: { radius: 2, pause: [0, 0.2] } },
});
RegisteredActivities.add(door, sign);
RegisteredCommitments.add(noraWander);
const town = RegisteredLocations.get("town");
if (!town) throw new Error("no town");
RegisteredRooms.add(
    new RoomBaseModel("yard", town, {
        name: "yard",
        activities: [door, sign],
        routine: [noraWander],
    }),
);

const cleanups: (() => void)[] = [];
afterEach(() => {
    for (const clean of cleanups.splice(0)) clean();
    vi.restoreAllMocks();
});
const on: typeof addMovementHandler = (options) => {
    const remove = addMovementHandler(options);
    cleanups.push(remove);
    return remove;
};
/** The space between two characters, in cells. */
const distance = (a: string, b: string) => {
    const [first, second] = [cellOf(a), cellOf(b)];
    if (!first || !second) throw new Error("absent");
    return Math.abs(first[0] - second[0]) + Math.abs(first[1] - second[1]);
};
const reload = async () => Game.jsonToGameState(JSON.stringify(await Game.exportGameState()));

function screen(width: number, height: number) {
    fakeCanvas();
    CanvasManagerStatic.canvasWidth = width;
    CanvasManagerStatic.canvasHeight = height;
}

describe("camera", () => {
    beforeEach(async () => {
        screen(40, 60);
        await start("grid", { characters: { mc: { position: cell(0, 0) }, liam: {} } });
    });

    test("it follows the player in both directions, inside the map", async () => {
        const ground = rpgoria.layers.create("ground");
        const sky = rpgoria.layers.create("sky", { parallax: 0.5 });
        run(0.02);
        expect([camera.x, camera.y]).toEqual([0, 0]);
        await movement.teleport("mc", cell(5, 5));
        expect([camera.x, camera.y]).toEqual([35, 25]);
        expect([ground.x, ground.y, sky.x, sky.y]).toEqual([-35, -25, -18, -13]);
        await movement.teleport("mc", cell(9, 9));
        expect([camera.x, camera.y]).toEqual([60, 40]);
        camera.follow("liam");
        expect([camera.x, camera.y]).toEqual([15, 5]);
        camera.y = 12;
        expect(camera.target).toBeUndefined();
        run(0.1);
        expect([camera.x, camera.y]).toEqual([15, 12]);
    });

    test("it follows the position on the screen, not the jumps from cell to cell", async () => {
        await movement.teleport("mc", cell(4, 4));
        movement.setDirection("mc", "right");
        run(0.06);
        expect(cellOf("mc")).toEqual([4, 4]);
        expect(camera.x).toBeCloseTo(31);
    });

    test("a map smaller than the screen is centered", () => {
        screen(140, 100);
        run(0.02);
        expect([camera.x, camera.y]).toEqual([-20, 0]);
    });

    test("the zoom and the conversion of the points", async () => {
        const ground = rpgoria.layers.create("ground");
        await movement.teleport("mc", cell(5, 5));
        camera.zoom = 2;
        expect([camera.x, camera.y]).toEqual([45, 40]);
        expect([ground.x, ground.y, ground.scale.x]).toEqual([-90, -80, 2]);
        expect(camera.toMap({ x: 20, y: 30 })).toEqual({ x: 55, y: 55 });
        expect(camera.toScreen({ x: 55, y: 55 })).toEqual({ x: 20, y: 30 });
    });

    test("the smooth zoom reaches its value, and close calls add up", async () => {
        await movement.teleport("mc", cell(5, 5));
        camera.zoomBy(2);
        expect(camera.zoom).toBe(1);
        run(0.04);
        expect(camera.zoom).toBeGreaterThan(1);
        expect(camera.zoom).toBeLessThan(2);
        camera.zoomBy(2);
        run(1);
        expect(camera.zoom).toBe(4);
        camera.zoomTo(3);
        camera.zoom = 1;
        run(1);
        expect(camera.zoom).toBe(1);
        camera.zoomBy(Number.NaN);
        camera.zoomBy(0);
        run(1);
        expect(camera.zoom).toBe(1);
    });

    test("the zoom keeps the center of the screen, for the background too", () => {
        const sky = rpgoria.layers.create("sky", { parallax: 0 });
        camera.x = 30;
        camera.y = 20;
        const center = camera.toMap({ x: 20, y: 30 });
        camera.zoom = 2;
        expect(camera.toMap({ x: 20, y: 30 })).toEqual(center);
        expect([sky.x, sky.y]).toEqual([-20, -30]);
        camera.zoom = 1;
        expect([camera.x, camera.y, sky.x, sky.y]).toEqual([30, 20, 0, 0]);
    });

    test("it is saved with the parallax", async () => {
        rpgoria.layers.create("sky", { parallax: 0.5 });
        await movement.teleport("mc", cell(5, 5));
        camera.x = 20;
        const save = await reload();
        canvas.layers.remove("sky");
        camera.follow("mc");
        await Game.restoreGameState(save);
        expect(camera.x).toBe(20);
        expect(camera.target).toBeUndefined();
        expect(canvas.layers.get("sky")?.x).toBe(-10);
    });
});

describe("destination marker", () => {
    test("it shows the point that will be reached, until the end", async () => {
        await start("grid", { rows: ["...#.", "...#.", "...#."] });
        const marker = { x: 0, y: 0, visible: false };
        const walk = movement.moveTo("mc", cell(4, 0), { marker });
        expect(marker).toEqual({ x: 25, y: 5, visible: true });
        // The same marker is used again by the command that replaces the first one.
        const second = movement.moveTo("mc", cell(1, 2), { marker });
        expect(marker).toEqual({ x: 15, y: 25, visible: true });
        await expect(walk).resolves.toMatchObject({ status: "cancelled" });
        await settle(second);
        expect(marker.visible).toBe(false);
    });

    test("a layer with saved: false is not touched by a load", async () => {
        screen(100, 100);
        await start("grid");
        const layer = rpgoria.layers.create("marker", { saved: false });
        const marker = new Container();
        layer.addChild(marker);
        void movement.moveTo("mc", cell(4, 0), { marker });
        const save = await reload();
        expect(save.rpgoria?.layers).toEqual([]);
        await Game.restoreGameState(save);
        expect(canvas.layers.get("marker")).toBe(layer);
        expect(layer.children).toEqual([marker]);
        expect(marker.visible).toBe(false);
    });
});

describe("interaction", () => {
    test("the NPC completes its step, turns, waits, and then continues its route", async () => {
        await start("grid", { characters: { mc: {}, emma: {} }, time: 12 });
        // Emma walks on the row 5, the player is under her.
        await movement.teleport("mc", { ...cell(3, 6), facing: "up" });
        for (let i = 0; i < 200 && !(cellOf("emma")?.[0] === 2 && state("emma").isMoving); i++) {
            run(0.02);
        }
        run(0.04);
        const target = rpgoria.interaction.start();
        expect(target).toMatchObject({ kind: "character", characterId: "emma" });
        expect(target?.kind === "character" && target.commitment?.id).toBe("emma_walk");
        run(1);
        expect(cellOf("emma")).toEqual([3, 5]);
        expect(state("emma")).toMatchObject({ facing: "down", isMoving: false });
        expect(state("emma").isInteracting).toBe(true);
        // Still talking after a load.
        await Game.restoreGameState(await reload());
        run(1);
        expect(cellOf("emma")).toEqual([3, 5]);
        rpgoria.interaction.end("emma");
        run(0.3);
        expect(cellOf("emma")).not.toEqual([3, 5]);
    });

    test("nothing in front, or behind", async () => {
        await start("grid", { characters: { mc: { position: cell(3, 4) }, liam: {} } });
        expect(rpgoria.interaction.start()).toBeUndefined();
        movement.face("mc", "up");
        expect(rpgoria.interaction.find()).toMatchObject({ characterId: "liam" });
        expect(state("liam").isInteracting).toBe(false);
    });

    test("in free mode it reaches half a cell", async () => {
        await start("free", {
            characters: { mc: { position: pixel(45, 35), facing: "left" }, liam: {} },
        });
        expect(rpgoria.interaction.find()).toMatchObject({ characterId: "liam" });
        await movement.teleport("mc", pixel(48, 35));
        expect(rpgoria.interaction.find()).toBeUndefined();
        expect(rpgoria.interaction.find("mc", { reach: 10 })).toBeDefined();
        expect(rpgoria.characters.getAt(pixel(36, 35))).toEqual(["liam"]);
        expect(rpgoria.characters.getAt(pixel(60, 60))).toEqual([]);
    });
});

describe("activities in the map", () => {
    beforeEach(async () => {
        await start("grid", { characters: { mc: { position: cell(0, 0) } } });
        rpgoria.maps.register("yard", {
            columns: 10,
            rows: 10,
            entrances: { default: cell(5, 0) },
        });
        await movement.teleport("mc", { ...cell(3, 0), roomId: "yard" });
    });

    test("entering an area is notified once, and not when appearing in it", async () => {
        const entered = vi.fn();
        on({ event: "activityEntered", handler: ({ activity }) => entered(activity.id) });
        await settle(movement.moveTo("mc", cell(6, 0)));
        expect(entered).toHaveBeenCalledExactlyOnceWith("yard_door");
        await settle(movement.moveTo("mc", cell(5, 0)));
        expect(entered).toHaveBeenCalledTimes(2);
        await movement.teleport("mc", cell(6, 0));
        await movement.teleport("mc", cell(5, 0));
        run(0.1);
        expect(entered).toHaveBeenCalledTimes(2);
        door.disabled = true;
        await settle(movement.moveTo("mc", cell(4, 0)));
        await settle(movement.moveTo("mc", cell(5, 0)));
        expect(entered).toHaveBeenCalledTimes(2);
        door.disabled = false;
    });

    test("an object is found only when NQTR says that it is available", async () => {
        await movement.teleport("mc", { ...cell(0, 2), facing: "up" });
        const target = rpgoria.interaction.start();
        expect(target).toMatchObject({ kind: "activity", activity: sign });
        timeTracker.currentTime = 13;
        run(0.02);
        expect(rpgoria.interaction.start()).toBeUndefined();
    });
});

describe("approach", () => {
    test.each(["grid", "free"] as const)("it reaches a character that walks (%s)", async (mode) => {
        await start(mode, {
            characters: {
                mc: { position: cell(0, 0) },
                emma: { movement: { id: "slow", speed: 40 } },
            },
            time: 12,
        });
        await expect(settle(movement.approach("mc", "emma"))).resolves.toEqual({
            status: "reached",
        });
        expect(rpgoria.interaction.find()).toMatchObject({ characterId: "emma" });
    });

    test("the other results", async () => {
        await start("grid", {
            rows: ["..#.......", "..#.......", "..#.......", "..#......."],
            characters: { mc: { position: cell(0, 0) }, liam: {} },
        });
        await expect(settle(movement.approach("mc", "liam"))).resolves.toEqual({
            status: "reached_nearest",
        });
        const pending = movement.approach("mc", "liam");
        movement.setDirection("mc", "down");
        await expect(pending).resolves.toEqual({ status: "cancelled", reason: "manual_input" });
        await expect(settle(movement.approach("mc", "nobody"))).resolves.toEqual({
            status: "unreachable",
        });
    });
});

describe("behaviors", () => {
    test.each(["grid", "free"] as const)("follow (%s)", async (mode) => {
        await start(mode, { characters: { mc: { position: cell(0, 0) }, liam: {} } });
        const reached = vi.fn();
        on({ event: "targetReached", handler: ({ targetId }) => reached(targetId) });
        rpgoria.behavior.follow("liam", "mc");
        run(2);
        expect(distance("liam", "mc")).toBeLessThanOrEqual(mode === "grid" ? 1 : 2);
        expect(reached).toHaveBeenCalledExactlyOnceWith("mc");
        const walk = movement.moveTo("mc", cell(9, 9));
        await settle(walk);
        run(1);
        expect(distance("liam", "mc")).toBeLessThanOrEqual(mode === "grid" ? 1 : 2);
        expect(rpgoria.behavior.get("liam")).toBe("follow");
        // The follower never closes the way, and it moves if the player stops on it.
        const [x, y] = cellOf("liam") ?? [0, 0];
        await expect(settle(movement.moveTo("mc", cell(x, y)))).resolves.toEqual({
            status: "reached",
        });
        run(1);
        expect(cellOf("mc")).toEqual([x, y]);
        expect(cellOf("liam")).not.toEqual([x, y]);
        rpgoria.behavior.stop("liam");
        await settle(movement.moveTo("mc", cell(0, 0)));
        expect(distance("liam", "mc")).toBeGreaterThan(5);
    });

    test("a chase goes around the walls and catches the player", async () => {
        await start("grid", {
            rows: ["......", "......", "#####.", "......", "......", "......"],
            characters: { mc: { position: cell(0, 0) }, liam: { movement: "run" } },
        });
        const caught = vi.fn(() => rpgoria.behavior.stop("liam"));
        on({ event: "targetReached", characterId: "liam", handler: caught });
        rpgoria.behavior.follow("liam", "mc");
        run(3);
        expect(caught).toHaveBeenCalledOnce();
        expect(rpgoria.behavior.get("liam")).toBeUndefined();
    });

    test("a companion comes to the other room, also after a load, then goes home", async () => {
        await start("grid", { characters: { mc: { position: cell(4, 2) }, emma: {} } });
        rpgoria.behavior.follow("emma", "mc", { betweenRooms: true });
        run(1);
        navigator.currentRoom = "house";
        run(0.02);
        expect(state("emma")).toMatchObject({ roomId: "house", isPresent: true });
        expect(distance("emma", "mc")).toBe(1);
        await Game.restoreGameState(await reload());
        await settle(movement.moveTo("mc", cell(0, 0)));
        run(1);
        expect(distance("emma", "mc")).toBe(1);
        rpgoria.behavior.stop("emma");
        run(0.02);
        expect(state("emma")).toMatchObject({ roomId: "village", isPresent: false });
    });

    test("a companion doesn't stop on a door", async () => {
        await start("grid", { characters: { mc: { position: cell(4, 2) }, liam: {} } });
        rpgoria.maps.register("yard", { columns: 10, rows: 10 });
        rpgoria.behavior.follow("liam", "mc", { betweenRooms: true });
        // The door is above the player, the first place that is looked at.
        await movement.teleport("mc", { ...cell(5, 1), roomId: "yard" });
        run(0.02);
        expect(distance("liam", "mc")).toBe(1);
        expect(cellOf("liam")).not.toEqual([5, 0]);
    });

    test("a command has the precedence, a new activity ends the behavior", async () => {
        await start("grid", { characters: { mc: { position: cell(0, 0) }, emma: {} } });
        rpgoria.behavior.follow("emma", "mc");
        await expect(settle(movement.moveTo("emma", cell(9, 0)))).resolves.toEqual({
            status: "reached",
        });
        run(2);
        expect(distance("emma", "mc")).toBe(1);
        timeTracker.currentTime = 12;
        run(2);
        expect(rpgoria.behavior.get("emma")).toBeUndefined();
        expect(cellOf("emma")?.[1]).toBe(5);
    });

    test.each(["grid", "free"] as const)("wander stays in its area (%s)", async (mode) => {
        await start(mode, { characters: { liam: {} } });
        rpgoria.behavior.wander("liam", { radius: 2, pause: [0, 0.1] });
        const visited = new Set<string>();
        for (let i = 0; i < 1000; i++) {
            run(0.02);
            const [x, y] = cellOf("liam") ?? [99, 99];
            visited.add(`${x},${y}`);
            expect(Math.abs(x - 3)).toBeLessThanOrEqual(2);
            expect(Math.abs(y - 3)).toBeLessThanOrEqual(2);
        }
        expect(visited.size).toBeGreaterThan(4);
        // The center of the area does not change after a load.
        await Game.restoreGameState(await reload());
        run(5);
        const [x, y] = cellOf("liam") ?? [99, 99];
        expect(Math.max(Math.abs(x - 3), Math.abs(y - 3))).toBeLessThanOrEqual(2);
    });

    test("an activity can include a free walk", async () => {
        await start("grid", { characters: { mc: { position: cell(0, 0) }, ghost: {} } });
        rpgoria.maps.register("yard", { columns: 10, rows: 10, entrances: { default: cell(0, 5) } });
        navigator.currentRoom = "yard";
        const visited = new Set<string>();
        for (let i = 0; i < 500; i++) {
            run(0.02);
            visited.add(String(cellOf("ghost")));
        }
        expect(visited.size).toBeGreaterThan(3);
        // It is a conversation like any other.
        await settle(movement.approach("mc", "ghost"));
        expect(rpgoria.interaction.start()).toMatchObject({ characterId: "ghost" });
        run(0.2);
        const before = cellOf("ghost");
        run(3);
        expect(cellOf("ghost")).toEqual(before);
    });
});

describe("changeRoom", () => {
    beforeEach(() => start("grid"));

    test("the effects surround the change, and the player can't move", async () => {
        const steps: unknown[] = [];
        const controls = movement.createControls("mc");
        cleanups.push(controls.dispose);
        const change = rpgoria.changeRoom("house", {
            onLeave: async () => {
                await Promise.resolve();
                controls.press("up");
                run(0.5);
                steps.push([navigator.currentRoomId, cellOf("mc"), state("mc").isLocked]);
            },
            onEnter: () => void steps.push([navigator.currentRoomId, cellOf("mc")]),
        });
        await expect(rpgoria.changeRoom("house")).resolves.toBe(false);
        await expect(change).resolves.toBe(true);
        expect(steps).toEqual([
            ["village", [0, 0], true],
            ["house", [2, 4]],
        ]);
        // The direction is still held.
        run(0.15);
        expect(cellOf("mc")).toEqual([2, 3]);
    });

    test("a point, an unknown room, a failed effect", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const onEnter = vi.fn();
        await expect(rpgoria.changeRoom("nowhere", { onEnter })).resolves.toBe(false);
        expect(onEnter).not.toHaveBeenCalled();
        await expect(
            rpgoria.changeRoom("house", {
                position: cell(1, 1),
                facing: "left",
                onLeave: () => Promise.reject(new Error("effect")),
                onEnter,
            }),
        ).resolves.toBe(true);
        expect(cellOf("mc")).toEqual([1, 1]);
        expect(state("mc")).toMatchObject({ facing: "left", isLocked: false });
        expect(onEnter).toHaveBeenCalledOnce();
    });

    test("a game loaded during the effect wins, but the screen is shown again", async () => {
        const save = await reload();
        const onEnter = vi.fn();
        await expect(
            rpgoria.changeRoom("house", { onLeave: () => Game.restoreGameState(save), onEnter }),
        ).resolves.toBe(false);
        expect(navigator.currentRoomId).toBe("village");
        expect(onEnter).toHaveBeenCalledOnce();
        expect(state("mc").isLocked).toBe(false);
    });
});
