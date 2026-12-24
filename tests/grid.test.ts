import { beforeEach, describe, expect, test, vi } from "vitest";
import { addMovementHandler, movement, RegisteredCharacterMapElements, rpgoria } from "../src";
import { cell, cellOf, run, settle, start, state } from "./utils";

describe("grid", () => {
    beforeEach(() => start("grid"));

    test("a step is always completed, and the logical position changes at its end", () => {
        movement.setDirection("mc", "right");
        run(0.04);
        movement.setDirection("mc", "stop");
        expect(state("mc")).toMatchObject({ isMoving: true, facing: "right", movementId: "walk" });
        expect(cellOf("mc")).toEqual([0, 0]);
        run(0.2);
        expect(cellOf("mc")).toEqual([1, 0]);
        expect(state("mc")).toMatchObject({ isMoving: false, movementId: null, angle: 0 });
    });

    test("a held direction repeats the step", () => {
        movement.setDirection("mc", "right");
        run(0.55);
        movement.setDirection("mc", "stop");
        run(0.2);
        expect(cellOf("mc")).toEqual([6, 0]);
    });

    test("one long update is the same as many short ones", () => {
        movement.setDirection("mc", "right");
        movement.update(0.55);
        movement.setDirection("mc", "stop");
        movement.update(0.2);
        expect(cellOf("mc")).toEqual([6, 0]);
    });

    test("a direction tapped at the end of a step is remembered, an old one is not", () => {
        rpgoria.maps.register("village", { columns: 10, rows: 10 });
        const slow = { movement: { id: "slow", speed: 20 } };
        movement.setDirection("mc", "right", slow);
        run(0.1);
        movement.setDirection("mc", "down", slow);
        movement.setDirection("mc", "stop");
        run(1);
        expect(cellOf("mc")).toEqual([1, 0]);
        movement.setDirection("mc", "right", slow);
        run(0.4);
        movement.setDirection("mc", "down", slow);
        movement.setDirection("mc", "stop");
        run(1);
        expect(cellOf("mc")).toEqual([2, 1]);
    });

    test("the walls stop the character, which turns anyway", async () => {
        await start("grid", { rows: [".#.", "...", "..."] });
        const blocked = vi.fn();
        const off = addMovementHandler({ event: "movementBlocked", handler: blocked });
        movement.setDirection("mc", "right");
        run(0.5);
        expect(cellOf("mc")).toEqual([0, 0]);
        expect(state("mc")).toMatchObject({ facing: "right", isMoving: false });
        expect(blocked).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ by: "map", direction: "right" }),
        );
        off();
    });

    test("two characters never share a cell nor swap", async () => {
        await start("grid", { characters: { mc: { position: cell(2, 3) }, liam: {} } });
        expect(cellOf("liam")).toEqual([3, 3]);
        movement.setDirection("mc", "right");
        movement.setDirection("liam", "left");
        for (let i = 0; i < 50; i++) {
            run(0.02);
            expect(cellOf("mc")).not.toEqual(cellOf("liam"));
        }
        expect(cellOf("mc")).toEqual([2, 3]);
    });

    test("a character that leaves its cell keeps it until the end of the step", async () => {
        await start("grid", { characters: { mc: { position: cell(2, 3) }, liam: {} } });
        movement.setDirection("liam", "right");
        movement.setDirection("mc", "right");
        run(0.06);
        expect(state("mc").isMoving).toBe(false);
        run(0.1);
        expect(state("mc").isMoving).toBe(true);
    });

    test("a footprint of more cells", async () => {
        await start("grid", {
            rows: ["....", "...#", "...."],
            characters: { mc: { position: cell(0, 0), footprint: { width: 2, height: 2 } } },
        });
        movement.setDirection("mc", "right");
        run(1);
        expect(cellOf("mc")).toEqual([1, 0]);
    });

    test("moveTo goes around the walls", async () => {
        await start("grid", { rows: [".#...", ".#.#.", "...#."] });
        const result = settle(movement.moveTo("mc", cell(4, 2)));
        await expect(result).resolves.toEqual({ status: "reached" });
        expect(cellOf("mc")).toEqual([4, 2]);
    });

    test("moveTo a closed place stops at the nearest point", async () => {
        await start("grid", { rows: ["...#.", "...#.", "...#."] });
        await expect(settle(movement.moveTo("mc", cell(4, 0)))).resolves.toEqual({
            status: "reached_nearest",
        });
        expect(cellOf("mc")).toEqual([2, 0]);
        await expect(settle(movement.moveTo("mc", cell(4, 0)))).resolves.toEqual({
            status: "unreachable",
        });
    });

    test("moveTo waits for a character that blocks the only way", async () => {
        await start("grid", {
            rows: ["##########", "##########", "##########", "......####", "###.######"],
            characters: { mc: { position: cell(0, 3) }, liam: {} },
        });
        const moving = movement.moveTo("mc", cell(5, 3));
        run(1);
        expect(cellOf("mc")).toEqual([0, 3]);
        movement.setDirection("liam", "down");
        run(0.02);
        movement.setDirection("liam", "stop");
        await expect(settle(moving)).resolves.toEqual({ status: "reached" });
    });

    test("moveTo gives up after three seconds", async () => {
        await start("grid", {
            rows: ["##########", "##########", "##########", "......####"],
            characters: { mc: { position: cell(0, 3) }, liam: {} },
        });
        const moving = movement.moveTo("mc", cell(5, 3));
        run(2.8);
        expect(cellOf("mc")).toEqual([0, 3]);
        await expect(settle(moving)).resolves.toEqual({ status: "reached_nearest" });
        expect(cellOf("mc")).toEqual([2, 3]);
    });

    test("the reasons of a cancelled moveTo", async () => {
        const first = movement.moveTo("mc", cell(5, 0));
        const second = movement.moveTo("mc", cell(6, 0));
        await expect(first).resolves.toEqual({ status: "cancelled", reason: "replaced" });
        run(0.04);
        movement.setDirection("mc", "stop");
        expect(state("mc").isMoving).toBe(true);
        movement.setDirection("mc", "down");
        await expect(second).resolves.toEqual({ status: "cancelled", reason: "manual_input" });
        movement.setDirection("mc", "stop");

        const third = movement.moveTo("mc", cell(8, 8));
        const stopped = movement.cancelMoveTo("mc");
        await expect(third).resolves.toEqual({ status: "cancelled", reason: "explicit" });
        await settle(stopped);
        expect(state("mc").isMoving).toBe(false);
        await movement.cancelMoveTo("mc");

        const fourth = movement.moveTo("mc", cell(8, 8));
        run(0.04);
        RegisteredCharacterMapElements.remove("mc");
        await expect(fourth).resolves.toEqual({ status: "cancelled", reason: "unregistered" });
    });

    test("lock pauses moveTo and ignores the directions", async () => {
        const moving = movement.moveTo("mc", cell(5, 0));
        run(0.04);
        movement.lock();
        run(1);
        expect(cellOf("mc")).toEqual([1, 0]);
        movement.setDirection("mc", "down");
        run(0.5);
        expect(cellOf("mc")).toEqual([1, 0]);
        movement.unlock();
        await expect(settle(moving)).resolves.toEqual({ status: "reached" });
    });
});
