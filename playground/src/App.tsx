import { navigator, timeTracker } from "@drincs/nqtr";
import { type MovementMode, movement, rpgoria } from "@drincs/rpgoria";
import { useEffect, useState } from "react";
import { advanceTime, hasSave, load, save } from "./scene";
import { CHARACTERS } from "./world";

interface Props {
    mode: MovementMode;
    /** Receive the messages of the game. */
    subscribe: (listener: (message: string) => void) => () => void;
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
            <p>Arrows or WASD to walk, Shift to run, click to go somewhere. Enter the red house.</p>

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
