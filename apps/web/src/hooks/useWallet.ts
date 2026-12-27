import { useSyncExternalStore } from "react";
import { connectWallet, describeWalletError, listWallets, type WalletChoice } from "../lib/wallet";

interface WalletState {
  /** The connected organizer. Kept in memory only, never stored. */
  address: string | null;
  busy: boolean;
  error: string | null;
  /** What the dialog shows: the list, or the wallet it is waiting for. */
  dialog: { step: "choose"; wallets: WalletChoice[]; choose: (wallet: WalletChoice | null) => void } | { step: "wait"; name: string; cancel: () => void } | null;
}

let state: WalletState = { address: null, busy: false, error: null, dialog: null };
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
    const wallet = await new Promise<WalletChoice | null>((choose) => set({ dialog: { step: "choose", wallets, choose } }));
    if (wallet === null) throw new Error("closed");
    const cancelled = new Promise<never>((_, reject) => set({ dialog: { step: "wait", name: wallet.name, cancel: () => reject(new Error("closed")) } }));
    const { address } = await connectWallet(wallet.id, cancelled);
    set({ address });
    return address;
  } catch (e) {
    set({ error: describeWalletError(e) });
    return null;
  } finally {
    set({ busy: false, dialog: null });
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
