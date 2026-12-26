import {
    LocationBaseModel,
    MapBaseModel,
    RegisteredActivities,
    RegisteredCommitments,
    RegisteredLocations,
    RegisteredMaps,
    RegisteredRooms,
    RoomBaseModel,
    timeTracker,
} from "@drincs/nqtr";
import { Assets, CharacterBaseModel, RegisteredCharacters } from "@drincs/pixi-vn";
import {
    CharacterMapStoredClass,
    type MovementMode,
    RegisteredCharacterMapElements,
    RpgActivity,
    RpgCommitment,
    rpgoria,
} from "@drincs/rpgoria";
import { loadTiledMap } from "@drincs/rpgoria/tiled";
import { talk } from "./dialogue";
import { goTo } from "./transitions";

const cell = (x: number, y: number) => ({ x, y, unit: "cell" }) as const;

export const CHARACTERS = ["mc", "emma", "liam", "nora"];
/** The cells of the trunks, which are drawn above the village map. */
export const TREES = [
    ...[cell(2, 5), cell(12, 4), cell(13, 8), cell(4, 9), cell(26, 3), cell(31, 5), cell(36, 4)],
    ...[cell(3, 14), cell(6, 18), cell(13, 22), cell(24, 22), cell(35, 13), cell(37, 19)],
];
export const SIGN = cell(8, 7);
const IMAGES = ["tree", "sign", "marker"];

/** What exists in the game: it must be registered before loading a save. */
export function registerWorld() {
    for (const id of [...CHARACTERS, ...IMAGES]) {
        const extension = IMAGES.includes(id) ? "png" : "json";
        Assets.add({ alias: id, src: `/assets/${id}.${extension}` });
    }
    Assets.add({ alias: "village-map", src: "/assets/village.json" });
    Assets.add({ alias: "house-map", src: "/assets/house.json" });

    timeTracker.initialize({ dayStartTime: 0, dayEndTime: 24, defaultTimeSpent: 1 });
    RegisteredCharacters.add(
        new CharacterBaseModel("mc", { name: "Alex" }),
        new CharacterBaseModel("emma", { name: "Emma" }),
        new CharacterBaseModel("liam", { name: "Liam" }),
        new CharacterBaseModel("nora", { name: "Nora" }),
    );

    // Emma walks around the pond path, then she goes home.
    const emmaWalk = new RpgCommitment("emma_walk", "emma", {
        timeSlot: { from: 8, to: 12 },
        onRun: () => talk("Emma", "I walk here every morning. At 12 I go home."),
        rpg: {
            spawn: cell(6, 5),
            position: cell(15, 6),
            path: [{ ...cell(15, 9), wait: 1 }, cell(6, 9), { ...cell(6, 6), wait: 1 }],
            loop: true,
        },
    });
    const emmaHome = new RpgCommitment("emma_home", "emma", {
        timeSlot: { from: 12, to: 20 },
        onRun: () => talk("Emma", "Welcome to my house!"),
        rpg: { spawn: cell(9, 8), position: cell(12, 4), facing: "up" },
    });
    // Liam doesn't move, and he blocks the path on the east side of the village.
    const liamStill = new RpgCommitment("liam_still", "liam", {
        onRun: async () => {
            await talk("Liam", "Let's explore together! Talk to me again when you are tired.");
            rpgoria.behavior.follow("liam", "mc", { betweenRooms: true });
        },
        rpg: { position: cell(10, 6), facing: "down" },
    });
    // Nora walks around freely in the garden.
    const noraGarden = new RpgCommitment("nora_garden", "nora", {
        onRun: () => talk("Nora", "I lost my keys somewhere in this garden..."),
        rpg: { position: cell(28, 14), wander: { radius: 4, pause: [0.5, 2] } },
    });
    RegisteredCommitments.add(emmaWalk, emmaHome, liamStill, noraGarden);

    // NQTR knows which activities each room has, and when. Here they also have a place.
    const enterHouse = new RpgActivity("enter_house", () => goTo("house"), {
        rpg: cell(6, 4),
    });
    const leaveHouse = new RpgActivity("leave_house", () => goTo("village"), {
        rpg: cell(9, 9),
    });
    const readSign = new RpgActivity(
        "read_sign",
        () => talk("Sign", "North: Emma's house. East: the garden."),
        { rpg: { ...SIGN, trigger: "interact" } },
    );
    RegisteredActivities.add(enterHouse, leaveHouse, readSign);

    const world = new MapBaseModel("world", { name: "World" });
    const town = new LocationBaseModel("town", world, { name: "Town" });
    RegisteredMaps.add(world);
    RegisteredLocations.add(town);
    RegisteredRooms.add(
        new RoomBaseModel("village", town, {
            name: "Village",
            routine: [emmaWalk, liamStill, noraGarden],
            activities: [enterHouse, readSign],
        }),
        new RoomBaseModel("house", town, {
            name: "House",
            routine: [emmaHome],
            activities: [leaveHouse],
        }),
    );

    rpgoria.maps.register("village", async () => {
        const map = await loadTiledMap("village-map");
        const blocked = Array.from(map.blocked as ArrayLike<number>);
        for (const { x, y } of [...TREES, SIGN]) {
            blocked[y * map.columns + x] = 1;
        }
        return { ...map, blocked };
    });
    rpgoria.maps.register("house", () => loadTiledMap("house-map"));

    RegisteredCharacterMapElements.add(
        new CharacterMapStoredClass("mc", { position: cell(8, 7) }),
        new CharacterMapStoredClass("emma", { movement: { id: "walk", speed: 40 } }),
        new CharacterMapStoredClass("liam"),
        new CharacterMapStoredClass("nora", { movement: { id: "walk", speed: 32 } }),
    );
}

export function initRpgoria(mode: MovementMode) {
    return rpgoria.init({
        player: "mc",
        movement: {
            mode,
            cellSize: 16,
            models: [
                { id: "walk", speed: 64 },
                { id: "run", speed: 112 },
            ],
        },
        routine: { secondsPerTimeUnit: 60 },
    });
}
