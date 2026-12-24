import { navigator, routine as nqtrRoutine, timeTracker } from "@drincs/nqtr";
import { afterEach, describe, expect, test, vi } from "vitest";
import { addMovementHandler, movement, RegisteredCharacterMapElements, rpgoria } from "../src";
import { cell, cellOf, run, settle, start, state } from "./utils";

const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
afterEach(() => warnings.mockClear());

const everyone = { mc: { position: cell(0, 0) }, emma: {}, liam: {} };

describe("routine", () => {
    test("getByRoom and current follow NQTR immediately", async () => {
        await start("grid", { characters: everyone });
        const ids = (list: readonly { characterId: string }[]) => list.map((c) => c.characterId);
        expect(ids(rpgoria.characters.current)).toEqual(["mc", "emma", "liam"]);
        timeTracker.currentTime = 17;
        expect(ids(rpgoria.characters.current)).toEqual(["mc", "liam"]);
        expect(ids(rpgoria.characters.getByRoom("house"))).toEqual(["emma"]);
        navigator.currentRoom = "house";
        expect(ids(rpgoria.characters.current)).toEqual(["mc", "emma"]);
        RegisteredCharacterMapElements.remove("emma");
        expect(ids(rpgoria.characters.current)).toEqual(["mc"]);
    });

    test("the first activity is placed directly, the next one is reached by walking", async () => {
        await start("grid", { characters: everyone });
        expect(cellOf("emma")).toEqual([5, 1]);
        timeTracker.currentTime = 12;
        run(0.1);
        expect(state("emma").isMoving).toBe(true);
        run(0.72);
        expect(cellOf("emma")).toEqual([1, 5]);
        run(1);
        expect(cellOf("emma")?.[0]).toBeGreaterThan(1);
        run(20);
        expect(state("emma").isMoving).toBe(true);
    });

    test("an activity in another room: the character disappears, and is found there", async () => {
        await start("grid", { characters: everyone });
        timeTracker.currentTime = 16;
        run(0.02);
        expect(state("emma")).toMatchObject({ isPresent: false, position: undefined });
        // From cell 0 to 4 are 0.4 seconds, and one unit of time is one second.
        timeTracker.currentTime = 16.2;
        navigator.currentRoom = "house";
        run(0.02);
        expect(state("emma").isPresent).toBe(true);
        expect(cellOf("emma")).toEqual([2, 0]);
        run(1);
        expect(cellOf("emma")).toEqual([4, 0]);
    });

    test("a jump in time counts from the beginning of the activity", async () => {
        await start("grid", { characters: everyone });
        timeTracker.currentTime = 18;
        navigator.currentRoom = "house";
        run(0.02);
        expect(cellOf("emma")).toEqual([4, 0]);
    });

    test("leaving a room and coming back without spending time changes nothing", async () => {
        await start("grid", { characters: everyone, time: 12 });
        run(0.35);
        const before = cellOf("emma");
        navigator.currentRoom = "house";
        run(1);
        navigator.currentRoom = "village";
        run(0.02);
        expect(cellOf("emma")).toEqual(before);
        run(0.2);
        expect(cellOf("emma")).not.toEqual(before);
    });

    test("if the time goes back, the routine waits", async () => {
        await start("grid", { characters: everyone, time: 13 });
        run(0.02);
        timeTracker.currentTime = 9;
        run(3);
        expect(state("emma").isMoving).toBe(true);
        rpgoria.routine.refresh();
        run(2);
        expect(cellOf("emma")).toEqual([5, 1]);
        expect(state("emma").facing).toBe("left");
    });

    test("without an activity, or without a position, the character is absent", async () => {
        await start("grid", { characters: { ...everyone, ghost: {} } });
        expect(state("ghost")).toMatchObject({ roomId: "village", isPresent: false });
        expect(warnings).toHaveBeenCalledWith(expect.stringContaining("ghost_nowhere"));
        await expect(movement.moveTo("ghost", cell(1, 1))).resolves.toEqual({
            status: "unreachable",
        });
        timeTracker.currentTime = 21;
        run(0.02);
        expect(state("emma")).toMatchObject({ roomId: undefined, isPresent: false });
        timeTracker.increaseDate(1, 8);
        run(0.02);
        expect(cellOf("emma")).toEqual([5, 1]);
    });

    test("a command suspends the route until continue", async () => {
        await start("grid", { characters: everyone, time: 12 });
        run(0.3);
        await settle(movement.moveTo("emma", cell(4, 8)));
        run(1);
        expect(cellOf("emma")).toEqual([4, 8]);
        expect(rpgoria.routine.continue("emma")).toBe(true);
        expect(rpgoria.routine.continue("emma")).toBe(false);
        run(1);
        expect(cellOf("emma")?.[1]).toBe(5);
        expect(rpgoria.routine.continue("liam")).toBe(false);
    });

    test("continue does nothing, and can be tried again, if the way is closed", async () => {
        await start("grid", { characters: everyone, time: 12 });
        run(0.3);
        await settle(movement.moveTo("emma", cell(0, 9)));
        rpgoria.maps.register("village", {
            columns: 10,
            rows: 10,
            blocked: ["", "", "", "", "", "", "", "", "##", ".#"],
        });
        expect(rpgoria.routine.continue("emma")).toBe(false);
        run(1);
        expect(cellOf("emma")).toEqual([0, 9]);
        rpgoria.maps.register("village", { columns: 10, rows: 10 });
        expect(rpgoria.routine.continue("emma")).toBe(true);
    });

    test("refresh discards a suspended route", async () => {
        await start("grid", { characters: everyone, time: 12 });
        run(0.3);
        await settle(movement.moveTo("emma", cell(4, 8)));
        rpgoria.routine.refresh();
        expect(rpgoria.routine.continue("emma")).toBe(false);
        run(1);
        expect(cellOf("emma")?.[1]).toBe(5);
    });

    test("a point occupied by a wall becomes the nearest free one", async () => {
        await start("grid", { characters: { mc: {}, liam: {} } });
        RegisteredCharacterMapElements.remove("liam");
        rpgoria.maps.register("village", {
            columns: 10,
            rows: 10,
            blocked: ["", "", "", "...#", ""],
        });
        navigator.currentRoom = "house";
        run(0.02);
        navigator.currentRoom = "village";
        const { CharacterMapStoredClass } = await import("../src");
        RegisteredCharacterMapElements.add(new CharacterMapStoredClass("liam"));
        expect(state("liam").isPresent).toBe(true);
        expect(cellOf("liam")).not.toEqual([3, 3]);
    });

    test("the player enters a room from the right entrance", async () => {
        await start("grid", { characters: everyone });
        navigator.currentRoom = "house";
        run(0.02);
        expect(cellOf("mc")).toEqual([2, 4]);
        navigator.currentRoom = "village";
        run(0.02);
        expect(cellOf("mc")).toEqual([9, 9]);
    });

    test("a commitment added during the game is noticed", async () => {
        await start("grid", { characters: everyone });
        nqtrRoutine.add("emma_home", "house");
        timeTracker.currentTime = 16;
        run(0.02);
        expect(state("emma").roomId).toBe("house");
        nqtrRoutine.remove("emma_home");
    });
});

describe("teleport", () => {
    test("all the results", async () => {
        await start("grid", { characters: everyone, rows: ["...", ".#.", "...", "...", "...."] });
        await expect(movement.teleport("mc", cell(2, 2))).resolves.toEqual({
            status: "reached",
            position: { x: 25, y: 25 },
            roomId: "village",
        });
        await expect(movement.teleport("mc", cell(2, 2))).resolves.toMatchObject({
            status: "unchanged",
        });
        await expect(movement.teleport("mc", cell(1, 1))).resolves.toMatchObject({
            status: "reached_nearest",
        });
        await expect(movement.teleport("mc", { ...cell(1, 1), roomId: "moon" })).resolves.toEqual(
            expect.objectContaining({ status: "failed" }),
        );
        await expect(movement.teleport("nobody", cell(1, 1))).resolves.toEqual({
            status: "failed",
        });
        const first = movement.teleport("mc", cell(0, 0));
        const second = movement.teleport("mc", cell(2, 0));
        await expect(first).resolves.toMatchObject({ status: "cancelled" });
        await expect(second).resolves.toMatchObject({ status: "reached" });
        rpgoria.maps.register("house", { columns: 1, rows: 1, blocked: ["#"] });
        await expect(
            movement.teleport("mc", { ...cell(0, 0), roomId: "house" }),
        ).resolves.toMatchObject({ status: "unreachable", roomId: "village" });
        expect(cellOf("mc")).toEqual([2, 0]);
    });

    test("the commands are refused while it is pending, the movement in progress is not", async () => {
        await start("grid", { characters: everyone });
        const moving = movement.moveTo("mc", cell(9, 0));
        const teleporting = movement.teleport("mc", cell(5, 5));
        expect(state("mc").isTeleporting).toBe(true);
        run(0.15);
        expect(cellOf("mc")).toEqual([1, 0]);
        await expect(movement.moveTo("mc", cell(3, 3))).resolves.toEqual({
            status: "cancelled",
            reason: "teleport",
        });
        await teleporting;
        await expect(moving).resolves.toEqual({ status: "cancelled", reason: "teleport" });
        expect(cellOf("mc")).toEqual([5, 5]);
    });

    test("a failed teleport does not stop the movement", async () => {
        await start("grid", { characters: everyone });
        const moving = movement.moveTo("mc", cell(9, 0));
        await movement.teleport("mc", { ...cell(1, 1), roomId: "moon" });
        await expect(settle(moving)).resolves.toEqual({ status: "reached" });
    });

    test("the player changes the NQTR room", async () => {
        await start("grid", { characters: everyone });
        const teleported = vi.fn();
        const off = addMovementHandler({
            event: "teleported",
            actor: "player",
            handler: teleported,
        });
        await movement.teleport("mc", { ...cell(1, 1), roomId: "house", facing: "up" });
        expect(navigator.currentRoomId).toBe("house");
        expect(cellOf("mc")).toEqual([1, 1]);
        expect(state("mc").facing).toBe("up");
        expect(state("liam").isPresent).toBe(false);
        expect(teleported).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ fromRoomId: "village", roomId: "house" }),
        );
        off();
    });

    test("an NPC in another room comes back when NQTR says so", async () => {
        await start("grid", { characters: everyone });
        await movement.teleport("emma", { ...cell(3, 3), roomId: "house" });
        expect(state("emma")).toMatchObject({ roomId: "house", isPresent: false });
        navigator.currentRoom = "house";
        run(0.02);
        expect(cellOf("emma")).toEqual([3, 3]);
        navigator.currentRoom = "village";
        timeTracker.increaseTime();
        run(0.02);
        expect(state("emma").roomId).toBe("village");
        expect(cellOf("emma")).toEqual([5, 1]);
        // Near the end of the day, and without an end.
        timeTracker.currentTime = 11;
        await movement.teleport("emma", { ...cell(3, 3), roomId: "house" }, { schedule: {} });
        timeTracker.increaseTime(6);
        run(0.02);
        timeTracker.currentTime = 21;
        run(0.02);
        expect(state("emma").roomId).toBe("house");
    });

    test("it can show an absent character, and suspends its route", async () => {
        await start("grid", { characters: { ...everyone, ghost: {} }, time: 12 });
        await movement.teleport("ghost", { ...cell(6, 6), roomId: "village" });
        expect(cellOf("ghost")).toEqual([6, 6]);
        await movement.teleport("emma", cell(8, 8));
        run(0.5);
        expect(cellOf("emma")).toEqual([8, 8]);
        expect(rpgoria.routine.continue("emma")).toBe(true);
    });
});
