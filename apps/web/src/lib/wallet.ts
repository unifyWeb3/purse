import { FeeBumpTransaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { wasNotApplied, type SignTransaction } from "@purse/client";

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

/** Open the Stellar Wallets Kit modal and return the connected testnet address. */
export async function connectWallet(): Promise<{ address: string }> {
  const kit = await loadKit();
  const result = await kit.StellarWalletsKit.authModal();
  const address = typeof result?.address === "string" ? result.address.trim() : "";
  if (!address) throw new Error("The wallet didn't return an address.");
  return { address };
}

/**
 * A signer that knows whether the wallet signed (before that, nothing can have been sent)
 * and until when the network may still accept what it signed, in unix seconds.
 */
export type WalletSigner = SignTransaction & { signed: boolean; validUntil: number | null };

/**
 * Build a signTransaction callback compatible with @purse/client using the
 * wallet the organizer connected through Stellar Wallets Kit.
 */
export async function createWalletSigner(address: string): Promise<WalletSigner> {
  const kit = await loadKit();
  const sign = async (xdr: string, opts: { address: string; networkPassphrase: string }) => {
    const { signedTxXdr } = await kit.StellarWalletsKit.signTransaction(xdr, {
      networkPassphrase: opts.networkPassphrase,
      address: opts.address || address,
    });
    if (typeof signedTxXdr !== "string" || signedTxXdr.length === 0) {
      throw new Error("The wallet returned an empty signed transaction.");
    }
    signer.signed = true;
    signer.validUntil = expiryOf(signedTxXdr, opts.networkPassphrase);
    return { signedTxXdr };
  };
  const signer: WalletSigner = Object.assign(sign, { signed: false, validUntil: null as number | null });
  return signer;
}

/** The last moment the network accepts a signed transaction, or null when it has no limit. */
export function expiryOf(signedTxXdr: string, networkPassphrase: string): number | null {
  const tx = TransactionBuilder.fromXDR(signedTxXdr, networkPassphrase);
  const until = Number((tx instanceof FeeBumpTransaction ? tx.innerTransaction : tx).timeBounds?.maxTime ?? 0);
  return until > 0 ? until : null;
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
 */
export function describeSendProblem(error: unknown, signed: boolean, done: "paid" | "saved" | "changed"): SendProblem {
  if (signed) {
    return wasNotApplied(error)
      ? { kind: "failed", message: `The network turned the transaction down, so nothing was ${done}. A price may have moved while you were signing. Try again.` }
      : { kind: "unknown", message: "The network hasn't confirmed this yet, so it may still go through. Don't do it again." };
  }
  const text = rawErrorText(error).toLowerCase();
  if (/account not found/.test(text)) {
    return { kind: "no-account", message: `This account isn't on Stellar testnet yet, so nothing was ${done}. It needs test XLM first. If it already has some, check your connection and try again.` };
  }
  if (/balance is not sufficient|resulting balance|insufficient/.test(text)) {
    return { kind: "low-balance", message: `Your wallet doesn't have enough XLM for this, so nothing was ${done}.` };
  }
  if (CANCELLED.test(text)) return { kind: "cancelled", message: `Wallet signing was cancelled, so nothing was ${done}.` };
  return { kind: "not-sent", message: `Something went wrong before the transaction was sent, so nothing was ${done}. Try again.` };
}

/** One line for small controls whose action the contract can't do twice. */
export function problemText(problem: SendProblem): string {
  return problem.kind === "unknown" ? "The network hasn't confirmed this yet, so it may still go through. Reload in a few minutes to see." : problem.message;
}
