import type { OnVisualUpdate, RpgCharacterInterface, VisualChanges, VisualState } from "@/types";
import {
    AnimatedSprite,
    canvasComponentDecorator,
    getAnimatedSpriteFrames,
    getSpritesheet,
    RegisteredEvents,
} from "@drincs/pixi-vn/canvas";
import type {
    AnimatedSpriteMemory,
    AnimatedSpriteOptions,
    AnimatedSpriteSource,
} from "@drincs/pixi-vn/canvas";
import type { CharacterIdType } from "@drincs/pixi-vn/characters";

/** Animation frames per second for each pixel per second: at 96 px/s, about 8 frames per second. */
const FRAMES_PER_PIXEL = 1 / 12;
const TICKS_PER_SECOND = 60;

export interface CharacterAnimatedSpriteOptions extends AnimatedSpriteOptions {
    characterId: CharacterIdType;
    /**
     * The alias or URL of the spritesheet JSON. Its `animations` are chosen by name, from the most to
     * the least specific: `walk_left`, then `walk`. Without `animations`, all the frames are used.
     */
    defaultSpritesheet: string;
    /**
     * The spritesheet used when the character is still. Its animations can be named `idle_left`,
     * `left` or `idle`. Without it, the `idle` animations of {@link defaultSpritesheet} are used, or
     * else the first frame of the walk.
     */
    idleSpritesheet?: string;
    /** The speed of the idle animation. @default 0.1 */
    animationSpeed?: number;
    rpgDepth?: number;
    /**
     * Called after the standard behaviour. To keep it in the saves, register it with
     * `eventDecorator`.
     */
    onVisualUpdate?: OnVisualUpdate;
}

export interface CharacterAnimatedSpriteMemory extends AnimatedSpriteMemory {
    characterId?: CharacterIdType;
    defaultSpritesheet?: string;
    idleSpritesheet?: string;
    idleAnimationSpeed?: number;
    rpgDepth?: number;
    visualUpdateCallback?: string;
}

interface Clip {
    source: AnimatedSpriteSource;
    frames: Awaited<ReturnType<typeof getAnimatedSpriteFrames>>;
}

/**
 * The animated image of a character. Add it to a layer with `type: "characters"`: it follows the
 * position of the character, plays the animation of its direction, and is hidden when the character
 * is not in the current room.
 *
 * To customize it, extend it and override {@link onVisualUpdate}, or {@link animationNames}.
 * @example
 * ```ts
 * \@canvasComponentDecorator({ name: "GhostSprite" })
 * class GhostSprite extends CharacterAnimatedSprite {
 *     override onVisualUpdate(state: VisualState, changes: VisualChanges) {
 *         super.onVisualUpdate(state, changes);
 *         this.alpha = state.isMoving ? 0.5 : 1;
 *     }
 * }
 * ```
 */
@canvasComponentDecorator({ name: "RpgCharacterAnimatedSprite" })
export class CharacterAnimatedSprite extends AnimatedSprite implements RpgCharacterInterface {
    characterId: CharacterIdType;
    defaultSpritesheet: string;
    idleSpritesheet?: string;
    idleAnimationSpeed: number;
    visualUpdateCallback?: OnVisualUpdate;
    private readonly clips = new Map<string, Clip>();
    private clipKey?: string;
    private visualState?: VisualState;

    // Pixi'VN creates the component without options when it loads a save, then calls `setMemory`.
    constructor(options?: CharacterAnimatedSpriteOptions) {
        const {
            characterId = "" as CharacterIdType,
            defaultSpritesheet = "",
            idleSpritesheet,
            animationSpeed = 0.1,
            rpgDepth,
            onVisualUpdate,
            ...rest
        } = options ?? ({} as Partial<CharacterAnimatedSpriteOptions>);
        super({ anchor: { x: 0.5, y: 1 }, animationSpeed, ...rest });
        this.characterId = characterId;
        this.defaultSpritesheet = defaultSpritesheet;
        this.idleSpritesheet = idleSpritesheet;
        this.idleAnimationSpeed = animationSpeed;
        this.visualUpdateCallback = onVisualUpdate;
        if (rpgDepth !== undefined) {
            this.rpgDepth = rpgDepth;
        }
        // Hidden until RPGoria says where the character is.
        this.visible = false;
        if (defaultSpritesheet) {
            this.source = { spritesheet: defaultSpritesheet };
            void this.load();
        }
    }

    /** Load all the animations, so that they can be changed immediately. */
    override async load(): Promise<void> {
        await super.load();
        if (this.haveEmptyTexture) {
            // The error has already been reported.
            return;
        }
        for (const spritesheet of [this.defaultSpritesheet, this.idleSpritesheet]) {
            if (!spritesheet) {
                continue;
            }
            const names = Object.keys((await getSpritesheet(spritesheet)).data.animations ?? {});
            const sources: AnimatedSpriteSource[] =
                names.length > 0
                    ? names.map((animation) => ({ spritesheet, animation }))
                    : [{ spritesheet }];
            for (const source of sources) {
                this.clips.set(keyOf(source), {
                    source,
                    frames: await getAnimatedSpriteFrames(source),
                });
            }
        }
        this.clipKey = undefined;
        if (this.visualState && !this.destroyed) {
            this.updateAnimation(this.visualState);
        }
    }

    /** The names of the animations to look for, from the favourite one. */
    protected animationNames({ isMoving, movementId, facing }: VisualState): string[] {
        return isMoving
            ? [`${movementId}_${facing}`, `walk_${facing}`, facing, `${movementId}`, "walk"]
            : [`idle_${facing}`, "idle"];
    }

    private findClip(spritesheet: string | undefined, names: string[]) {
        return spritesheet
            ? names
                  .map((animation) => keyOf({ spritesheet, animation }))
                  .concat(keyOf({ spritesheet }))
                  .find((key) => this.clips.has(key))
            : undefined;
    }

    private updateAnimation(state: VisualState) {
        const { defaultSpritesheet, idleSpritesheet } = this;
        const names = this.animationNames(state);
        let key: string | undefined;
        let isStill = false;
        if (state.isMoving) {
            key = this.findClip(defaultSpritesheet, names);
        } else {
            key =
                this.findClip(idleSpritesheet, [...names, state.facing]) ??
                names
                    .map((animation) => keyOf({ spritesheet: defaultSpritesheet, animation }))
                    .find((name) => this.clips.has(name));
            if (!key) {
                isStill = true;
                key = this.findClip(
                    defaultSpritesheet,
                    this.animationNames({ ...state, isMoving: true, movementId: "walk" }),
                );
            }
        }
        this.animationSpeed = state.isMoving
            ? (state.speed * FRAMES_PER_PIXEL) / TICKS_PER_SECOND
            : this.idleAnimationSpeed;
        const clip = key === undefined ? undefined : this.clips.get(key);
        const playKey = `${key}:${isStill}`;
        if (!clip || playKey === this.clipKey) {
            return;
        }
        this.clipKey = playKey;
        this.source = clip.source;
        this.textures = clip.frames;
        if (isStill) {
            this.gotoAndStop(0);
        } else {
            this.gotoAndPlay(0);
        }
    }

    onVisualUpdate(state: VisualState, changes: VisualChanges): void {
        this.visualState = state;
        this.x = state.x;
        this.y = state.y;
        if (changes.isPresent !== undefined) {
            this.visible = state.isPresent;
        }
        this.updateAnimation(state);
    }

    override get memory(): CharacterAnimatedSpriteMemory {
        const { characterId, defaultSpritesheet, idleSpritesheet, idleAnimationSpeed } = this;
        return {
            ...super.memory,
            characterId,
            defaultSpritesheet,
            idleSpritesheet,
            idleAnimationSpeed,
            rpgDepth: this.rpgDepth,
            visualUpdateCallback: RegisteredEvents.keys().find(
                (name) => RegisteredEvents.get(name) === (this.visualUpdateCallback as unknown),
            ),
        };
    }
    override async setMemory(memory: CharacterAnimatedSpriteMemory): Promise<void> {
        this.characterId = memory.characterId ?? this.characterId;
        this.defaultSpritesheet = memory.defaultSpritesheet ?? this.defaultSpritesheet;
        this.idleSpritesheet = memory.idleSpritesheet;
        this.idleAnimationSpeed = memory.idleAnimationSpeed ?? this.idleAnimationSpeed;
        this.rpgDepth = memory.rpgDepth;
        const name = memory.visualUpdateCallback;
        if (name && RegisteredEvents.has(name)) {
            this.visualUpdateCallback = RegisteredEvents.get(name) as unknown as OnVisualUpdate;
        }
        // The scale is enough: the size would be applied before the image is loaded.
        await super.setMemory({ ...memory, width: undefined, height: undefined } as typeof memory);
        if (this.visualState) {
            this.updateAnimation(this.visualState);
        }
    }
}

function keyOf({ spritesheet, animation }: AnimatedSpriteSource) {
    return `${spritesheet}#${animation ?? ""}`;
}
