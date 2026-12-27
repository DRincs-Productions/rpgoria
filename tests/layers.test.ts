import { navigator, timeTracker } from "@drincs/nqtr";
import { canvas, Container, Game, narration, newLabel, stepHistory } from "@drincs/pixi-vn";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
    addMovementHandler,
    CharacterMapStoredClass,
    movement,
    RegisteredCharacterMapElements,
    removeCharacterView,
    rpgoria,
    type RpgCharacterInterface,
    type VisualChanges,
    type VisualState,
} from "../src";
import { cell, cellOf, fakeCanvas, run, settle, start, state } from "./utils";

class View extends Container implements RpgCharacterInterface {
    received = 0;
    constructor(readonly characterId: string) {
        super();
    }
    onVisualUpdate({ x, y, isPresent }: VisualState, _changes: VisualChanges) {
        this.received++;
        this.position.set(x, y);
        this.visible = isPresent;
    }
}

beforeEach(async () => {
    fakeCanvas();
    await start("grid", { characters: { mc: { position: cell(0, 0) }, emma: {}, liam: {} } });
});

const people = (id = "people") =>
    rpgoria.layers.create(id, { type: "characters", onCharacterRemove: removeCharacterView });

describe("layers", () => {
    test("a used id is refused, without touching the existing layer", () => {
        const layer = people();
        expect(() => rpgoria.layers.create("people")).toThrow("not available");
        expect(canvas.layers.get("people")).toBe(layer);
        expect(canvas.app.stage.children.filter((c) => c.label === "people")).toHaveLength(1);
        // @ts-expect-error onCharacterRemove is required
        expect(() => rpgoria.layers.create("other", { type: "characters" })).toThrow();
    });

    test("the views follow the characters and are ordered in the same frame", () => {
        const layer = people();
        const [mc, liam, emma] = [new View("mc"), new View("liam"), new View("emma")];
        layer.addChild(liam, emma, mc);
        run(0.02);
        expect(layer.children).toEqual([mc, emma, liam]);
        expect(liam).toMatchObject({ x: 35, y: 35, visible: true });
        mc.zIndex = 100;
        const sort = vi.spyOn(layer, "setChildIndex");
        run(0.1);
        expect(sort).not.toHaveBeenCalled();
        expect(layer.sortableChildren).toBe(false);
        liam.rpgDepth = -1;
        run(0.02);
        expect(layer.children[0]).toBe(liam);
        liam.rpgDepth = Number.NaN;
        run(0.02);
        expect(layer.children[2]).toBe(liam);
        timeTracker.currentTime = 17;
        run(0.02);
        expect(emma.visible).toBe(false);
    });

    test("a layer removed from the canvas is ignored until it is added again", () => {
        const layer = people();
        const view = new View("mc");
        layer.addChild(view);
        canvas.layers.remove("people");
        run(0.1);
        expect(view.received).toBe(0);
        canvas.layers.add("people", layer);
        run(0.02);
        expect(view.received).toBe(1);
    });

    test("removeFromMap calls all the layers, even if one fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const onError = vi.fn();
        Game.addOnError(onError);
        rpgoria.layers.create("shadows", {
            type: "characters",
            onCharacterRemove: () => {
                throw new Error("no shadow");
            },
        });
        const layer = people();
        layer.addChild(new View("mc"), new View("liam"));
        const moving = movement.moveTo("mc", cell(5, 0));
        run(0.02);
        rpgoria.characters.removeFromMap("mc");
        await expect(moving).resolves.toEqual({ status: "cancelled", reason: "unregistered" });
        expect(layer.children).toHaveLength(1);
        expect(onError).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                operation: "onCharacterRemove",
                characterId: "mc",
                layerId: "shadows",
            }),
            {},
        );
        expect(rpgoria.characters.getState("mc")).toBeUndefined();
        rpgoria.characters.removeFromMap("mc");
        // The saved position is gone: it starts again from the beginning.
        RegisteredCharacterMapElements.add(
            new CharacterMapStoredClass("mc", { position: cell(9, 0) }),
        );
        expect(cellOf("mc")).toEqual([9, 0]);
        Game.removeOnError(onError);
        vi.restoreAllMocks();
    });

    test("a character registered again finds its position", async () => {
        await settle(movement.moveTo("mc", cell(4, 0)));
        const element = RegisteredCharacterMapElements.get("mc");
        RegisteredCharacterMapElements.remove("mc");
        if (element) RegisteredCharacterMapElements.add(element);
        expect(cellOf("mc")).toEqual([4, 0]);
        expect(state("mc").facing).toBe("right");
    });
});

describe("saves", () => {
    test("positions, routines and rooms are restored, the layers are not touched", async () => {
        const layer = people();
        const view = new View("mc");
        layer.addChild(view, new Container({ label: "old house" }));
        timeTracker.currentTime = 12;
        run(0.35);
        await settle(movement.moveTo("mc", cell(4, 0)));
        await movement.teleport("liam", { ...cell(1, 1), roomId: "house" });
        const emma = cellOf("emma");
        const save = JSON.stringify(await Game.exportGameState());
        expect(JSON.parse(save).rpgoria).not.toHaveProperty("layers");
        expect(save).not.toContain("old house");

        await movement.teleport("mc", { ...cell(1, 1), roomId: "house" });
        timeTracker.currentTime = 17;
        run(1);
        // The game has been updated: the map is not the one of the save.
        layer.removeChildren();
        layer.addChild(view, new Container({ label: "new house" }));
        const pending = movement.moveTo("mc", cell(3, 3));
        const later = rpgoria.layers.create("later");

        await Game.restoreGameState(Game.jsonToGameState(save));
        await expect(pending).resolves.toMatchObject({ status: "cancelled" });
        expect(navigator.currentRoomId).toBe("village");
        expect(cellOf("mc")).toEqual([4, 0]);
        expect(cellOf("emma")).toEqual(emma);
        expect(state("liam").roomId).toBe("house");
        expect(state("mc").isMoving).toBe(false);
        expect(canvas.layers.get("people")).toBe(layer);
        expect(canvas.layers.get("later")).toBe(later);
        expect(layer.children).toHaveLength(2);
        expect(layer.getChildByLabel("new house")).toBeTruthy();
        expect(view).toMatchObject({ x: 45, y: 5, visible: true });
        // She goes on to the first point of her route, then to the second one.
        const visited: unknown[] = [];
        for (let i = 0; i < 6; i++) {
            run(0.1);
            visited.push(cellOf("emma"));
        }
        expect(visited).toContainEqual([1, 5]);
        expect(visited.at(-1)).toEqual([expect.toSatisfy((x: number) => x > (emma?.[0] ?? 9)), 5]);
    });

    test("the map of the first saves is discarded", async () => {
        const layer = people();
        const save = await Game.exportGameState();
        Object.assign(save.rpgoria ?? {}, { layers: [{ id: "people", memory: {} }, { id: "old" }] });
        await Game.restoreGameState(save);
        expect(canvas.layers.get("people")).toBe(layer);
        expect(canvas.layers.get("old")).toBeNull();
        expect((await Game.exportGameState()).rpgoria).not.toHaveProperty("layers");
    });

    test("an old save without RPGoria data starts from the initial position", async () => {
        const save = await Game.exportGameState();
        delete save.rpgoria;
        await settle(movement.moveTo("mc", cell(4, 0)));
        await Game.restoreGameState(save);
        expect(cellOf("mc")).toEqual([0, 0]);
    });

    test("going back in the story restores the positions", async () => {
        const label = newLabel("walk_label", [
            () => {
                narration.dialogue = "one";
            },
            async () => {
                await movement.teleport("mc", cell(7, 7));
                narration.dialogue = "two";
            },
            () => {
                narration.dialogue = "three";
            },
        ]);
        await narration.call(label, {});
        await movement.teleport("mc", cell(2, 0));
        await narration.continue({});
        expect(cellOf("mc")).toEqual([7, 7]);
        await narration.continue({});
        await stepHistory.back({});
        expect(narration.dialogue?.text).toBe("two");
        expect(cellOf("mc")).toEqual([7, 7]);
        await stepHistory.back({});
        expect(cellOf("mc")).not.toEqual([7, 7]);
    });

    test("the handlers can remove a character while it is moving", () => {
        const off = addMovementHandler({
            event: "positionChanged",
            handler: ({ characterId }) => rpgoria.characters.removeFromMap(characterId),
        });
        movement.setDirection("mc", "right");
        run(0.5);
        expect(RegisteredCharacterMapElements.has("mc")).toBe(false);
        off();
    });
});
