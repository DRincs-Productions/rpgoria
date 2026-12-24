import {
    LocationBaseModel,
    MapBaseModel,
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
    RpgCommitment,
    rpgoria,
} from "@drincs/rpgoria";
import { loadTiledMap } from "@drincs/rpgoria/tiled";

const cell = (x: number, y: number) => ({ x, y, unit: "cell" }) as const;

export const CHARACTERS = ["mc", "emma", "liam"];
/** The cells of the trunks, which are drawn above the village map. */
export const TREES = [cell(2, 5), cell(12, 4), cell(13, 8), cell(4, 9)];

/** What exists in the game: it must be registered before loading a save. */
export function registerWorld() {
    for (const id of [...CHARACTERS, "tree"]) {
        const extension = id === "tree" ? "png" : "json";
        Assets.add({ alias: id, src: `/assets/${id}.${extension}` });
    }
    Assets.add({ alias: "village-map", src: "/assets/village.json" });
    Assets.add({ alias: "house-map", src: "/assets/house.json" });

    timeTracker.initialize({ dayStartTime: 0, dayEndTime: 24, defaultTimeSpent: 1 });
    RegisteredCharacters.add(
        new CharacterBaseModel("mc", { name: "Alex" }),
        new CharacterBaseModel("emma", { name: "Emma" }),
        new CharacterBaseModel("liam", { name: "Liam" }),
    );

    // Emma walks around the pond path, then she goes home.
    const emmaWalk = new RpgCommitment("emma_walk", "emma", {
        timeSlot: { from: 8, to: 12 },
        rpg: {
            spawn: cell(6, 5),
            position: cell(15, 6),
            path: [{ ...cell(15, 9), wait: 1 }, cell(6, 9), { ...cell(6, 6), wait: 1 }],
            loop: true,
        },
    });
    const emmaHome = new RpgCommitment("emma_home", "emma", {
        timeSlot: { from: 12, to: 20 },
        rpg: { spawn: cell(9, 8), position: cell(12, 4), facing: "up" },
    });
    // Liam doesn't move, and he blocks the path on the east side of the village.
    const liamStill = new RpgCommitment("liam_still", "liam", {
        rpg: { position: cell(10, 6), facing: "down" },
    });
    RegisteredCommitments.add(emmaWalk, emmaHome, liamStill);

    const world = new MapBaseModel("world", { name: "World" });
    const town = new LocationBaseModel("town", world, { name: "Town" });
    RegisteredMaps.add(world);
    RegisteredLocations.add(town);
    RegisteredRooms.add(
        new RoomBaseModel("village", town, { name: "Village", routine: [emmaWalk, liamStill] }),
        new RoomBaseModel("house", town, { name: "House", routine: [emmaHome] }),
    );

    rpgoria.maps.register("village", async () => {
        const map = await loadTiledMap("village-map");
        const blocked = Array.from(map.blocked as ArrayLike<number>);
        for (const { x, y } of TREES) {
            blocked[y * map.columns + x] = 1;
        }
        return { ...map, blocked };
    });
    rpgoria.maps.register("house", () => loadTiledMap("house-map"));

    RegisteredCharacterMapElements.add(
        new CharacterMapStoredClass("mc", { position: cell(8, 7) }),
        new CharacterMapStoredClass("emma", { movement: { id: "walk", speed: 40 } }),
        new CharacterMapStoredClass("liam"),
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
