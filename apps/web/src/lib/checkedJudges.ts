/** Marks of other judges this person has checked, so that the page knows later whom they can rely on. Marks are public. */
const KEY = "purse.checked-judges.v1";

function kept(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? list.filter((m): m is string => typeof m === "string") : [];
  } catch {
    return [];
  }
}

export const wasChecked = (mark: string): boolean => kept().includes(mark);

export function rememberChecked(mark: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([mark, ...kept().filter((m) => m !== mark)].slice(0, 50)));
  } catch {
    // Then the page asks again.
  }
}
