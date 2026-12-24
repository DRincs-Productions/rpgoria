# RPGoria

Move the player and the NPCs in the RPGs made with [Pixi’VN](https://pixi-vn.com) and NQTR.

- On a **grid**, as in the classic RPGs, or **freely**.
- Keyboard, click to move, teleports, collisions and paths around the obstacles.
- NPCs that follow the NQTR **routines**, also while the player is elsewhere.
- Maps written by hand or made with **Tiled**.
- Characters drawn in front of and behind the objects.
- Everything is in the Pixi’VN **saves**.

```bash
npm install @drincs/rpgoria @drincs/nqtr @drincs/pixi-vn
```

```ts
await rpgoria.init({ player: "mc", movement: { mode: "grid", cellSize: 16 } });

rpgoria.maps.register("village", {
    columns: 6,
    rows: 4,
    blocked: ["######", "#....#", "#..#.#", "######"],
});
RegisteredCharacterMapElements.add(
    new CharacterMapStoredClass("mc", { position: { x: 1, y: 1, unit: "cell" } }),
);

const people = rpgoria.layers.create("people", {
    type: "characters",
    onCharacterRemove: removeCharacterView,
});
people.addChild(new CharacterAnimatedSprite({ characterId: "mc", defaultSpritesheet: "mc" }));

movement.bindKeyboard("mc");
await movement.moveTo("mc", { x: 4, y: 2, unit: "cell" });
```

For the games where the characters walk only left and right, use Scrolloria.

## Development

```bash
bun install
bun run test
bun run build
bun run playground:dev # a village, a house and an NPC with a routine
```

The images of the playground are original: `python scripts/generate-assets.py playground/public/assets rpg`
draws them again (it needs Pillow).
