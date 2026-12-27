import { navigator, timeTracker } from "@drincs/nqtr";
import { Game } from "@drincs/pixi-vn";
import { createRoot } from "react-dom/client";
import App from "./App";
import { createScene, startGame } from "./scene";
import { initRpgoria, registerWorld } from "./world";

const mode = new URLSearchParams(location.search).get("mode") === "free" ? "free" : "grid";
const game = document.getElementById("game");
const root = document.getElementById("root");
if (!game || !root) {
    throw new Error("The page has no #game or #root element");
}

const listeners = new Set<(message: string) => void>();
const subscribe = (listener: (message: string) => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

await Game.init(game, {
    width: 320,
    height: 192,
    // The page has a side panel, so the size on the screen is set in style.css.
    resizeMode: "none",
    antialias: false,
    // Pixel art: without it, the characters are blurred between two pixels.
    roundPixels: true,
    backgroundColor: "#1b1a26",
});
registerWorld();
timeTracker.currentTime = 8;
navigator.currentRoom = "village";
await initRpgoria(mode);
await createScene();
startGame((message) => {
    for (const listener of listeners) {
        listener(message);
    }
});
createRoot(root).render(<App mode={mode} subscribe={subscribe} />);
