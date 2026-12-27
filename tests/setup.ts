import {
    CommitmentBaseModel,
    LocationBaseModel,
    MapBaseModel,
    RegisteredCommitments,
    RegisteredLocations,
    RegisteredMaps,
    RegisteredRooms,
    RoomBaseModel,
} from "@drincs/nqtr";
import { CharacterBaseModel, Game, RegisteredCharacters } from "@drincs/pixi-vn";
import { RpgCommitment } from "../src";

Game.init();

RegisteredCharacters.add(
    ...["mc", "emma", "liam", "ghost"].map((id) => new CharacterBaseModel(id, { name: id })),
);
const world = new MapBaseModel("world", { name: "world" });
RegisteredMaps.add(world);
const town = new LocationBaseModel("town", world, { name: "town" });
RegisteredLocations.add(town);

const cell = (x: number, y: number) => ({ x, y, unit: "cell" }) as const;

/** 8-12 still in the village, 12-16 walks in the village, 16-20 in the house, then nothing. */
const emmaMorning = new RpgCommitment("emma_morning", "emma", {
    timeSlot: { from: 8, to: 12 },
    rpg: { position: cell(5, 1), facing: "left" },
});
const emmaWalk = new RpgCommitment("emma_walk", "emma", {
    timeSlot: { from: 12, to: 16 },
    rpg: { position: cell(1, 5), path: [cell(8, 5)], loop: true },
});
const emmaHome = new RpgCommitment("emma_home", "emma", {
    timeSlot: { from: 16, to: 20 },
    rpg: { spawn: cell(0, 0), position: cell(4, 0) },
});
const liamStill = new RpgCommitment("liam_still", "liam", { rpg: { position: cell(3, 3) } });
const ghostNowhere = new CommitmentBaseModel("ghost_nowhere", "ghost", {});
RegisteredCommitments.add(emmaMorning, emmaWalk, emmaHome, liamStill, ghostNowhere);
RegisteredRooms.add(
    new RoomBaseModel("village", town, {
        name: "village",
        routine: [emmaMorning, emmaWalk, liamStill, ghostNowhere],
    }),
    new RoomBaseModel("house", town, { name: "house", routine: [emmaHome] }),
);
