import { useSyncExternalStore } from "react";
import { connectWallet, describeWalletError, listWallets, type WalletChoice } from "../lib/wallet";

interface WalletState {
  /** The connected organizer. Kept in memory only, never stored. */
  address: string | null;
  busy: boolean;
  error: string | null;
  /** The list on screen while someone chooses, and what to do with their answer (null: closed). */
  choosing: { wallets: WalletChoice[]; choose: (id: string | null) => void } | null;
}

let state: WalletState = { address: null, busy: false, error: null, choosing: null };
let connecting: Promise<string | null> | null = null;
const listeners = new Set<() => void>();

function set(change: Partial<WalletState>) {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
}

async function chooseAndConnect(): Promise<string | null> {
  const opener = document.activeElement;
  set({ busy: true, error: null });
  try {
    const wallets = await listWallets();
    const id = await new Promise<string | null>((choose) => set({ choosing: { wallets, choose } }));
    set({ choosing: null });
    if (id === null) throw new Error("closed");
    const { address } = await connectWallet(id);
    set({ address });
    return address;
  } catch (e) {
    set({ error: describeWalletError(e) });
    return null;
  } finally {
    set({ busy: false, choosing: null });
    // The button was disabled meanwhile, which drops the keyboard's place on the page.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    });
  }
}

/** Let the organizer pick a wallet. Asking again while the list is open waits for the same answer. */
export function connect(): Promise<string | null> {
  connecting ??= chooseAndConnect().finally(() => {
    connecting = null;
  });
  return connecting;
}

export function useWallet(): WalletState & { connect: () => Promise<string | null> } {
  const snapshot = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
  return { ...snapshot, connect };
}
