import { navigator, timeTracker } from "@drincs/nqtr";
import { canvas, Game, ImageSprite } from "@drincs/pixi-vn";
import {
    addMovementHandler,
    CharacterAnimatedSprite,
    movement,
    removeCharacterView,
    rpgoria,
} from "@drincs/rpgoria";
import { TiledTileLayer } from "@drincs/rpgoria/tiled";
import { CHARACTERS, TREES } from "./world";

const CELL = 16;
/** The cells that lead to another room, where the player starts from the `entrances` of its map. */
const DOORS = [
    { room: "village", x: 6, y: 4, to: "house" },
    { room: "house", x: 9, y: 9, to: "village" },
];

/** The ground of each room, and the characters with everything that can cover them. */
export async function createScene() {
    const ground = rpgoria.layers.create("ground");
    for (const room of ["village", "house"]) {
        const layer = await TiledTileLayer.from(`${room}-map`, "ground");
        layer.label = room;
        ground.addChild(layer);
    }
    const people = rpgoria.layers.create("people", {
        type: "characters",
        onCharacterRemove: removeCharacterView,
    });
    for (const { x, y } of TREES) {
        const tree = new ImageSprite({ anchor: { x: 0.5, y: 1 } }, "tree");
        tree.label = "tree";
        tree.position.set((x + 0.5) * CELL, (y + 1) * CELL);
        // As the characters, it is ordered by the center of the cell it occupies.
        tree.rpgDepth = (y + 0.5) * CELL;
        people.addChild(tree);
        await tree.load();
    }
    for (const characterId of CHARACTERS) {
        people.addChild(new CharacterAnimatedSprite({ characterId, defaultSpritesheet: characterId }));
    }
}

/** Show only what belongs to the current room. */
function showRoom() {
    const room = navigator.currentRoomId;
    for (const child of canvas.layers.get("ground")?.children ?? []) {
        child.visible = child.label === room;
    }
    for (const child of canvas.layers.get("people")?.children ?? []) {
        if (child.label === "tree") {
            child.visible = room === "village";
        }
    }
}

/** The rules of this game, on top of the movement. */
export function startGame(log: (message: string) => void) {
    canvas.app.ticker.add(showRoom);

    addMovementHandler({
        event: "positionChanged",
        actor: "player",
        handler: ({ toCell }) => {
            const door = DOORS.find(
                ({ room, x, y }) =>
                    room === navigator.currentRoomId && x === toCell.x && y === toCell.y,
            );
            if (door) {
                navigator.currentRoom = door.to;
            }
        },
    });
    addMovementHandler({
        event: "characterEncounter",
        actor: "player",
        handler: ({ otherId }) => log(`You bumped into ${otherId}`),
    });
    addMovementHandler({
        event: "moveToCompleted",
        actor: "player",
        handler: ({ result }) => log(`moveTo: ${result.status}`),
    });
    addMovementHandler({
        event: "teleported",
        handler: ({ characterId, roomId }) => log(`${characterId} teleported to ${roomId}`),
    });

    movement.bindKeyboard("mc");
    const { stage } = canvas.app;
    stage.eventMode = "static";
    stage.hitArea = canvas.app.screen;
    stage.on("pointerdown", (event) => {
        const { x, y } = event.getLocalPosition(stage);
        void movement.moveTo("mc", { x, y, unit: "pixel" });
    });
}

export function advanceTime(hours: number) {
    timeTracker.increaseTime(hours);
}

const SAVE_KEY = "rpgoria-playground";
export async function save() {
    localStorage.setItem(SAVE_KEY, JSON.stringify(await Game.exportGameState()));
}
export async function load() {
    const data = localStorage.getItem(SAVE_KEY);
    if (data) {
        await Game.restoreGameState(Game.jsonToGameState(data));
    }
}
export const hasSave = () => localStorage.getItem(SAVE_KEY) !== null;
