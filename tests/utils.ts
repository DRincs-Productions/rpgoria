import { navigator, timeTracker } from "@drincs/nqtr";
import { Game } from "@drincs/pixi-vn";
import { CanvasManagerStatic } from "@drincs/pixi-vn/canvas";
import PIXI from "@drincs/pixi-vn/pixi.js";
import {
    CharacterMapStoredClass,
    type CharacterMapProps,
    movement,
    RegisteredCharacterMapElements,
    rpgoria,
    type RpgoriaOptions,
} from "../src";

export const cell = (x: number, y: number) => ({ x, y, unit: "cell" }) as const;
export const pixel = (x: number, y: number) => ({ x, y, unit: "pixel" }) as const;

/** 10 pixels per cell, 100 pixels per second: a step lasts 0.1 seconds. */
export async function start(
    mode: "grid" | "free",
    {
        rows = Array(10).fill(".".repeat(10)),
        characters = { mc: { position: cell(0, 0) } },
        time = 8,
        options = {},
    }: {
        rows?: string[];
        characters?: Record<string, CharacterMapProps>;
        time?: number;
        options?: RpgoriaOptions;
    } = {},
) {
    RegisteredCharacterMapElements.clear();
    Game.clear();
    timeTracker.initialize({ dayStartTime: 0, dayEndTime: 24, defaultTimeSpent: 1 });
    timeTracker.currentTime = time;
    navigator.currentRoom = "village";
    await rpgoria.init({
        player: "mc",
        movement: {
            mode,
            updateMode: "manual",
            cellSize: 10,
            models: [
                { id: "walk", speed: 100 },
                { id: "run", speed: 200 },
            ],
        },
        routine: { secondsPerTimeUnit: 1 },
        ...options,
    });
    rpgoria.maps.register("village", {
        columns: rows[0].length,
        rows: rows.length,
        blocked: rows,
        entrances: { default: cell(0, 9), house: cell(9, 9) },
    });
    rpgoria.maps.register("house", {
        columns: 5,
        rows: 5,
        entrances: { default: cell(2, 4) },
    });
    RegisteredCharacterMapElements.add(
        ...Object.entries(characters).map(([id, props]) => new CharacterMapStoredClass(id, props)),
    );
}

export function run(seconds: number, frame = 0.02) {
    for (let i = 0; i < Math.round(seconds / frame); i++) {
        movement.update(frame);
    }
}

/** Run until the promise ends, letting its callbacks run. */
export async function settle<T>(promise: Promise<T>, maxSeconds = 20): Promise<T> {
    let done = false;
    promise.then(
        () => {
            done = true;
        },
        () => {
            done = true;
        },
    );
    for (let i = 0; i < maxSeconds / 0.02 && !done; i++) {
        movement.update(0.02);
        // As in a browser, all the promises are completed before the next frame.
        for (let j = 0; j < 10; j++) {
            await Promise.resolve();
        }
    }
    if (!done) {
        // The loading of the maps needs more than microtasks.
        await new Promise((resolve) => setTimeout(resolve));
    }
    return promise;
}

export const state = (id: string) => {
    const found = rpgoria.characters.getState(id);
    if (!found) throw new Error(`${id} is not registered`);
    return found;
};
export const cellOf = (id: string) => {
    const { cell } = state(id);
    return cell && [cell.x, cell.y];
};

/** A canvas without a renderer: enough for the layers. */
export function fakeCanvas() {
    const manager = CanvasManagerStatic as unknown as { _app: unknown; _isInitialized: boolean };
    manager._app = { stage: new PIXI.Container(), ticker: new PIXI.Ticker() };
    manager._isInitialized = true;
}
