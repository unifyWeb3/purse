import { Keypair, Operation, rpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { retryRead } from "@purse/client";
import { deployment } from "../src/deployment";
import { fundWithTestXlm } from "../src/lib/friendbot";

/** One call a passkey account signed, as Smart Account Kit sends it: XDR in base64. */
export interface SignedCall {
  func: string;
  auth: string[];
}

/** Most we pay for one call on top of what the network says its resources cost. */
const INCLUSION_FEE_STROOPS = "1000000";

/**
 * Does every signature in this call name its own signer? The alternative borrows the authority of
 * whoever sends the transaction, which here would be us.
 */
export function signsForItself(auth: string[]): boolean {
  try {
    return auth.every((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64").credentials.type !== "sorobanCredentialsSourceAccount");
  } catch {
    return false;
  }
}

let payer: Promise<Keypair> | null = null;

/**
 * An account that pays the network fee and has no other role. It is made when first needed, from the
 * testnet faucet, and forgotten with the server that made it.
 */
function feePayer(): Promise<Keypair> {
  payer ??= (async () => {
    const key = Keypair.random();
    if (!(await fundWithTestXlm(key.publicKey()))) throw new Error("the testnet faucet didn't answer");
    return key;
  })();
  payer.catch(() => (payer = null));
  return payer;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Send a call to the network ourselves, for when the relayer can't. Only what relayPolicy.ts allows gets
 * here. Sending the same call through both is safe: its signatures work once.
 */
export function submitOurselves({ func, auth }: SignedCall): Promise<string> {
  const send = async (): Promise<string> => {
    if (!signsForItself(auth)) throw new Error("a signature borrows the sender's authority");
    const key = await feePayer();
    const server = new rpc.Server(deployment.rpcUrl);
    const account = await retryRead(() => server.getAccount(key.publicKey()));
    const call = Operation.invokeHostFunction({ func: xdr.HostFunction.fromXdr(func, "base64"), auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXdr(a, "base64")) });
    const tx = await server.prepareTransaction(new TransactionBuilder(account, { fee: INCLUSION_FEE_STROOPS, networkPassphrase: deployment.networkPassphrase }).addOperation(call).setTimeout(45).build());
    tx.sign(key);
    const { status, hash } = await server.sendTransaction(tx);
    if (status !== "PENDING") throw new Error(`the network answered ${status}`);
    const done = await server.pollTransaction(hash, { attempts: 30 });
    if (done.status !== "SUCCESS") throw new Error(`transaction ${hash} ended as ${done.status}`);
    return hash;
  };
  // One account, one transaction at a time.
  const turn = last.then(send, send);
  last = turn.catch(() => undefined);
  return turn;
}
