import { FeeBumpTransaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { AmountMovedError, FeeTooHighError, UnexpectedAuthorizationError, wasNotApplied, type SignTransaction } from "@purse/client";
import { bytesToHex } from "@purse/client/encoding";
import { formatXlmRounded } from "./format";
import type { SignedTx } from "./pending";

type WalletKitModule = typeof import("@creit.tech/stellar-wallets-kit");

let kitPromise: Promise<WalletKitModule> | null = null;

/**
 * Load Stellar Wallets Kit only when an organizer connects a wallet. Wallet modules are
 * named one by one: the kit's "all wallets" list includes a GPL-3.0 package, which can't
 * be shipped in an MIT app.
 */
function loadKit(): Promise<WalletKitModule> {
  kitPromise ??= (async () => {
    const [kit, varial, albedo, hana, rabet] = await Promise.all([
      import("@creit.tech/stellar-wallets-kit"),
      import("@creit.tech/stellar-wallets-kit/modules/varial"),
      import("@creit.tech/stellar-wallets-kit/modules/albedo"),
      import("@creit.tech/stellar-wallets-kit/modules/hana"),
      import("@creit.tech/stellar-wallets-kit/modules/rabet"),
    ]);
    kit.StellarWalletsKit.init({
      modules: [new varial.VarialModule(), new albedo.AlbedoModule(), new hana.HanaModule(), new rabet.RabetModule()],
      network: kit.Networks.TESTNET,
    });
    return kit;
  })();
  return kitPromise;
}

export interface WalletChoice {
  id: string;
  name: string;
  /** Usable now: the extension answered, or the wallet needs none. */
  ready: boolean;
  /** Where to get it. */
  url: string;
}

/** The supported wallets, usable ones first. Purse shows them itself: the kit's own list can't be used with a keyboard. */
export async function listWallets(): Promise<WalletChoice[]> {
  const { StellarWalletsKit } = await loadKit();
  const wallets = await StellarWalletsKit.refreshSupportedWallets();
  return wallets.map(({ id, name, isAvailable, url }) => ({ id, name, ready: isAvailable, url })).sort((a, b) => Number(b.ready) - Number(a.ready));
}

/** The wallet that last gave its address. It must be the one that is asked to sign. */
let connectedId: string | null = null;

/**
 * Ask the chosen wallet for the organizer's address. `cancelled` rejects when the organizer gives
 * up, because a wallet can stay silent for ever. The wallet connected before then stays in use.
 */
export async function connectWallet(id: string, cancelled: Promise<never>): Promise<{ address: string }> {
  const { StellarWalletsKit } = await loadKit();
  StellarWalletsKit.setWallet(id);
  try {
    const result = await Promise.race([StellarWalletsKit.fetchAddress(), cancelled]);
    const address = typeof result?.address === "string" ? result.address.trim() : "";
    if (!address) throw new Error("The wallet didn't return an address.");
    connectedId = id;
    return { address };
  } catch (e) {
    if (connectedId !== null) StellarWalletsKit.setWallet(connectedId);
    throw e;
  }
}

/** A signer that remembers what the wallet signed. Before that, nothing can have been sent. */
export type WalletSigner = SignTransaction & { tx: SignedTx | null };

/**
 * Build a signTransaction callback compatible with @purse/client using the wallet the
 * organizer connected. `onSigned` runs before the transaction is sent.
 */
export async function createWalletSigner(address: string, onSigned?: (tx: SignedTx) => void): Promise<WalletSigner> {
  const kit = await loadKit();
  const sign = async (xdr: string, opts: { address: string; networkPassphrase: string }) => {
    const { signedTxXdr } = await kit.StellarWalletsKit.signTransaction(xdr, {
      networkPassphrase: opts.networkPassphrase,
      address: opts.address || address,
    });
    if (typeof signedTxXdr !== "string" || signedTxXdr.length === 0) {
      throw new Error("The wallet returned an empty signed transaction.");
    }
    signer.tx = signedTx(signedTxXdr, opts.networkPassphrase);
    onSigned?.(signer.tx);
    return { signedTxXdr };
  };
  const signer: WalletSigner = Object.assign(sign, { tx: null as SignedTx | null });
  return signer;
}

export function signedTx(signedTxXdr: string, networkPassphrase: string): SignedTx {
  const tx = TransactionBuilder.fromXDR(signedTxXdr, networkPassphrase);
  const until = Number((tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx).timeBounds?.maxTime ?? 0);
  return { hash: bytesToHex(tx.hash()), validUntil: until > 0 ? until : null };
}

function rawErrorText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object") {
    const e = error as { message?: unknown; error?: unknown };
    return `${String(e.message ?? "")} ${String(e.error ?? "")}`;
  }
  return String(error);
}

const CANCELLED = /cancel|closed|reject|denied|declined|dismiss|abort/;

/** Plain-word copy for a wallet that would not connect. */
export function describeWalletError(error: unknown): string {
  return CANCELLED.test(rawErrorText(error).toLowerCase())
    ? "Wallet connection was cancelled."
    : "Could not connect that wallet. Try again or pick another wallet.";
}

export interface SendProblem {
  /**
   * `unknown` is the only kind where the transaction may still go through. It must never be
   * shown as a failure, or the organizer does it twice.
   */
  kind: "cancelled" | "no-account" | "low-balance" | "not-sent" | "failed" | "unknown";
  message: string;
}

/**
 * What went wrong with a wallet transaction. Whether it can still take effect is decided by
 * facts (did the wallet sign, did the network refuse it), never by words in the error.
 *
 * The message speaks only about this attempt. It must not say that nothing was paid: an
 * earlier payment or another tab may have done it, and only reading the run can tell.
 */
export function describeSendProblem(error: unknown, signed: boolean, what: "payment" | "run" | "change" | "claim"): SendProblem {
  const it = `this ${what}`;
  if (signed) {
    return wasNotApplied(error)
      ? { kind: "failed", message: `The network turned ${it} down, so it had no effect.${what === "payment" ? " A price may have moved while you were signing." : what === "run" ? " Someone else may have saved a run while you were signing, which takes the next number. Your list is fine." : what === "claim" ? " The prize may have been claimed a moment earlier." : ""} Try again.` }
      : { kind: "unknown", message: `The network hasn't confirmed ${it} yet, so it may still go through. Don't do it again.` };
  }
  if (error instanceof AmountMovedError) {
    return { kind: "not-sent", message: `The price moved, so ${it} would take over 1% more XLM than the amount shown. It wasn't sent. Look at the new amount, then pay again.` };
  }
  if (error instanceof FeeTooHighError) {
    return { kind: "not-sent", message: `The network wants up to ${formatXlmRounded(error.stroops)} XLM in fees for ${it}, far more than usual, so it wasn't sent. Fees on testnet move. Try again later, or ${what === "claim" ? "claim with a passkey, which is free" : "with fewer winners"}.` };
  }
  if (error instanceof UnexpectedAuthorizationError) {
    return { kind: "not-sent", message: `Purse stopped ${it} before your wallet saw it, because it asked for more than it should. Nothing was sent. Don't try again until the cause is known.` };
  }
  const text = rawErrorText(error).toLowerCase();
  if (/account not found/.test(text)) {
    return { kind: "no-account", message: `This wallet isn't on Stellar testnet yet, so ${it} wasn't sent. ${what === "claim" ? "It can't pay the network fee. Claim with a passkey instead, which is free." : "It needs test XLM first. If it already has some, check your connection and try again."}` };
  }
  if (/balance is not sufficient|resulting balance|insufficient/.test(text)) {
    return { kind: "low-balance", message: `Your wallet doesn't have enough XLM, so ${it} wasn't sent.` };
  }
  if (CANCELLED.test(text)) return { kind: "cancelled", message: `Signing was cancelled, so ${it} wasn't sent.` };
  return { kind: "not-sent", message: `Something went wrong before signing, so ${it} wasn't sent. Try again.` };
}

/** One line for small controls whose action the contract can't do twice. */
export function problemText(problem: SendProblem): string {
  return problem.kind === "unknown" ? "The network hasn't confirmed this yet, so it may still go through. Reload in a few minutes to see." : problem.message;
}
