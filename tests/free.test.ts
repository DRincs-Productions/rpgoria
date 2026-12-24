import { beforeEach, describe, expect, test, vi } from "vitest";
import {
    addMovementHandler,
    CharacterMapStoredClass,
    type VisualChanges,
    type VisualState,
    movement,
    RegisteredCharacterMapElements,
} from "../src";
import { cell, cellOf, pixel, run, settle, start, state } from "./utils";

const mc = (x: number, y: number) => ({
    mc: { position: pixel(x, y), footprint: { width: 4, height: 4 } },
});

describe("free", () => {
    beforeEach(() => start("free", { characters: mc(50, 50) }));

    test("moves at the speed of the model, also diagonally", () => {
        movement.setDirection("mc", "left");
        run(0.2);
        expect(state("mc").position?.x).toBeCloseTo(30);
        movement.setDirection("mc", { x: 1, y: 1 });
        run(0.2);
        expect(state("mc").position?.x).toBeCloseTo(30 + 20 * Math.SQRT1_2);
        expect(state("mc").angle).toBeCloseTo(45);
    });

    test("stops at the next update", () => {
        movement.setDirection("mc", "right");
        run(0.1);
        movement.setDirection("mc", "stop");
        run(0.02);
        expect(state("mc")).toMatchObject({ isMoving: false, facing: "right" });
        expect(state("mc").position?.x).toBeCloseTo(60);
    });

    test("accelerates", () => {
        movement.setDirection("mc", "right", {
            movement: { id: "slide", speed: 100, acceleration: 100 },
        });
        run(0.2);
        expect(state("mc").position?.x).toBeLessThan(53);
    });

    test("slides along the walls without entering them", async () => {
        await start("free", { rows: ["....", "..#.", "....", "...."], characters: mc(15, 15) });
        movement.setDirection("mc", { x: 1, y: 1 });
        run(0.1);
        expect(state("mc").position?.x).toBeCloseTo(18, 0);
        expect(state("mc").position?.x).toBeLessThanOrEqual(18);
        expect(state("mc").position?.y).toBeCloseTo(15 + 10 * Math.SQRT1_2);
        run(5);
        const { x = 0, y = 0 } = state("mc").position ?? {};
        expect(x).toBeLessThanOrEqual(38);
        expect(y).toBeLessThanOrEqual(38);
    });

    test("a very long update does not cross a wall", async () => {
        await start("free", { rows: ["..#.."], characters: mc(5, 5) });
        movement.setDirection("mc", "right");
        movement.update(1);
        expect(state("mc").position?.x).toBeCloseTo(18, 0);
    });

    test("moveTo reaches the exact point around the walls", async () => {
        await start("free", {
            rows: ["..#..", "..#..", ".....", "..#.."],
            characters: mc(5, 5),
        });
        await expect(settle(movement.moveTo("mc", pixel(43, 6)))).resolves.toEqual({
            status: "reached",
        });
        expect(state("mc").position).toEqual({ x: 43, y: 6 });
    });

    test("moveTo inside a wall goes near it", async () => {
        await start("free", { rows: [".....", "..#..", "....."], characters: mc(5, 5) });
        await expect(settle(movement.moveTo("mc", pixel(25, 15)))).resolves.toEqual({
            status: "reached_nearest",
        });
    });

    test("moveTo avoids a character", async () => {
        await start("free", { characters: { ...mc(5, 35), liam: {} } });
        await expect(settle(movement.moveTo("mc", pixel(75, 35)))).resolves.toEqual({
            status: "reached",
        });
    });

    test("without a map there are no walls", async () => {
        await start("free", { characters: mc(5, 5) });
        const { navigator } = await import("@drincs/nqtr");
        const { RoomBaseModel, RegisteredRooms, RegisteredLocations } = await import(
            "@drincs/nqtr"
        );
        const town = RegisteredLocations.get("town");
        if (!town) throw new Error();
        RegisteredRooms.add(new RoomBaseModel("open", town, { name: "open" }));
        navigator.currentRoom = "open";
        await expect(settle(movement.moveTo("mc", pixel(-80, -30)))).resolves.toEqual({
            status: "reached",
        });
    });

    test("a handler decides whether an encounter blocks", async () => {
        await start("free", { characters: { ...mc(5, 35), liam: {} } });
        const encounter = vi.fn();
        const off = addMovementHandler({ event: "characterEncounter", handler: encounter });
        movement.setDirection("mc", "right");
        run(1);
        expect(encounter).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ otherId: "liam", willBlock: true }),
        );
        expect(state("mc").position?.x).toBeLessThan(35);
        off();
        movement.setDirection("mc", "left");
        run(0.1);
        const pass = addMovementHandler({
            event: "characterEncounter",
            characterId: "mc",
            handler: () => ({ block: false }),
        });
        movement.setDirection("mc", "right");
        run(0.6);
        expect(state("mc").position?.x).toBeGreaterThan(45);
        pass();
    });

    test("the views receive only what changed, and their errors are isolated", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const calls: [VisualState, VisualChanges][] = [];
        class Model extends CharacterMapStoredClass {
            onVisualUpdate(state: VisualState, changes: VisualChanges) {
                calls.push([state, changes]);
                throw new Error("broken view");
            }
        }
        RegisteredCharacterMapElements.remove("mc");
        RegisteredCharacterMapElements.add(new Model("mc"));
        expect(calls).toHaveLength(1);
        expect(calls[0][0]).toMatchObject({ x: 50, y: 50, isPresent: true, speed: 0 });
        expect(calls[0][1]).not.toHaveProperty("deltaTime");
        run(0.1);
        expect(calls).toHaveLength(1);
        movement.setDirection("mc", "right");
        movement.update(0.02);
        const last = calls[calls.length - 1];
        expect(last[0].speed).toBeCloseTo(100);
        expect(last[1]).not.toHaveProperty("y");
        movement.setDirection("mc", "stop");
        run(0.1);
        expect(calls[calls.length - 1][0]).toMatchObject({
            speed: 0,
            isMoving: false,
            movementId: null,
            facing: "right",
        });
        vi.restoreAllMocks();
    });

    test("the keyboard moves, runs and stops on blur", () => {
        const release = movement.bindKeyboard("mc");
        const key = (type: string, code: string) =>
            window.dispatchEvent(new KeyboardEvent(type, { code }));
        key("keydown", "ArrowLeft");
        run(0.1);
        expect(state("mc").position?.x).toBeCloseTo(40);
        key("keydown", "ShiftLeft");
        run(0.1);
        expect(state("mc").position?.x).toBeCloseTo(20);
        expect(state("mc").movementId).toBe("run");
        window.dispatchEvent(new Event("blur"));
        run(0.02);
        expect(state("mc").isMoving).toBe(false);
        // The keys held during a lock work again after it.
        movement.lock("mc");
        key("keydown", "KeyD");
        run(0.1);
        expect(state("mc").position?.x).toBeCloseTo(20);
        movement.unlock("mc");
        run(0.1);
        expect(state("mc").position?.x).toBeCloseTo(30);
        release();
        run(0.1);
        expect(state("mc").position?.x).toBeCloseTo(30);
    });

    test("cells can be used in free mode too", () => {
        expect(cellOf("mc")).toEqual([5, 5]);
        expect(cell(1, 2).unit).toBe("cell");
    });
});

test("a long moveTo ends whatever the rounding errors", async () => {
    await start("free", { rows: [".".repeat(100)], characters: { mc: { position: pixel(8, 5) } } });
    for (const x of [412.5, 77.7, 800, 333.3, 991.1]) {
        await expect(settle(movement.moveTo("mc", pixel(x, 5)))).resolves.toEqual({
            status: "reached",
        });
        expect(state("mc").position?.x).toBe(x);
    }
});
