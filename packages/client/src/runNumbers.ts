import { Address, nativeToScVal, scValToNative, type SorobanDataBuilder, xdr } from "@stellar/stellar-sdk";

/** How many other saves may land between simulating ours and the network taking it. */
const AHEAD = 3;
/**
 * The other runs come back in our transaction and count as written, though nothing in them changes.
 * This is room for three ordinary runs or one of 40 winners. It was 64 KB at first, 23% of all a ledger
 * can write: on 28 December 2026, with testnet's ledgers nearly full, such saves were never taken.
 */
const EXTRA_WRITE_BYTES = 20 * 1024;
/** The most a transaction may write on this network. */
const MAX_WRITE_BYTES = 132_096;
const EXTRA_INSTRUCTIONS = 5_000_000;
/** 0.1 XLM. What isn't used is refunded. */
const EXTRA_FEE_STROOPS = 1_000_000n;

/**
 * Runs share one counter, and a transaction may only touch storage it named beforehand. A save is
 * simulated as run N, so if someone else takes N while the wallet is open, ours becomes N+1, which
 * it never named, and the network refuses it. This names the next few numbers as well.
 *
 * It can't change anyone else's run: `create_run` only writes the number it is given.
 */
export function allowNextRunNumbers(data: SorobanDataBuilder, contractId: string): void {
  const { resources, resourceFee } = data.build();
  const own = data.getReadWrite().map(runNumber).find((n) => n !== null);
  if (own === undefined) return;
  const next = Array.from({ length: AHEAD }, (_, i) => runKey(contractId, own + BigInt(i + 1)));
  data
    .appendFootprint([], next)
    .setResources(resources.instructions + EXTRA_INSTRUCTIONS, resources.diskReadBytes, Math.max(resources.writeBytes, Math.min(MAX_WRITE_BYTES, resources.writeBytes + EXTRA_WRITE_BYTES)))
    .setResourceFee((BigInt(resourceFee.toString()) + EXTRA_FEE_STROOPS).toString());
}

/** N for the storage key `Run(N)`, null for any other key. */
function runNumber(key: xdr.LedgerKey): bigint | null {
  if (key.type !== "contractData" || key.contractData.key.type !== "scvVec") return null;
  const [name, number] = scValToNative(key.contractData.key) as unknown[];
  return name === "Run" && typeof number === "bigint" ? number : null;
}

/** The storage key of a run inside the contract. */
export function runStorageKey(number: bigint): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Run"), nativeToScVal(number, { type: "u64" })]);
}

function runKey(contractId: string, number: bigint): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key: runStorageKey(number),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}
