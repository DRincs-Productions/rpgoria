import { navigator, timeTracker } from "@drincs/nqtr";
import { canvas, Game, ImageSprite } from "@drincs/pixi-vn";
import {
    addMovementHandler,
    CharacterAnimatedSprite,
    removeCharacterView,
    rpgoria,
} from "@drincs/rpgoria";
import { TiledTileLayer } from "@drincs/rpgoria/tiled";
import { bindKeyboard, bindPointer } from "./input";
import { CHARACTERS, SIGN, TREES } from "./world";

const CELL = 16;
/** The ground of each room, and the characters with everything that can cover them. */
export async function createScene() {
    const ground = rpgoria.layers.create("ground");
    for (const room of ["village", "house"]) {
        const layer = await TiledTileLayer.from(`${room}-map`, "ground");
        layer.label = room;
        ground.addChild(layer);
    }
    // Below the characters. It is temporary, so it is not saved.
    const markers = rpgoria.layers.create("markers", { saved: false });
    const marker = new ImageSprite({ anchor: 0.5, visible: false }, "marker");
    marker.label = "destination";
    markers.addChild(marker);
    await marker.load();
    const people = rpgoria.layers.create("people", {
        type: "characters",
        onCharacterRemove: removeCharacterView,
    });
    for (const { x, y, image } of [
        ...TREES.map((tree) => ({ ...tree, image: "tree" })),
        { ...SIGN, image: "sign" },
    ]) {
        const tree = new ImageSprite({ anchor: { x: 0.5, y: 1 } }, image);
        tree.label = "scenery";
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
        if (child.label === "scenery") {
            child.visible = room === "village";
        }
    }
}

/** The rules of this game, on top of the movement. */
export function startGame(log: (message: string) => void) {
    canvas.app.ticker.add(showRoom);

    // RPGoria says that the player has reached an activity, the game runs it.
    addMovementHandler({
        event: "activityEntered",
        handler: ({ activity }) => void activity.run({}),
    });
    // The end of the chase that can be started from the panel.
    addMovementHandler({
        event: "targetReached",
        characterId: "emma",
        handler: () => {
            rpgoria.behavior.stop("emma");
            rpgoria.routine.continue("emma");
            log("Emma caught you!");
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

    bindKeyboard();
    bindPointer();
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
