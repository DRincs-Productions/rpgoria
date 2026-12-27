---

name: rpgoria
description: Entry point of @drincs/rpgoria, the library that moves the player and the NPCs in Pixi'VN + NQTR games seen from above. Use when installing it, setting up rooms, maps, characters, layers, Tiled maps camera, room transitions or saves, or when a character is not shown or is drawn in the wrong order.
---

# RPGoria: setup

Division of responsibilities: NQTR decides the room of a character, RPGoria its position inside the room, the game
what to draw. For commands, NPCs, interaction and events see the `rpgoria-movement` skill.

## Order of the setup

1. `await Game.init(element, options)`.
2. Register characters, NQTR rooms, commitments, maps and `RegisteredCharacterMapElements`.
3. Set `navigator.currentRoom` for a new game.
4. `await rpgoria.init({ player, movement: { mode: "grid" | "free", cellSize } })`.
5. `rpgoria.layers.create(...)` and add the sprites.
6. `addMovementHandler(...)`, and connect the buttons of the game to `movement.createControls(player)`.

Do steps 2, 4 and 6 before `Game.restoreGameState` too: definitions and handlers are not saved.

```ts
rpgoria.maps.register("village", {
    columns: 6,
    rows: 4,
    blocked: ["######", "#....#", "#..#.#", "######"], // # is a wall
    entrances: { default: { x: 1, y: 1, unit: "cell" }, house: { x: 4, y: 1, unit: "cell" } },
});
RegisteredCharacterMapElements.add(
    new CharacterMapStoredClass("mc", { position: { x: 1, y: 1, unit: "cell" } }),
    new CharacterMapStoredClass("emma"),
);
const people = rpgoria.layers.create("people", {
    type: "characters",
    onCharacterRemove: removeCharacterView,
});
people.addChild(new CharacterAnimatedSprite({ characterId: "mc", defaultSpritesheet: "mc" }));
```

## Tiled

```ts
import { loadTiledMap, TiledTileLayer } from "@drincs/rpgoria/tiled";
rpgoria.maps.register("village", () => loadTiledMap("village-map"));
ground.addChild(await TiledTileLayer.from("village-map", "ground"));
```

Walls have the boolean custom property `collides` (on a tile, a layer or an object). The Object Layer `entrances`
has an object for each previous room id, or `default`. Only orthogonal, fixed size, uncompressed JSON maps.

## Camera

It follows the player and moves the layers made with `rpgoria.layers.create`. A map smaller than the screen is
centered.

- `camera.follow(id)`; setting `camera.x` or `camera.y` stops following; `camera.zoom = 2` enlarges the layers.
- Smooth zoom: `camera.zoomBy(factor)`, `camera.zoomTo(value)`; limits: `camera: { minZoom, maxZoom }` in `rpgoria.init`.
- `parallax` in the options of a layer: 0 is still, 1 is the default.
- Convert the pointer with `camera.toMap(point)`, never with the raw position on the canvas.
- Don't set the position of these layers. For the HUD use the UI, or `canvas.layers.add`.

## Changing room

`navigator.currentRoom = "house"` is immediate. With effects:

```ts
await rpgoria.changeRoom("house", { onLeave: () => fadeOut(), onEnter: () => fadeIn() });
```

The effects are functions of the game that return a promise. The player is locked until the end. `position` and
`facing` replace the entrance.

## Rules that are easy to miss

- The sprites must be **direct children** of a layer with `type: "characters"`.
- The room of the player is always `navigator.currentRoomId`. Its `position` is used only the first time; then the
  `entrances` of the map are used.
- The `position` of an NPC is ignored: it comes from the `rpg` property of its commitment.
- Without `unit`, a position is in cells in grid mode and in pixels in free mode.
- Depth is `rpgDepth ?? y`. Use an anchor at the bottom of the images. Objects that can cover a character go in the
  same layer.
- Animations are found by name: `walk_left`, `idle_left`, `walk`, `idle`...
- The saves contain the characters and the camera, never the layers: create the layers when the game starts, before
  loading a save. A load doesn't touch their content.
- Pixel art: `antialias: false, roundPixels: true` in `Game.init`.

## Tests

With `movement.updateMode: "manual"`, call `movement.update(seconds)`: no canvas is needed.
