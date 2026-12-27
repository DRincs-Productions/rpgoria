/** A minimal dialogue box: a real game would use the narration of Pixi'VN. */
let close: (() => void) | undefined;

export function talk(name: string, text: string): Promise<void> {
    const box = document.getElementById("dialogue") as HTMLElement;
    close?.();
    box.textContent = `${name}\n${text}`;
    box.hidden = false;
    return new Promise((resolve) => {
        close = () => {
            close = undefined;
            box.hidden = true;
            resolve();
        };
    });
}

/** Returns `false` if there was nothing to close. */
export function closeDialogue(): boolean {
    const isOpen = close !== undefined;
    close?.();
    return isOpen;
}
