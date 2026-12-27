import { deployment } from "../deployment";

/** Ask Stellar's testnet faucet to create this account. True when it is funded. */
export async function fundWithTestXlm(address: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const url = `${deployment.friendbotUrl ?? "https://friendbot.stellar.org"}/?addr=${encodeURIComponent(address)}`;
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
    return res.ok || (res.status === 400 && /already funded/i.test(await res.text()));
  } catch {
    return false;
  }
}
