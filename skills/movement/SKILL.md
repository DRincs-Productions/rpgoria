---

name: rpgoria-movement
description: Use when moving characters with @drincs/rpgoria - keyboard, setDirection, moveTo, teleport, lock during dialogues, NPC routes with RpgCommitment, suspended routes, doors, encounters and other movement events.
---

# RPGoria: movement

The same functions work for the player and the NPCs. A new command replaces the previous one of that character.

```ts
const release = movement.bindKeyboard("mc"); // arrows, WASD, Shift to run
movement.setDirection("mc", "left", { movement: "run" }); // or a vector, or "stop"
const { status } = await movement.moveTo("emma", { x: 9, y: 4, unit: "cell" });
await movement.teleport("mc", { roomId: "house", x: 9, y: 7, unit: "cell", facing: "up" });
movement.face("emma", "left");
movement.lock(); // during a dialogue
movement.unlock();
```

- `moveTo` never throws: check `reached`, `reached_nearest`, `unreachable`, `cancelled`. It works only in the
  current room.
- `setDirection(id, "stop")` does not stop a `moveTo`: use `cancelMoveTo`.
- `teleport` results: `reached`, `reached_nearest`, `unchanged`, `unreachable`, `cancelled`, `failed`.
- An NPC teleported to another room goes back to its routine after one `defaultTimeSpent`. Pass
  `{ schedule: {} }` to keep it there.

## NPC routines

```ts
const emmaWalk = new RpgCommitment("emma_walk", "emma", {
    timeSlot: { from: 8, to: 12 },
    rpg: {
        spawn: { x: 6, y: 5, unit: "cell" },
        position: { x: 15, y: 6, unit: "cell" },
        path: [{ x: 6, y: 9, unit: "cell", wait: 2 }],
        loop: true,
    },
});
```

Register it in `RegisteredCommitments` and in the `routine` of its room. Time and room changes are detected
automatically.

A command of the game suspends the route of an NPC. Call `rpgoria.routine.continue(id)` to resume it, or
`rpgoria.routine.refresh()` to realign everyone (also needed after moving the time back, or after changing the
priority of a commitment).

## Events

```ts
addMovementHandler({
    event: "positionChanged",
    actor: "player",
    handler: ({ toCell }) => {
        if (toCell.x === 6 && toCell.y === 4) navigator.currentRoom = "house";
    },
});
addMovementHandler({
    event: "characterEncounter",
    actor: "player",
    handler: ({ otherId }) => (otherId === "ghost" ? { block: false } : undefined),
});
```

Others: `movementStart`, `movementEnd`, `facingChanged`, `movementBlocked`, `moveToCompleted`, `teleported`.
Handlers are synchronous and are not saved.
