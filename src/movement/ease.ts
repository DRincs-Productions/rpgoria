import type { Ease } from "@/types";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Apply an ease to a progress (0-1). The result is limited to 0-1 too. */
export function applyEase(ease: Ease | undefined, progress: number): number {
    if (!ease) {
        return clamp(progress);
    }
    if (typeof ease === "function") {
        return clamp(ease(progress));
    }
    const [x1, y1, x2, y2] = ease;
    const curve = (a: number, b: number, t: number) =>
        3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
    // x grows with t, so the t of a given x can be found by bisection.
    let low = 0;
    let high = 1;
    for (let i = 0; i < 20; i++) {
        const middle = (low + high) / 2;
        if (curve(x1, x2, middle) < progress) {
            low = middle;
        } else {
            high = middle;
        }
    }
    return progress >= 1 ? 1 : clamp(curve(y1, y2, (low + high) / 2));
}
