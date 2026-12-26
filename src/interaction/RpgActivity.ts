import {
    ActivityBaseModel,
    type ActivityInterface,
    type ActivityProps,
    type OnRunEvent,
} from "@drincs/nqtr";

/** Where an activity is, and how it starts. */
export interface ActivityPlacement {
    /** The top left corner of the area. */
    x: number;
    y: number;
    /** @default 1 with `unit: "cell"`; required with `unit: "pixel"` */
    width?: number;
    /** @default 1 with `unit: "cell"`; required with `unit: "pixel"` */
    height?: number;
    /** @default "cell" in grid mode, "pixel" in free mode */
    unit?: "pixel" | "cell";
    /**
     * - `"enter"`: when the player walks into the area, `activityEntered` is emitted (e.g. a door).
     * - `"interact"`: it is found by `rpgoria.interaction` when the player is in front of it (e.g.
     *   a sign).
     * @default "enter"
     */
    trigger?: "enter" | "interact";
}

/**
 * A NQTR activity with a place in the map. Add it to the `activities` of its room: NQTR decides when
 * it is available, RPGoria detects that the player has reached it, and your game runs it. Any other
 * activity class works too, if its instances have a `rpg` property.
 * @example
 * ```ts
 * const door = new RpgActivity("enter_house", () => rpgoria.changeRoom("house"), {
 *     rpg: { x: 6, y: 4, unit: "cell" },
 * });
 * RegisteredActivities.add(door);
 * RegisteredRooms.add(new RoomBaseModel("village", town, { name: "Village", activities: [door] }));
 *
 * addMovementHandler({
 *     event: "activityEntered",
 *     handler: ({ activity }) => void activity.run({}),
 * });
 * ```
 */
export class RpgActivity extends ActivityBaseModel {
    readonly rpg: ActivityPlacement;

    constructor(
        id: string,
        onRun: OnRunEvent<ActivityInterface>,
        props: ActivityProps & { rpg: ActivityPlacement },
    ) {
        super(id, onRun, props);
        this.rpg = props.rpg;
    }
}
