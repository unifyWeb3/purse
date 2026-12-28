import { Keypair, Operation, rpc, TransactionBuilder } from "@stellar/stellar-sdk";
import { retryRead } from "@purse/client";
import { deployment } from "../deployment";

type Asked = "funded" | "already" | "no";

async function askFaucet(address: string, fetchImpl: typeof fetch): Promise<Asked> {
  const url = `${deployment.friendbotUrl ?? "https://friendbot.stellar.org"}/?addr=${encodeURIComponent(address)}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(60_000) });
  if (res.ok) return "funded";
  return res.status === 400 && /already funded/i.test(await res.text()) ? "already" : "no";
}

/** Close an account and give all it holds to another. True when the network took it. */
async function passOn(from: Keypair, to: string): Promise<boolean> {
  const server = new rpc.Server(deployment.rpcUrl);
  const account = await retryRead(() => server.getAccount(from.publicKey()));
  const tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: deployment.networkPassphrase }).addOperation(Operation.accountMerge({ destination: to })).setTimeout(60).build();
  tx.sign(from);
  const sent = await server.sendTransaction(tx);
  return sent.status === "PENDING" && (await server.pollTransaction(sent.hash, { attempts: 30 })).status === "SUCCESS";
}

/**
 * Get 10,000 test XLM from Stellar's testnet faucet. The faucet serves an address only once, so an
 * account that already exists gets it by way of a new one, which is closed again in the same step.
 */
export async function fundWithTestXlm(address: string, fetchImpl: typeof fetch = fetch, pass: typeof passOn = passOn): Promise<boolean> {
  try {
    const asked = await askFaucet(address, fetchImpl);
    if (asked !== "already") return asked === "funded";
    const helper = Keypair.random();
    return (await askFaucet(helper.publicKey(), fetchImpl)) === "funded" && (await pass(helper, address));
  } catch {
    return false;
  }
}
