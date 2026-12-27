import { buildInvocationTree, FeeBumpTransaction, TransactionBuilder } from "@stellar/stellar-sdk";

/** A transaction asked for more than the call on screen, so it was never shown to the wallet. */
export class UnexpectedAuthorizationError extends Error {
  constructor(detail: string) {
    super(`Not signed: ${detail}`);
    this.name = "UnexpectedAuthorizationError";
  }
}

/** The payment came out higher than what the organizer was shown, so it was never sent to the wallet. */
export class AmountMovedError extends Error {
  constructor(readonly stroops: bigint) {
    super("Not signed: the amount is higher than the one shown");
    this.name = "AmountMovedError";
  }
}

/** Far above any real fee (50 winners cost about 6 XLM), far below what a hostile contract could run up. */
const MAX_FEE_STROOPS = 150_000_000n;

export interface ExpectedCall {
  contractId: string;
  organizer: string;
  xlmSac: string;
  networkPassphrase: string;
  /** The most XLM the organizer agreed to, for a payment. */
  maxStroops?: bigint;
  /** The simulated payment was refused, so there is nothing to transfer. */
  refused?: boolean;
}

interface Call {
  type: string;
  args: { source?: string; function?: string; args?: unknown[] };
  invocations: Call[];
}

/**
 * Check a transaction just before it is signed. A signature approves everything the simulated
 * call tree asked for, and `pay_run` calls two price contracts that others can upgrade. If one
 * turned bad it could slip a transfer of its own into that tree, and wallets show it badly.
 *
 * So a transaction may ask for exactly one thing: one call to the Purse contract. Only `pay_run`
 * may contain another call, and only one: XLM from the organizer to the Purse contract. The network
 * fee has a ceiling too, because storage written by any contract in the call is paid out of it.
 */
export function assertExpectedAuthorization(transactionXdr: string, expected: ExpectedCall): void {
  const tx = TransactionBuilder.fromXDR(transactionXdr, expected.networkPassphrase);
  if (tx instanceof FeeBumpTransaction) throw new UnexpectedAuthorizationError("a fee-bump transaction");
  if (BigInt(tx.fee) > MAX_FEE_STROOPS) throw new UnexpectedAuthorizationError(`a network fee of up to ${Math.round(Number(tx.fee) / 1e7)} XLM`);
  const [operation, ...others] = tx.operations;
  if (others.length > 0 || operation?.type !== "invokeHostFunction") throw new UnexpectedAuthorizationError("more than one operation");
  const auth = operation.auth ?? [];
  if (auth.length !== 1) throw new UnexpectedAuthorizationError(`${auth.length} authorizations instead of one`);

  const root = buildInvocationTree(auth[0].rootInvocation) as unknown as Call;
  if (root.type !== "execute" || root.args.source !== expected.contractId) throw new UnexpectedAuthorizationError("a call to another contract");
  if (root.invocations.length === 0) return; // saving, fixing, reclaiming, or a refused payment

  const [transfer, ...more] = root.invocations;
  const [from, to, amount] = transfer.args.args ?? [];
  const isPayment =
    !expected.refused &&
    root.args.function === "pay_run" &&
    more.length === 0 &&
    transfer.type === "execute" &&
    transfer.invocations.length === 0 &&
    transfer.args.source === expected.xlmSac &&
    transfer.args.function === "transfer" &&
    from === expected.organizer &&
    to === expected.contractId &&
    typeof amount === "bigint";
  if (!isPayment) throw new UnexpectedAuthorizationError(`${root.args.function} also asked for ${String(transfer.args.function ?? transfer.type)}`);
  if (expected.maxStroops !== undefined && (amount as bigint) > expected.maxStroops) throw new AmountMovedError(amount as bigint);
}
