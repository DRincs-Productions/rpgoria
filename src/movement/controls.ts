import { config } from "@/core/config";
import type { Direction, MovementModelOrId, Vector } from "@/types";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import { VECTORS } from "./actor";

export interface ControlsOptions {
    /** @default the `movement` of the character */
    movement?: MovementModelOrId;
    /** The movement used while running. @default "run" */
    runMovement?: MovementModelOrId;
}

/** Turns the buttons of any device (keyboard, gamepad, touch) into the movement of a character. */
export interface Controls {
    /**
     * A direction starts to be held. In grid mode the last one wins, in free mode they are added.
     * Pressing a direction that is already held does nothing.
     */
    press(direction: Direction): void;
    release(direction: Direction): void;
    /** Use the `runMovement`, or go back to walking. */
    setRunning(isRunning: boolean): void;
    /** Release everything, e.g. when the page loses the focus. */
    releaseAll(): void;
    /** Release everything and stop working. */
    dispose(): void;
}

const controls = new Map<string, Set<() => void>>();

/** The character can be controlled again: apply the directions that are still held. */
export function applyHeldDirections(characterId: string) {
    for (const apply of controls.get(characterId) ?? []) {
        apply();
    }
}

export function createControls(
    characterId: CharacterIdType,
    { movement, runMovement = "run" }: ControlsOptions,
    setDirection: (
        id: CharacterIdType,
        direction: Vector | "stop",
        options: { movement?: MovementModelOrId },
    ) => void,
): Controls {
    /** From the first to the last pressed. */
    const held = new Set<Direction>();
    let running = false;
    let isMoving = false;
    let disposed = false;

    const apply = () => {
        const pressed = [...held];
        const last = pressed[pressed.length - 1];
        const vector = { x: 0, y: 0 };
        if (last && config.mode === "grid") {
            Object.assign(vector, VECTORS[last]);
        } else {
            for (const direction of pressed) {
                vector.x += VECTORS[direction].x;
                vector.y += VECTORS[direction].y;
            }
        }
        if (vector.x === 0 && vector.y === 0) {
            // Without this check, releasing a button would stop a direction set by the game.
            if (isMoving) {
                isMoving = false;
                setDirection(characterId, "stop", {});
            }
            return;
        }
        isMoving = true;
        setDirection(characterId, vector, { movement: running ? runMovement : movement });
    };
    const applies = controls.get(characterId) ?? new Set();
    controls.set(characterId, applies.add(apply));

    const result: Controls = {
        press(direction) {
            if (!disposed && !held.has(direction)) {
                held.add(direction);
                apply();
            }
        },
        release(direction) {
            if (held.delete(direction)) {
                apply();
            }
        },
        setRunning(isRunning) {
            if (!disposed && running !== isRunning) {
                running = isRunning;
                apply();
            }
        },
        releaseAll() {
            held.clear();
            running = false;
            apply();
        },
        dispose() {
            result.releaseAll();
            disposed = true;
            applies.delete(apply);
        },
    };
    return result;
}
