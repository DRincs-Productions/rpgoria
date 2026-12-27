import type { RoomIdType } from "@drincs/nqtr/registries";
import { canvas } from "@drincs/pixi-vn";
import { camera, rpgoria } from "@drincs/rpgoria";

/** The effects between two rooms are up to the game: RPGoria only waits for them. */
export const TRANSITIONS = ["fade", "iris", "slide", "none"] as const;
export const transition = { current: "fade" as (typeof TRANSITIONS)[number] };

const animate = (keyframes: Keyframe[], duration = 350) => {
    const curtain = document.getElementById("curtain") as HTMLElement;
    return curtain.animate(keyframes, { duration, easing: "ease-in-out", fill: "forwards" })
        .finished;
};

/** A circle around the player that closes and opens. */
function iris(isOpening: boolean) {
    const position = rpgoria.characters.getState("mc")?.position ?? { x: 0, y: 0 };
    const { x, y } = camera.toScreen(position);
    const view = canvas.app.canvas.getBoundingClientRect();
    const curtain = document.getElementById("curtain") as HTMLElement;
    const box = curtain.getBoundingClientRect();
    const left = view.left - box.left + (x / canvas.width) * view.width;
    const top = view.top - box.top + (y / canvas.height) * view.height;
    const from = isOpening ? 0 : 1;
    const start = performance.now();
    curtain.getAnimations().forEach((animation) => {
        animation.cancel();
    });
    curtain.style.opacity = "1";
    return new Promise<void>((resolve) => {
        const draw = () => {
            const progress = Math.min(1, (performance.now() - start) / 450);
            const radius = Math.abs(from - progress) * Math.hypot(box.width, box.height);
            curtain.style.background = `radial-gradient(circle at ${left}px ${top}px, transparent ${radius}px, #0d0c14 ${radius + 1}px)`;
            if (progress < 1) {
                requestAnimationFrame(draw);
                return;
            }
            if (isOpening) {
                curtain.style.opacity = "";
                curtain.style.background = "";
            }
            resolve();
        };
        draw();
    });
}

const EFFECTS = {
    fade: {
        onLeave: () => animate([{ opacity: 0 }, { opacity: 1 }]),
        onEnter: () => animate([{ opacity: 1 }, { opacity: 0 }]),
    },
    iris: { onLeave: () => iris(false), onEnter: () => iris(true) },
    slide: {
        onLeave: () =>
            animate([
                { opacity: 1, transform: "translateX(-100%)" },
                { opacity: 1, transform: "none" },
            ]),
        onEnter: () =>
            animate([
                { opacity: 1, transform: "none" },
                { opacity: 1, transform: "translateX(100%)" },
            ]),
    },
    none: {},
};

export function goTo(roomId: RoomIdType) {
    return rpgoria.changeRoom(roomId, EFFECTS[transition.current]);
}
