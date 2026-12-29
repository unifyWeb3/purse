/**
 * After an action the button that was pressed is often gone or off, and the keyboard's place with it.
 * Then the page's title takes it, because it says the new state.
 */
export function focusTitleIfLost(): void {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
  });
}
