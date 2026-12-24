import { config } from "@/core/config";
import type { Direction, MovementModelOrId, Vector } from "@/types";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import { VECTORS } from "./actor";

export interface KeyboardOptions {
    /**
     * The `KeyboardEvent.code` of the keys of each direction.
     * @default the arrows and WASD
     */
    keys?: Partial<Record<Direction, string[]>>;
    /**
     * The keys to hold to use the `runMovement`. An empty array disables it.
     * @default ["ShiftLeft", "ShiftRight"]
     */
    runKeys?: string[];
    /** @default "run" */
    runMovement?: MovementModelOrId;
    /** @default the `movement` of the character */
    movement?: MovementModelOrId;
    /** @default window */
    target?: EventTarget;
}

const DEFAULT_KEYS: Record<Direction, string[]> = {
    up: ["ArrowUp", "KeyW"],
    down: ["ArrowDown", "KeyS"],
    left: ["ArrowLeft", "KeyA"],
    right: ["ArrowRight", "KeyD"],
};

const bindings = new Map<string, Set<() => void>>();

/** The character can be controlled again: apply the keys that are still held. */
export function applyHeldKeys(characterId: string) {
    for (const apply of bindings.get(characterId) ?? []) {
        apply();
    }
}

export function bindKeyboard(
    characterId: CharacterIdType,
    options: KeyboardOptions,
    setDirection: (
        id: CharacterIdType,
        direction: Vector | "stop",
        options: { movement?: MovementModelOrId },
    ) => void,
): () => void {
    const {
        runKeys = ["ShiftLeft", "ShiftRight"],
        runMovement = "run",
        movement,
        target = window,
    } = options;
    const directions = new Map<string, Direction>();
    for (const direction of Object.keys(DEFAULT_KEYS) as Direction[]) {
        for (const code of options.keys?.[direction] ?? DEFAULT_KEYS[direction]) {
            directions.set(code, direction);
        }
    }
    /** From the first to the last pressed. */
    const held: string[] = [];
    let running = false;
    let isMoving = false;

    const apply = () => {
        const pressed = held.flatMap((code) => directions.get(code) ?? []);
        const last = pressed[pressed.length - 1];
        const vector = { x: 0, y: 0 };
        if (last && config.mode === "grid") {
            Object.assign(vector, VECTORS[last]);
        } else {
            for (const direction of new Set(pressed)) {
                vector.x += VECTORS[direction].x;
                vector.y += VECTORS[direction].y;
            }
        }
        if (vector.x === 0 && vector.y === 0) {
            // Without this check, releasing any key would stop a direction set by the game.
            if (isMoving) {
                isMoving = false;
                setDirection(characterId, "stop", {});
            }
            return;
        }
        isMoving = true;
        setDirection(characterId, vector, { movement: running ? runMovement : movement });
    };
    const isTyping = (event: Event) =>
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));

    const onKeyDown = (event: Event) => {
        const { code, repeat, ctrlKey, altKey, metaKey } = event as KeyboardEvent;
        if (isTyping(event) || ctrlKey || altKey || metaKey) {
            return;
        }
        if (runKeys.includes(code)) {
            if (!running) {
                running = true;
                apply();
            }
        } else if (directions.has(code)) {
            // The arrows would scroll the page.
            event.preventDefault();
            if (!repeat && !held.includes(code)) {
                held.push(code);
                apply();
            }
        }
    };
    const onKeyUp = (event: Event) => {
        const { code } = event as KeyboardEvent;
        const index = held.indexOf(code);
        if (index >= 0) {
            held.splice(index, 1);
            apply();
        } else if (running && runKeys.includes(code)) {
            running = false;
            apply();
        }
    };
    const release = () => {
        held.length = 0;
        running = false;
        apply();
    };

    target.addEventListener("keydown", onKeyDown);
    target.addEventListener("keyup", onKeyUp);
    // The keys released while the page is not focused are never notified.
    window.addEventListener("blur", release);
    const applies = bindings.get(characterId) ?? new Set();
    bindings.set(characterId, applies.add(apply));
    return () => {
        release();
        applies.delete(apply);
        target.removeEventListener("keydown", onKeyDown);
        target.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", release);
    };
}
