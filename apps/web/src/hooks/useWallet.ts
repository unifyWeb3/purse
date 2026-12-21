import { useSyncExternalStore } from "react";
import { connectWallet, describeWalletError } from "../lib/wallet";

// The organizer's connected wallet address lives in memory only (never persisted).
let address = null as string | null;
let busy = false;
let error = null as string | null;
const listeners = new Set<() => void>();
let snapshot = { address, busy, error };

function emit() {
  snapshot = { address, busy, error };
  listeners.forEach((l) => l());
}

export async function connect(): Promise<string | null> {
  busy = true;
  error = null;
  emit();
  try {
    const res = await connectWallet();
    address = res.address;
    return address;
  } catch (e) {
    error = describeWalletError(e, "connect");
    return null;
  } finally {
    busy = false;
    emit();
  }
}

export function useWallet(): { address: string | null; busy: boolean; error: string | null; connect: () => Promise<string | null> } {
  const snap = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snapshot,
  );
  return { ...snap, connect };
}
