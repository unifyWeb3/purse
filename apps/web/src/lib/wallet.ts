import type { SignTransaction } from "@purse/client";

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
 * Build a signTransaction callback compatible with @purse/client using the
 * wallet the organizer connected through Stellar Wallets Kit.
 */
export async function createWalletSigner(address: string): Promise<SignTransaction> {
  const kit = await loadKit();
  return async (xdr: string, opts: { address: string; networkPassphrase: string }) => {
    const { signedTxXdr } = await kit.StellarWalletsKit.signTransaction(xdr, {
      networkPassphrase: opts.networkPassphrase,
      address: opts.address || address,
    });
    if (typeof signedTxXdr !== "string" || signedTxXdr.length === 0) {
      throw new Error("The wallet returned an empty signed transaction.");
    }
    return { signedTxXdr };
  };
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

/** Plain-word copy for wallet modal / signing failures. */
export function describeWalletError(error: unknown, action: "connect" | "sign"): string {
  const text = rawErrorText(error).toLowerCase();
  if (/cancel|closed|close|reject|denied|declined|dismiss|abort/.test(text)) {
    return action === "connect"
      ? "Wallet connection was cancelled."
      : "Wallet signing was cancelled — nothing was paid.";
  }
  return action === "connect"
    ? "Could not connect that wallet. Try again or pick another wallet."
    : "We couldn't confirm what happened. Reload the page to see the run's real state before you try again.";
}
