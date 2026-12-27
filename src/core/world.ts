import { bringFollowers, completeApproach, updateBehavior } from "@/behavior";
import { updateCamera } from "@/camera";
import { resetActivities, updateInteraction } from "@/interaction";
import { characterLayerChildren, sortLayers } from "@/layers";
import { setOnAdd } from "@/characters/RegisteredCharacterMapElements";
import { getRoomMap, isRoomReady, loadInBackground, toPixels } from "@/maps";
import { type Actor, actors, spatialOf } from "@/movement/actor";
import { halt, nearestValidPosition, updateActor, world } from "@/movement/engine";
import {
    alignWithNqtr,
    followRoute,
    isNpc,
    leave,
    placeNpc,
    registerTeleportCommitments,
    rememberPosition,
    resetEvaluation,
} from "@/routine";
import type { RpgCharacterInterface, VisualChanges, VisualState } from "@/types";
import { navigator } from "@drincs/nqtr/handlers";
import { createExportableElement, Game } from "@drincs/pixi-vn";
import type { GameState, GameStepStateData } from "@drincs/pixi-vn";
import { canvas, UPDATE_PRIORITY } from "@drincs/pixi-vn/canvas";
import type { TickerValue } from "@drincs/pixi-vn/canvas";
import { PixiError } from "@drincs/pixi-vn/core";
import { applyOptions, config, type RpgoriaOptions } from "./config";
import { isolate, warn } from "./errors";
import { emptyState, type RpgoriaGameState, store } from "./state";

declare module "@drincs/pixi-vn" {
    interface GameState {
        /** The RPGoria game state (positions, routines and camera). */
        rpgoria?: RpgoriaGameState;
    }
    interface GameStepStateData {
        /** The RPGoria game state of the step, rewound when the player goes back. */
        rpgoria?: RpgoriaGameState;
    }
}

/** A saved game is being loaded: nothing must move. */
let restoring = false;
let previousRoomId: string | undefined;
/** The player has just entered the room. */
let hasEntered = false;

/* Current room */

/** Follow the changes of the NQTR room and time. */
export function syncWorld() {
    if (restoring || !config.initialized) {
        return;
    }
    const roomId = navigator.currentRoomId;
    if (world.roomId !== roomId) {
        for (const actor of [...actors.values()]) {
            if (isNpc(actor)) {
                rememberPosition(actor);
                leave(actor);
            } else if (spatialOf(actor).roomId !== roomId) {
                leave(actor);
            }
            actor.unplaceable = false;
        }
        previousRoomId = world.roomId ?? undefined;
        world.roomId = roomId;
        world.ready = false;
    }
    alignWithNqtr();
    if (!world.ready) {
        if (!isRoomReady(roomId)) {
            loadInBackground(roomId as string);
            return;
        }
        world.ready = true;
        hasEntered = true;
    }
    // The player first, because the characters that follow it are placed near it.
    const player = actors.get(config.player ?? "");
    if (player && !player.present && !player.unplaceable) {
        placePlayer(player);
        resetActivities(player);
    }
    if (hasEntered && player?.present) {
        hasEntered = false;
        bringFollowers(player);
    }
    for (const actor of [...actors.values()]) {
        if (isNpc(actor) && !actor.present && !actor.unplaceable) {
            placeNpc(actor);
        }
    }
}

function placePlayer(actor: Actor) {
    const { roomId } = world;
    const map = getRoomMap(roomId ?? undefined);
    const known = store.data.characters[actor.id];
    const wasPlaced = known && "roomId" in known;
    let position = wasPlaced && known.roomId === roomId ? { x: known.x, y: known.y } : undefined;
    if (!position) {
        const entrances = map?.entrances ?? {};
        const start =
            (wasPlaced ? undefined : actor.element.position) ??
            entrances[previousRoomId ?? "default"] ??
            entrances.default;
        if (start) {
            position = toPixels(start, map);
        } else if (wasPlaced) {
            warn(`The room "${roomId}" has no entrance for "${actor.id}"`);
            position = { x: known.x, y: known.y };
        } else {
            warn(`The player "${actor.id}" has no position: set the "position" of its element`);
            actor.unplaceable = true;
            return;
        }
    }
    const valid = nearestValidPosition(actor, position, map, false);
    if (!valid) {
        warn(`There is no free space for "${actor.id}" in the room "${roomId}"`);
        actor.unplaceable = true;
        return;
    }
    const spatial = spatialOf(actor);
    spatial.x = valid.x;
    spatial.y = valid.y;
    spatial.roomId = roomId ?? undefined;
    actor.visual = { ...valid };
    actor.present = true;
}

/* Views */

type ViewLike = Pick<RpgCharacterInterface, "onVisualUpdate" | "visualUpdateCallback"> & {
    characterId: string;
};

const notified = new WeakMap<object, VisualState>();

function visualStateOf(actor: Actor, deltaTime: number): VisualState {
    const { facing, rotation } = spatialOf(actor);
    const { x: velocityX, y: velocityY } = actor.velocity;
    return {
        x: actor.visual.x,
        y: actor.visual.y,
        facing,
        rotation,
        angle: (rotation * 180) / Math.PI,
        velocityX,
        velocityY,
        speed: Math.hypot(velocityX, velocityY),
        isMoving: actor.moving,
        movementId: actor.movementId,
        isPresent: actor.present,
        deltaTime,
    };
}

function isView(item: object): item is ViewLike {
    return (
        "characterId" in item &&
        typeof item.characterId === "string" &&
        "onVisualUpdate" in item &&
        typeof item.onVisualUpdate === "function"
    );
}

function notify(view: ViewLike, state: VisualState) {
    const previous = notified.get(view);
    const changes: Record<string, unknown> = {};
    for (const key of Object.keys(state) as (keyof VisualState)[]) {
        if (key !== "deltaTime" && previous?.[key] !== state[key]) {
            changes[key] = state[key];
        }
    }
    if (Object.keys(changes).length === 0) {
        return;
    }
    // Saved before the callbacks: a failed notification is not repeated.
    notified.set(view, state);
    const { characterId } = view;
    isolate(
        "onVisualUpdate",
        () => view.onVisualUpdate({ ...state }, changes as VisualChanges),
        characterId,
    );
    if (view.visualUpdateCallback) {
        isolate(
            "The onVisualUpdate callback",
            () => view.visualUpdateCallback?.({ ...state }, changes as VisualChanges),
            characterId,
        );
    }
}

/** Notify the views of one character, or of all of them. */
export function flushViews(only?: Actor, deltaTime = 0) {
    if (restoring) {
        return;
    }
    const views = new Set<object>(characterLayerChildren());
    for (const { element } of actors.values()) {
        views.add(element);
    }
    const states = new Map<string, VisualState>();
    for (const view of views) {
        if (!isView(view) || (only && view.characterId !== only.id)) {
            continue;
        }
        const actor = actors.get(view.characterId);
        if (!actor) {
            continue;
        }
        const state = states.get(actor.id) ?? visualStateOf(actor, deltaTime);
        states.set(actor.id, state);
        notify(view, state);
    }
}

/* Update */

/** A frame: NQTR, then movement, then views, then depth order. */
export function updateWorld(deltaTime: number) {
    if (restoring) {
        return;
    }
    if (!Number.isFinite(deltaTime) || deltaTime < 0) {
        warn(`Invalid deltaTime: ${deltaTime}`);
        return;
    }
    syncWorld();
    if (world.ready) {
        world.clock += deltaTime;
        for (const actor of [...actors.values()]) {
            if (actors.get(actor.id) === actor) {
                followRoute(actor, deltaTime);
                updateBehavior(actor, deltaTime);
                updateActor(actor, deltaTime);
                updateInteraction(actor);
            }
        }
        for (const actor of [...actors.values()]) {
            completeApproach(actor);
        }
    }
    refreshScreen(deltaTime);
}

/** Show the current state. */
export function refreshScreen(deltaTime = 0) {
    flushViews(undefined, deltaTime);
    sortLayers();
    updateCamera(deltaTime);
}

/** After a long pause (e.g. a hidden tab) the characters continue from where they were. */
const MAX_FRAME_SECONDS = 0.1;

function onTick(ticker: TickerValue) {
    updateWorld(Math.min(MAX_FRAME_SECONDS, ticker.deltaMS / 1000));
}

let detach: (() => void) | undefined;

export async function init(options: RpgoriaOptions = {}): Promise<void> {
    if (options.movement?.updateMode !== "manual" && !canvas.isInitialized) {
        throw new PixiError(
            "invalid_usage",
            '[RPGoria] Call Game.init(element, options) before rpgoria.init, or use updateMode: "manual"',
        );
    }
    detach?.();
    detach = undefined;
    reset();
    applyOptions(options);
    if (config.updateMode === "auto") {
        const { ticker } = canvas.app;
        ticker.add(onTick, undefined, UPDATE_PRIORITY.NORMAL);
        detach = () => ticker.remove(onTick);
    }
    syncWorld();
    refreshScreen();
}

/** Stop everything, and enter the room again. */
function reset() {
    for (const actor of actors.values()) {
        actor.teleport = undefined;
        actor.locked = false;
        actor.unplaceable = false;
        halt(actor, "teleport");
        actor.present = false;
    }
    world.roomId = null;
    world.ready = false;
    world.session++;
    resetEvaluation();
}

setOnAdd(() => {
    syncWorld();
    flushViews();
});

/* Save */

function exportState(state: GameState | GameStepStateData) {
    for (const actor of actors.values()) {
        if (isNpc(actor)) {
            rememberPosition(actor);
        }
    }
    state.rpgoria = createExportableElement(store.data);
}

let pending: RpgoriaGameState | undefined;

function beforeRestore(state: GameState | GameStepStateData) {
    restoring = true;
    reset();
    pending = state.rpgoria ?? emptyState();
}

function afterRestore() {
    // Pixi'VN can restore a step while it is loading a save: the first one to end is the right one.
    const saved = pending;
    pending = undefined;
    try {
        if (saved) {
            // The first saves also had the content of the layers: the map must not come from there.
            const { layers: _, ...data } = createExportableElement(saved) as RpgoriaGameState & {
                layers?: unknown;
            };
            store.data = { ...emptyState(), ...data };
            registerTeleportCommitments();
        }
    } finally {
        restoring = false;
        syncWorld();
        refreshScreen();
    }
}

Game.addOnExportGameState(exportState);
Game.addOnExportGameStepState(exportState);
Game.addOnRestoreGameState(beforeRestore);
Game.addOnRestoreGameStepState(beforeRestore);
Game.addOnRestoreGameState(afterRestore, { timing: "after" });
Game.addOnRestoreGameStepState(afterRestore, { timing: "after" });
Game.addOnClear(() => {
    reset();
    store.data = emptyState();
});
