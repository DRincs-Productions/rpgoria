import { navigator, timeTracker } from "@drincs/nqtr";
import { camera, type InteractionTarget, type MovementMode, movement, rpgoria } from "@drincs/rpgoria";
import { useEffect, useState } from "react";
import { advanceTime, hasSave, load, save } from "./scene";
import { TRANSITIONS, transition } from "./transitions";
import { CHARACTERS } from "./world";

interface Props {
    mode: MovementMode;
    /** Receive the messages of the game. */
    subscribe: (listener: (message: string) => void) => () => void;
}

function describe(target: InteractionTarget | undefined) {
    if (!target) {
        return "Nothing in front of you";
    }
    return target.kind === "character" ? `Talk to ${target.characterId}` : target.activity.id;
}

export default function App({ mode, subscribe }: Props) {
    const [, refresh] = useState(0);
    const [messages, setMessages] = useState<{ id: number; text: string }[]>([]);
    const [isLocked, setIsLocked] = useState(false);

    useEffect(() => {
        const timer = setInterval(() => refresh((n) => n + 1), 100);
        return () => clearInterval(timer);
    }, []);
    useEffect(() => {
        let id = 0;
        return subscribe((text) => setMessages((old) => [{ id: id++, text }, ...old].slice(0, 6)));
    }, [subscribe]);

    const toggleLock = () => {
        isLocked ? movement.unlock() : movement.lock();
        setIsLocked(!isLocked);
    };
    const otherRoom = (id: string) =>
        rpgoria.characters.getState(id)?.roomId === "house" ? "village" : "house";
    const teleport = (id: string) => {
        const roomId = otherRoom(id);
        const [x, y] = roomId === "house" ? [9, 7] : [8, 7];
        void movement.teleport(id, { roomId, x, y, unit: "cell" });
    };

    return (
        <aside className="panel">
            <h1>RPGoria playground</h1>
            <p>
                Arrows or WASD to walk, Shift to run, Space to talk. Click to go somewhere, or on a
                character to talk to it.
            </p>
            <p className="hint">{describe(rpgoria.interaction.find())}</p>

            <h2>Movement</h2>
            {(["grid", "free"] as const).map((item) => (
                <button
                    key={item}
                    type="button"
                    disabled={item === mode}
                    onClick={() => {
                        location.search = `?mode=${item}`;
                    }}
                >
                    {item}
                </button>
            ))}
            <button type="button" onClick={toggleLock}>
                {isLocked ? "Unlock" : "Lock"}
            </button>

            <h2>
                {navigator.currentRoomId}, day {timeTracker.currentDate}, {timeTracker.currentTime}
                :00
            </h2>
            <p>Emma is outside from 8 to 12, then at home until 20.</p>
            <button type="button" onClick={() => advanceTime(1)}>
                +1 hour
            </button>
            <button type="button" onClick={() => advanceTime(4)}>
                +4 hours
            </button>

            <h2>Characters</h2>
            <table>
                <tbody>
                    {CHARACTERS.map((id) => {
                        const state = rpgoria.characters.getState(id);
                        const place = state?.cell && ` ${state.cell.x},${state.cell.y}`;
                        return (
                            <tr key={id}>
                                <td>{id}</td>
                                <td>
                                    {state?.roomId ?? "away"}
                                    {place}
                                </td>
                                <td>{state?.isMoving ? state.movementId : "still"}</td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>

            <h2>Teleport to the other room</h2>
            {CHARACTERS.map((id) => (
                <button key={id} type="button" onClick={() => teleport(id)}>
                    {id}
                </button>
            ))}
            <button type="button" onClick={() => rpgoria.routine.continue("emma")}>
                Resume Emma's route
            </button>

            <h2>Behaviors</h2>
            <button type="button" onClick={() => rpgoria.behavior.follow("emma", "mc", { movement: "run" })}>
                Emma chases you
            </button>
            <button type="button" onClick={() => rpgoria.behavior.follow("liam", "mc", { betweenRooms: true })}>
                Liam follows you
            </button>
            <button type="button" onClick={() => rpgoria.behavior.stop("liam")}>
                Liam goes back
            </button>

            <h2>Camera</h2>
            {CHARACTERS.map((id) => (
                <button
                    key={id}
                    type="button"
                    disabled={camera.target === id}
                    onClick={() => camera.follow(id)}
                >
                    {id}
                </button>
            ))}
            {[1, 2].map((zoom) => (
                <button
                    key={zoom}
                    type="button"
                    disabled={camera.zoom === zoom}
                    onClick={() => {
                        camera.zoom = zoom;
                    }}
                >
                    x{zoom}
                </button>
            ))}

            <h2>Room transition</h2>
            {TRANSITIONS.map((name) => (
                <button
                    key={name}
                    type="button"
                    disabled={transition.current === name}
                    onClick={() => {
                        transition.current = name;
                    }}
                >
                    {name}
                </button>
            ))}

            <h2>Save</h2>
            <button type="button" onClick={save}>
                Save
            </button>
            <button type="button" disabled={!hasSave()} onClick={load}>
                Load
            </button>

            <h2>Events</h2>
            <ol>
                {messages.map(({ id, text }) => (
                    <li key={id}>{text}</li>
                ))}
            </ol>
        </aside>
    );
}
