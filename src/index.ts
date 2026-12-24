import { characters } from "./characters";
import { init } from "./core/world";
import { layers } from "./layers";
import { maps } from "./maps";
import { routine } from "./routine";

/** The entry point of RPGoria. To move the characters, use `movement`. */
export const rpgoria = {
    /**
     * Configure RPGoria. Call it after `Game.init`. The movement mode can't be changed during a game:
     * calling it again stops all the characters.
     */
    init,
    maps,
    layers,
    characters,
    routine,
};

export {
    CharacterMapStoredClass,
    type CharacterMapElement,
    type CharacterMapProps,
} from "./characters/CharacterMapStoredClass";
export { default as RegisteredCharacterMapElements } from "./characters/RegisteredCharacterMapElements";
export {
    CharacterAnimatedSprite,
    type CharacterAnimatedSpriteMemory,
    type CharacterAnimatedSpriteOptions,
} from "./components/CharacterAnimatedSprite";
export type { MovementMode, RpgoriaOptions, UpdateMode } from "./core/config";
export { RpgoriaError } from "./core/errors";
export type { AssignmentData, LayerData, RpgoriaGameState, SpatialData } from "./core/state";
export {
    type CharactersLayerOptions,
    type LayerOptions,
    type LayerSortMode,
    type OnCharacterRemove,
    removeCharacterView,
    type StaticLayerOptions,
} from "./layers";
export type { RoomMapData, RoomMapSource } from "./maps";
export {
    movement,
    type MovementOptions,
    type TeleportDestination,
    type TeleportOptions,
} from "./movement";
export {
    addMovementHandler,
    type EncounterDecision,
    type MovementEventName,
    type MovementEvents,
    type MovementHandler,
    type MovementHandlerOptions,
} from "./movement/events";
export type { KeyboardOptions } from "./movement/keyboard";
export { type RoutePoint, RpgCommitment, type RpgPlacement } from "./routine/RpgCommitment";
export type * from "./types";
