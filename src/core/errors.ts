import { GameUnifier, PixiError } from "@drincs/pixi-vn/core";

/** An error thrown by the game code called by RPGoria. It is passed to the `Game.addOnError` handlers. */
export class RpgoriaError extends PixiError {
    constructor(
        /** The callback that failed (e.g. `"onVisualUpdate"`). */
        readonly operation: string,
        /** The original error. */
        override readonly cause: unknown,
        /** The character involved, if any. */
        readonly characterId?: string,
        /** The layer involved, if any. */
        readonly layerId?: string,
    ) {
        super(
            "unhandled_error",
            `[RPGoria] ${operation} failed${characterId ? ` for "${characterId}"` : ""}: ${
                cause instanceof Error ? cause.message : String(cause)
            }`,
        );
        this.name = "RpgoriaError";
    }
}

export function warn(message: string) {
    console.warn(`[RPGoria] ${message}`);
}

/** Report an error without interrupting the update loop. */
export function reportError(
    operation: string,
    cause: unknown,
    characterId?: string,
    layerId?: string,
) {
    const error = new RpgoriaError(operation, cause, characterId, layerId);
    console.error(error.message, cause);
    void GameUnifier.runOnError(error, {});
}

/** Run game code: an error is reported and does not reach the caller. */
export function isolate<T>(
    operation: string,
    fn: () => T,
    characterId?: string,
    layerId?: string,
): T | undefined {
    try {
        return fn();
    } catch (cause) {
        reportError(operation, cause, characterId, layerId);
        return undefined;
    }
}
