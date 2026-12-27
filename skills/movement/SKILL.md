---

name: rpgoria-movement
description: Use when moving characters with @drincs/rpgoria - buttons, setDirection, moveTo, click to move, teleport, lock during dialogues, talking to NPCs, doors and signs with RpgActivity, NPC routes with RpgCommitment, NPCs that follow, chase or wander, encounters and other movement events.
---

# RPGoria: movement

The same functions work for the player and the NPCs. A new command replaces the previous one of that character.

```ts
const controls = movement.createControls("mc");
controls.press("up"); // on keydown
controls.release("up"); // on keyup
controls.setRunning(true);
controls.releaseAll(); // on blur

movement.setDirection("mc", "left", { movement: "run" }); // or a vector, or "stop"
const { status } = await movement.moveTo("emma", { x: 9, y: 4, unit: "cell" });
await movement.approach("mc", "emma"); // near her, even if she walks
await movement.teleport("mc", { roomId: "house", x: 9, y: 7, unit: "cell", facing: "up" });
movement.face("emma", "left");
movement.lock(); // during a dialogue
movement.unlock();
```

- `moveTo` never throws: check `reached`, `reached_nearest`, `unreachable`, `cancelled`. It works only in the
  current room.
- The library has no key bindings: the game listens to the keyboard, the gamepad or the touch.
- `moveTo(id, position, { marker })`: `marker` is a component, hidden, in a layer with `saved: false`. It is shown at
  the point that will be reached and hidden at the end.
- Click: `const point = camera.toMap(event.getLocalPosition(stage))`, then
  `rpgoria.characters.getAt({ ...point, unit: "pixel" })` to know if there is a character, and `approach` or `moveTo`.
- `setDirection(id, "stop")` does not stop a `moveTo`: use `cancelMoveTo`.
- `teleport` results: `reached`, `reached_nearest`, `unchanged`, `unreachable`, `cancelled`, `failed`.
- An NPC teleported to another room goes back to its routine after one `defaultTimeSpent`. Pass
  `{ schedule: {} }` to keep it there.

## Interaction

```ts
const target = rpgoria.interaction.start(); // on the action button
if (target?.kind === "character") {
    movement.lock("mc");
    await target.commitment?.run(props); // the onRun of the NQTR commitment
    movement.unlock("mc");
    rpgoria.interaction.end(target.characterId);
} else {
    await target?.activity.run(props);
}
```

`start` only stops the NPC and turns it: always call `end`, or it stays still, also after a load. `find` is the same
without effects, for a hint on the screen. `hold(npcId)` works at any distance.

## Doors, signs and zones

They are NQTR activities with a place. NQTR decides when they are available; the game runs them.

```ts
const door = new RpgActivity("enter_house", () => rpgoria.changeRoom("house"), {
    rpg: { x: 6, y: 4, unit: "cell" }, // width, height, trigger: "enter" | "interact"
});
RegisteredActivities.add(door); // and in the `activities` of the room
addMovementHandler({
    event: "activityEntered",
    handler: ({ activity }) => void activity.run(props),
});
```

Those with `trigger: "interact"` are found by `rpgoria.interaction`. An area is not entered when the player appears in
it. NQTR commitments with `executionType: "automatic"` start with the room, not in a point: use
`navigator.currentRoom.automaticFunctions`.

## NPC routines

```ts
const emmaWalk = new RpgCommitment("emma_walk", "emma", {
    timeSlot: { from: 8, to: 12 },
    rpg: {
        spawn: { x: 6, y: 5, unit: "cell" },
        position: { x: 15, y: 6, unit: "cell" },
        path: [{ x: 6, y: 9, unit: "cell", wait: 2, facing: "up" }],
        loop: true,
    },
});
```

Register it in `RegisteredCommitments` and in the `routine` of its room. Time and room changes are detected
automatically.

A command of the game suspends the route of an NPC. Call `rpgoria.routine.continue(id)` to resume it, or
`rpgoria.routine.refresh()` to realign everyone (also needed after moving the time back, or after changing the
priority of a commitment).

`wander: true`, or `{ radius, pause }`, in `rpg`: at the end of the route the NPC walks around freely.

## Behaviors

```ts
rpgoria.behavior.follow("liam", "mc", { betweenRooms: true }); // a companion
rpgoria.behavior.follow("guard", "mc", { movement: "run" }); // a chase: stop it on `targetReached`
rpgoria.behavior.wander("cat", { radius: 3 });
rpgoria.behavior.stop("guard"); // then rpgoria.routine.continue("guard")
```

They are saved. A command has the precedence, then the behavior continues. A new NQTR activity ends it, except with
`betweenRooms`. The followed character can walk through its follower. `movement` is the id of a model.

## Events

```ts
addMovementHandler({
    event: "characterEncounter",
    actor: "player",
    handler: ({ otherId }) => (otherId === "ghost" ? { block: false } : undefined),
});
```

Others: `activityEntered`, `targetReached`, `positionChanged`, `movementStart`, `movementEnd`, `facingChanged`, `movementBlocked`, `moveToCompleted`, `teleported`.
Handlers are synchronous and are not saved.
