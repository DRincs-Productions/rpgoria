import { config } from "@/core/config";
import { warn } from "@/core/errors";
import { store } from "@/core/state";
import { actors, createActor } from "@/movement/actor";
import { halt } from "@/movement/engine";
import { rememberPosition } from "@/routine";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";
import type { CharacterMapElement } from "./CharacterMapStoredClass";

let onAdd: (() => void) | undefined;
/** Called after a registration, to show the new characters without waiting for the next update. */
export function setOnAdd(handler: () => void) {
    onAdd = handler;
}

/** Remove a character without deleting its saved position. */
export function unregister(characterId: string) {
    const actor = actors.get(characterId);
    if (!actor) {
        return;
    }
    rememberPosition(actor);
    actor.serial++;
    actor.serialReason = "unregistered";
    actor.teleport = undefined;
    halt(actor, "unregistered");
    actor.present = false;
    actors.delete(characterId);
}

/** The characters that can move on the maps, one for each Pixi'VN character id. */
namespace RegisteredCharacterMapElements {
    /**
     * Register one or more characters. If a character is already registered it is overwritten.
     * A character registered again finds the position it had.
     */
    export function add(...elements: (CharacterMapElement | CharacterMapElement[])[]): void {
        for (const element of elements.flat()) {
            const existing = actors.get(element.characterId);
            if (existing) {
                existing.element = element;
            } else {
                actors.set(element.characterId, createActor(element));
            }
        }
        if (config.initialized) {
            onAdd?.();
        }
    }
    export function get<T extends CharacterMapElement = CharacterMapElement>(
        characterId: CharacterIdType,
    ): T | undefined {
        const actor = actors.get(characterId);
        if (!actor) {
            warn(`Character "${characterId}" not found, did you register it?`);
        }
        return actor?.element as T | undefined;
    }
    export function values<T extends CharacterMapElement = CharacterMapElement>(): T[] {
        return [...actors.values()].map((actor) => actor.element as T);
    }
    export function keys(): CharacterIdType[] {
        return [...actors.keys()] as CharacterIdType[];
    }
    export function has(characterId: CharacterIdType): boolean {
        return actors.has(characterId);
    }
    /**
     * Unregister one or more characters: their movements are cancelled immediately, and their views
     * are no longer updated. Their positions are kept: to delete them too, use
     * `rpgoria.characters.removeFromMap`.
     */
    export function remove(...items: (CharacterIdType | CharacterMapElement)[]): void {
        for (const item of items) {
            unregister(typeof item === "string" ? item : item.characterId);
        }
    }
    export function clear(): void {
        remove(...keys());
    }
}
export default RegisteredCharacterMapElements;

/** Forget everything about a character. */
export function forget(characterId: string) {
    unregister(characterId);
    delete store.data.characters[characterId];
    delete store.data.assignments[characterId];
    delete store.data.behaviors[characterId];
    delete store.data.interactions[characterId];
}
