import { characters } from "./characters";
import { behavior } from "./behavior";
import { init } from "./core/world";
import { interaction } from "./interaction";
import { layers } from "./layers";
import { maps } from "./maps";
import { changeRoom } from "./rooms";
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
    behavior,
    interaction,
    changeRoom,
};

export type { FollowOptions, WanderOptions } from "./behavior";
export { camera } from "./camera";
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
export type { CameraAxis, MovementMode, RpgoriaOptions, UpdateMode } from "./core/config";
export { RpgoriaError } from "./core/errors";
export type {
    AssignmentData,
    BehaviorData,
    CameraData,
    LayerData,
    RpgoriaGameState,
    SpatialData,
} from "./core/state";
export type { InteractionOptions, InteractionTarget } from "./interaction";
export { type ActivityPlacement, RpgActivity } from "./interaction/RpgActivity";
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
    type ApproachOptions,
    movement,
    type MoveToOptions,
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
export type { Controls, ControlsOptions } from "./movement/controls";
export type { ChangeRoomOptions } from "./rooms";
export {
    type RoutePoint,
    RpgCommitment,
    type RpgPlacement,
    type WanderArea,
} from "./routine/RpgCommitment";
export type * from "./types";
