import { ContractRefusedError, type PayOutcome, type Run } from "@purse/client";
import { hexToBytes } from "@purse/client/encoding";
import { deployment } from "../deployment";
import { getPurseClient } from "./client";
import { formatXlm } from "./format";
import { checkDestination } from "./readiness";
import { describeRefusal } from "./refusal";
import { tamperedCopy, verifyReceipt } from "./verifyReceipt";

/** The recorded run behind the simulations (scripts/seed-proof.mjs). Its keys were thrown away. */
export interface ProofRun {
  runId: number;
  organizer: string;
  paidEntry: number;
  heldEntry: number;
  openEntry: number;
  /** The one wallet the recorded claim signature is good for. */
  intended: string;
  signature: string;
}
export const proofRun = deployment.proofRun as ProofRun;

export type Kind = "live simulation" | "recorded transaction" | "app check";

/**
 * What a try showed. `honest` is the same thing done rightly, so that a refusal can't come from
 * something that never works. `stopped` is only true when the cheat itself was turned down.
 */
export interface Verdict {
  honest: { ok: boolean; text: string };
  cheat: { stopped: boolean; text: string };
}

export interface Cheat {
  id: string;
  title: string;
  /** What the cheat does, in a sentence or two. */
  how: string;
  kind: Kind;
  /** Who stops it, and what that means for someone who goes around this site. */
  enforcedBy: "contract" | "app";
  because: string;
  run: () => Promise<Verdict>;
}

/** Everything the tries ask of the outside world, so tests can answer instead. */
export interface World {
  getRun: (id: bigint) => Promise<Run | null>;
  tryPay: (p: { organizer: string; runId: bigint; entryIndices: number[] }) => Promise<PayOutcome>;
  tryClaim: (p: { runId: bigint; entryIndex: number; destination: string; signature: Uint8Array }) => Promise<bigint>;
  check: typeof checkDestination;
}

const network: World = {
  getRun: (id) => getPurseClient().getRun(id),
  tryPay: (p) => getPurseClient().tryPay(p),
  tryClaim: (p) => getPurseClient().tryClaim(p),
  check: checkDestination,
};

/** Did the contract stop it? Any other failure is the network's, and proves nothing. */
async function refused(call: Promise<unknown>): Promise<ContractRefusedError | null> {
  try {
    await call;
    return null;
  } catch (e) {
    if (e instanceof ContractRefusedError) return e;
    throw e;
  }
}

async function readRun(world: World, id: number | null): Promise<Run> {
  const run = id === null ? null : await world.getRun(BigInt(id));
  if (!run) throw new Error("the recorded run couldn't be read");
  return run;
}

export function cheats(world: World = network): Cheat[] {
  const sample = deployment.sampleWinners!;
  const exhibit = BigInt(proofRun.runId);
  return [
    {
      id: "stale-price",
      title: "Pay with a price past its limit",
      how: "An organizer tries to pay with a price that is older than the contract allows.",
      kind: "recorded transaction",
      enforcedBy: "contract",
      because: "The contract reads both prices itself, in the payment, and compares their age with its limits. For this test the RedStone limit was set to one second, and put back right after.",
      run: async () => {
        const [honest, drill] = await Promise.all([readRun(world, deployment.demoRunId), readRun(world, deployment.refusalRunId)]);
        const refusal = drill.refusals[0];
        const paid = honest.receipts[0];
        return {
          honest: { ok: paid !== undefined, text: paid ? `Run ${honest.id} was paid with both prices inside the limits.` : `Run ${honest.id} wasn't paid.` },
          cheat: refusal && drill.receipts.length === 0 ? { stopped: true, text: `Run ${drill.id} was refused. ${describeRefusal(refusal).summary} Nobody was paid, and the refusal is on record.` } : { stopped: false, text: `Run ${drill.id} has no refusal on record.` },
        };
      },
    },
    {
      id: "edited-receipt",
      title: "Change a number on a receipt",
      how: "Someone copies a real receipt and gives the first winner 1 XLM more.",
      kind: "app check",
      enforcedBy: "app",
      because: "Nobody can edit the contract's own record. A copy can say anything, so this page recomputes it from the recorded prices. Anyone can do the same without us: the rule is one line of whole-number arithmetic.",
      run: async () => {
        const run = await readRun(world, deployment.demoRunId);
        const failures = (r: Run) => verifyReceipt(r, deployment).filter((c) => !c.ok);
        const real = failures(run);
        const edited = failures(tamperedCopy(run, 10_000_000n));
        return {
          honest: { ok: real.length === 0, text: real.length === 0 ? `Receipt ${run.id} as recorded passes every check.` : `Receipt ${run.id} as recorded fails ${real.length} checks.` },
          cheat: { stopped: edited.length > 0, text: edited.length > 0 ? `The edited copy fails ${edited.length} checks: ${edited.map((c) => c.label.replace(/^Round \d+: /, "")).join("; ")}.` : "The edited copy passes every check." },
        };
      },
    },
    {
      id: "pay-twice",
      title: "Pay the same prize twice",
      how: "The organizer sends a second payment for a prize that was already paid.",
      kind: "live simulation",
      enforcedBy: "contract",
      because: "Each prize has a status in the contract, and only one that waits can be paid. The network runs the real contract here as if the organizer had sent it.",
      run: async () => {
        const pay = (entry: number) => world.tryPay({ organizer: proofRun.organizer, runId: exhibit, entryIndices: [entry] });
        const [honest, stop] = await Promise.all([pay(proofRun.openEntry), refused(pay(proofRun.paidEntry))]);
        return {
          honest:
            honest.status === "paid"
              ? { ok: true, text: `Paying the winner who still waits would work: ${formatXlm(honest.receipt.paidStroops)} XLM right now.` }
              : { ok: false, text: `Even the winner who waits can't be paid right now. ${describeRefusal(honest.refusal).summary}` },
          cheat: stop ? { stopped: true, text: "Paying the winner who was already paid stops the contract. Nothing would move." } : { stopped: false, text: "The contract accepted a second payment." },
        };
      },
    },
    {
      id: "redirect-claim",
      title: "Send someone else's claim to yourself",
      how: "A thief sees a winner's claim on its way and swaps in their own wallet.",
      kind: "live simulation",
      enforcedBy: "contract",
      because: "The link's one-time key signs the run, the prize and the wallet together. The contract checks that signature against the wallet it is about to pay.",
      run: async () => {
        const claim = (destination: string) => world.tryClaim({ runId: exhibit, entryIndex: proofRun.heldEntry, destination, signature: hexToBytes(proofRun.signature) });
        const rightly = claim(proofRun.intended).catch((e) => (e instanceof ContractRefusedError ? null : Promise.reject(e)));
        const [stroops, stop] = await Promise.all([rightly, refused(claim(sample.walletA))]);
        const bySignature = stop !== null && /Crypto/.test(stop.detail);
        return {
          honest: stroops === null ? { ok: false, text: "Even to the wallet it was signed for, the claim no longer works." } : { ok: true, text: `To the wallet it was signed for, the claim would work and bring ${formatXlm(stroops)} XLM.` },
          cheat: bySignature
            ? { stopped: true, text: "To any other wallet, the same signature is invalid and the contract stops." }
            : { stopped: false, text: stop ? "The contract stopped, but not because of the signature." : "The contract accepted another wallet." },
        };
      },
    },
    {
      id: "exchange-address",
      title: "Send a prize to an exchange without its memo",
      how: "A winner pastes an exchange's deposit address. The exchange needs a memo to know whose money it is.",
      kind: "app check",
      enforcedBy: "app",
      because: `Only this site stops it, with a list of ${deployment.memoList?.count} known addresses from ${deployment.memoList?.snapshotDate}. The contract has no such list, so someone who calls it directly could still make this mistake, and an address missing from the list can still need a memo.`,
      run: async () => {
        const ask = (address: string) => world.check({ destination: { kind: "wallet", address }, label: "", deadline: 0 });
        const [mine, exchange] = await Promise.all([ask(sample.walletA), ask(sample.exchangeBlocked)]);
        if (mine.status === "error") throw new Error("the address couldn't be checked");
        return {
          honest: { ok: mine.status === "ready", text: mine.status === "ready" ? "A personal wallet is ready to be paid." : "The personal wallet isn't ready." },
          cheat: exchange.status === "blocked" ? { stopped: true, text: `The exchange address is blocked. ${exchange.meta ?? ""}`.trim() } : { stopped: false, text: "The exchange address wasn't blocked." },
        };
      },
    },
  ];
}

/** Every transaction in deployments/testnet.json, by what it did. The /proof page lists exactly these. */
export interface RecordedTx {
  what: string;
  hash: string;
}
const NAMES: Record<string, string> = {
  create: "Saved", pay: "Paid", pay2: "Second payment", setDestination: "Address changed", arm: "Limit lowered for the test", restore: "Limit put back", passkeyAccount: "Passkey account opened", refusals: "Refused, nobody paid", tooBig: "Turned down: too many winners in one payment",
};
const LOCK_NAMES: Record<string, string> = { lock: "Prize money locked", open: "Paid to the signed winners", back: "The rest went back to the sponsor" };
const isHash = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

export function recordedTxs(file: Record<string, unknown> = deployment): { title: string; runId: string | null; txs: RecordedTx[] }[] {
  const groups: { title: string; runId: string | null; txs: RecordedTx[] }[] = [];
  const contracts: RecordedTx[] = [{ what: "Contract deployed", hash: file.deployTxHash as string }];
  for (const [key, value] of Object.entries(file.txs as Record<string, unknown>)) {
    if (isHash(value)) contracts.push({ what: key === "wasmUpload" ? "Contract code uploaded" : key, hash: value });
    else {
      // Only the refusal runs lowered a limit first, so the payment in them is the one that was refused.
      const refused = "arm" in (value as object);
      const named = (name: string) => (refused && name === "pay" ? "Refused, nobody paid" : NAMES[name]) ?? (/^claim\d+$/.test(name) ? "Claimed" : /^reclaim\d+$/.test(name) ? "Taken back" : /^sentOn\d+$/.test(name) ? "Sent on by the winner" : name);
      const txs = Object.entries(value as Record<string, string | string[]>).flatMap(([name, hashes]) => [hashes].flat().map((hash) => ({ what: named(name), hash })));
      groups.push({ title: `Run ${key}`, runId: key, txs });
    }
  }
  for (const old of (file.previousContracts ?? []) as { deployTxHash: string; wasmUploadTxHash: string }[]) {
    contracts.push({ what: "Earlier contract deployed", hash: old.deployTxHash }, { what: "Earlier contract code uploaded", hash: old.wasmUploadTxHash });
  }
  const clasp = file.clasp as { deployTxHash: string; wasmUploadTxHash: string; example?: { lockId: number; txs: Record<string, string> } } | undefined;
  if (clasp) contracts.push({ what: "Lock contract deployed", hash: clasp.deployTxHash }, { what: "Lock contract code uploaded", hash: clasp.wasmUploadTxHash });
  const locked = clasp?.example
    ? [{ title: `Lock ${clasp.example.lockId}`, runId: null, txs: Object.entries(clasp.example.txs).map(([name, hash]) => ({ what: LOCK_NAMES[name] ?? "Signed by a judge", hash })) }]
    : [];
  const example = file.rateExample as { tx: string } | undefined;
  const rate = example ? [{ title: "The rate page's example", runId: null, txs: [{ what: "An ordinary payment at an old rate, on purpose", hash: example.tx }] }] : [];
  return [{ title: "The contract", runId: null, txs: contracts.filter((t) => isHash(t.hash)) }, ...locked, ...rate, ...groups.sort((a, b) => Number(b.runId) - Number(a.runId))];
}
