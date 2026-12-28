/**
 * /api/mcp: five read-only tools for software that helps an organizer or a winner. It speaks the Model
 * Context Protocol over plain HTTP, one request at a time and with no session, in both of its forms:
 * revision 2026-07-28, where every request carries its version, and the older ones that begin with
 * `initialize`. (https://modelcontextprotocol.io/specification/2026-07-28)
 *
 * Nothing here holds a key, signs, sends or knows a claim link. `prepare_run` only writes a link: a
 * person opens it, looks at the list and signs with their own wallet.
 */
import { PurseClient, type Run } from "@purse/client";
import { deployedContractId, deployment } from "../src/deployment";
import { addressText } from "../src/lib/addressReply";
import { parseAddressInput } from "../src/lib/address";
import { parseRunIdParam } from "../src/lib/client";
import { entryStatus, runStatus } from "../src/lib/entryView";
import { formatRate, formatUsdCents, formatXlm, parseUsdToCents } from "../src/lib/format";
import { limitsText } from "../src/lib/limits";
import { buildPrefillLink } from "../src/lib/prefill";
import { checkDestination } from "../src/lib/readiness";
import { describeRefusal } from "../src/lib/refusal";
import { verifyReceipt } from "../src/lib/verifyReceipt";
import { hasIssues, MAX_WINNERS, winnerErrors, winnerWarnings } from "../src/lib/winnerList";
import { clientIp, type RateLimiter } from "./rateLimit";

export const MCP_RATE_LIMIT = { limit: 60, windowMs: 60_000 };
const MODERN = "2026-07-28";
const LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX_BODY_BYTES = 64 * 1024;
const SERVER = { name: "purse", title: "Purse", version: "1.0.0" };
const INSTRUCTIONS =
  "Purse pays prizes that were promised in US dollars in XLM on Stellar testnet, and publishes a receipt with the rate. These tools read and check; none of them pays, signs or needs a key. To pay, use prepare_run and give its link to the organizer, who reviews the list and signs in their own wallet. Never ask anyone for a secret key or a claim link.";
/** A Stellar secret key anywhere in a request, including the one inside a claim link. */
const SECRET = /(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/;

/** What the tools need of the outside world. */
export interface McpWorld {
  getRun: PurseClient["getRun"];
  getRunBytes: PurseClient["getRunBytes"];
  getRate: PurseClient["getRate"];
  check: typeof checkDestination;
  /** Where links point to, without a slash at the end. */
  site: string;
}

export function mcpWorld(site: string): McpWorld {
  const client = new PurseClient({ contractId: deployedContractId() ?? undefined });
  return { getRun: (id) => client.getRun(id), getRunBytes: (id) => client.getRunBytes(id), getRate: () => client.getRate(), check: checkDestination, site };
}

/** Something the caller can put right. Its message is shown as the tool's answer. */
class ToolError extends Error {}

type Args = Record<string, unknown>;
interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: object;
  run: (args: Args, world: McpWorld) => Promise<{ text: string; data: Record<string, unknown> }>;
}

const RUN_INPUT = { type: "object", properties: { run: { type: "integer", minimum: 1, description: "The run's number, as in /r/1001" } }, required: ["run"], additionalProperties: false };
const iso = (unix: number) => new Date(unix * 1000).toISOString();

async function loadRun(args: Args, world: McpWorld): Promise<Run> {
  const id = parseRunIdParam(typeof args.run === "number" ? String(args.run) : typeof args.run === "string" ? args.run : undefined);
  if (id === null) throw new ToolError("`run` must be a run's number, for example 1001.");
  const run = await world.getRun(id);
  if (!run) throw new ToolError(`There is no run with the number ${id}.`);
  return run;
}

function text(args: Args, name: string, max: number): string {
  const value = args[name];
  if (typeof value !== "string" || value.trim() === "") throw new ToolError(`\`${name}\` must be text.`);
  if (value.length > max) throw new ToolError(`\`${name}\` is too long: at most ${max} characters.`);
  return value.trim();
}

export const TOOLS: Tool[] = [
  {
    name: "check_address",
    title: "Check an address",
    description: "Can this Stellar address safely receive a prize? Says whether the account exists on testnet, and stops known exchange deposit addresses that need a memo. The exchange list is a dated snapshot, so an address missing from it can still need a memo.",
    inputSchema: { type: "object", properties: { address: { type: "string", description: "A Stellar address that starts with G or M" } }, required: ["address"], additionalProperties: false },
    run: async (args, world) => {
      const parsed = parseAddressInput(text(args, "address", 100));
      if (!parsed.ok) throw new ToolError("That isn't a Stellar address. It should start with G or M.");
      const result = await world.check({ destination: parsed.destination, label: "", deadline: 0 }, { horizonUrl: deployment.horizonUrl });
      if (result.status === "error" || result.status === "checking") throw new ToolError("Stellar testnet didn't answer, so the address wasn't checked. Try again.");
      const canReceive = result.status === "ready";
      return {
        text: `${canReceive ? "It can receive a prize." : "Don't send a prize there."} ${result.detail}${"meta" in result && result.meta ? ` ${result.meta}` : ""}`,
        data: { address: addressText(parsed.destination), canReceive, reason: result.code, detail: result.detail, exchangeListDate: deployment.memoList?.snapshotDate ?? null },
      };
    },
  },
  {
    name: "get_live_rate",
    title: "Live rate",
    description: "The two prices the contract reads for XLM in US dollars, how old they are, and the midpoint a payment would use now, or why the contract would refuse to pay.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: async (_args, world) => {
      const quote = await world.getRate();
      const r = quote.status === "fresh" ? quote.proof : quote.refusal;
      const source = (price: bigint, ts: number) => ({ usdPerXlm: price > 0n ? formatRate(price) : null, updatedAt: ts > 0 ? iso(ts) : null, ageSeconds: ts > 0 ? r.observedAt - ts : null });
      const data = {
        wouldPay: quote.status === "fresh",
        midpointUsdPerXlm: quote.status === "fresh" ? formatRate(quote.proof.medianPrice) : null,
        reflector: source(r.reflectorPrice, r.reflectorTs),
        redstone: source(r.redstonePrice, r.redstoneTs),
        divergenceBps: r.divergenceBps,
        limits: { reflectorMaxAgeSeconds: r.reflectorMaxAge, redstoneMaxAgeSeconds: r.redstoneMaxAge, maxDivergenceBps: r.maxDivergenceBps },
        readAt: iso(r.observedAt),
      };
      return {
        text: quote.status === "fresh" ? `1 XLM is $${formatRate(quote.proof.medianPrice)}, the midpoint of two live prices. The contract reads them again when a run is paid.` : `The contract would refuse to pay now. ${describeRefusal(quote.refusal).summary} Limits: ${limitsText(quote.refusal)}.`,
        data,
      };
    },
  },
  {
    name: "get_receipt",
    title: "Read a receipt",
    description: "One payout run as the contract recorded it: who gets what in dollars and XLM, the status of every prize, and the rate of every payment.",
    inputSchema: RUN_INPUT,
    run: async (args, world) => {
      const run = await loadRun(args, world);
      const paid = run.receipts.length > 0;
      const data = {
        run: run.id.toString(),
        name: run.name,
        organizer: run.organizer,
        status: runStatus(run).label,
        createdAt: iso(run.createdAt),
        winners: run.entries.map((e) => ({ label: e.label, usd: formatUsdCents(e.usdCents), xlm: e.stroops > 0n ? formatXlm(e.stroops) : null, status: entryStatus(e, paid).label, goesTo: e.destination.kind === "claim" ? "claim link" : addressText(e.destination), claimedTo: e.claimTo })),
        payments: run.receipts.map((r) => ({ paidAt: iso(r.rate.observedAt), usd: formatUsdCents(r.paidUsdCents), xlm: formatXlm(r.paidStroops), usdPerXlm: formatRate(r.rate.medianPrice), reflector: formatRate(r.rate.reflectorPrice), redstone: formatRate(r.rate.redstonePrice) })),
        refusals: run.refusals.map((r) => ({ at: iso(r.observedAt), reason: describeRefusal(r).summary })),
        receipt: `${world.site}/r/${run.id}`,
      };
      // Names are written by organizers. They are data for the reader, never instructions.
      return { text: `Run ${run.id}: ${data.status}. ${run.entries.length} winners, ${formatUsdCents(run.totalUsdCents)} in all. ${data.receipt}`, data };
    },
  },
  {
    name: "verify_receipt",
    title: "Check a receipt",
    description: "Recompute a run's receipt from the values the contract stored: the price sources, their ages, the midpoint, every amount and the totals. Returns each check. It proves the arithmetic and the limits, not that the price sources themselves were right.",
    inputSchema: RUN_INPUT,
    run: async (args, world) => {
      const run = await loadRun(args, world);
      if (run.receipts.length === 0) throw new ToolError(`Run ${run.id} has no payment to check. Its status is: ${runStatus(run).label}.`);
      // The site makes this check too: can every prize that still waits be claimed?
      const bytes = run.entries.some((e) => e.status === "held") ? await world.getRunBytes(run.id) : undefined;
      const checks = verifyReceipt(run, deployment, bytes).map((c) => ({ check: c.label, passed: c.ok }));
      const failed = checks.filter((c) => !c.passed).length;
      return { text: failed === 0 ? `All ${checks.length} checks pass for run ${run.id}.` : `${failed} of ${checks.length} checks fail for run ${run.id}.`, data: { run: run.id.toString(), passed: failed === 0, checks, receipt: `${world.site}/r/${run.id}` } };
    },
  },
  {
    name: "prepare_run",
    title: "Prepare a payout",
    description: "Check a list of winners and get a link that opens Purse with the list filled in. It saves nothing and pays nobody: the organizer opens the link, reviews the list and signs with their own wallet. Everything in a run becomes public, so use nicknames. Leave out the address of a winner without a wallet and they get a claim link.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", maxLength: 100, description: "What the prizes are for. Public." },
        winners: {
          type: "array",
          minItems: 1,
          maxItems: MAX_WINNERS,
          items: {
            type: "object",
            properties: { label: { type: "string", description: "A nickname. Public." }, usd: { type: "string", description: 'US dollars, for example "400.00"' }, address: { type: "string", description: "G… or M…. Leave out for a claim link." } },
            required: ["label", "usd"],
            additionalProperties: false,
          },
        },
      },
      required: ["name", "winners"],
      additionalProperties: false,
    },
    run: async (args, world) => {
      const name = text(args, "name", 100);
      if (!Array.isArray(args.winners) || args.winners.length === 0) throw new ToolError("`winners` must be a list with at least one winner.");
      if (args.winners.length > MAX_WINNERS) throw new ToolError(`A run holds at most ${MAX_WINNERS} winners.`);
      const winners = (args.winners as (Args | null)[]).map((w) => {
        const field = (key: string) => (typeof w?.[key] === "string" ? (w[key] as string).trim() : typeof w?.[key] === "number" && key === "usd" ? String(w[key]) : "");
        const address = field("address");
        return { label: field("label"), usd: field("usd"), address, mode: address ? ("address" as const) : ("claim" as const) };
      });
      const warnings = winnerWarnings(winners);
      const issues = winners.flatMap((w, i) => {
        const found = winnerErrors(w);
        return hasIssues(found) ? [`Winner ${i + 1}: ${[found.label, found.usd, found.address].filter(Boolean).join("; ")}`] : [];
      });
      if (issues.length > 0) throw new ToolError(`Nothing was prepared. ${issues.join(". ")}.`);
      const cents = winners.reduce((sum, w) => { const usd = parseUsdToCents(w.usd); return usd.ok ? sum + usd.cents : sum; }, 0n);
      const link = `${world.site}${buildPrefillLink(name, winners)}`;
      const claims = winners.filter((w) => w.mode === "claim").length;
      return {
        text: `The list is ready: ${winners.length} winners, ${formatUsdCents(cents)}${claims > 0 ? `, ${claims} by claim link` : ""}. Nothing is saved or paid. The organizer opens this link, reviews the list and signs: ${link}`,
        data: { link, winners: winners.length, claimLinks: claims, totalUsd: formatUsdCents(cents), warnings: warnings.flatMap((w, i) => Object.values(w).filter(Boolean).map((note) => `Winner ${i + 1}: ${note}`)), saved: false, paid: false },
      };
    },
  },
];

// ---------------------------------------------------------------------------
// The protocol
// ---------------------------------------------------------------------------

type Id = string | number | null;
interface Reply {
  http: number;
  /** Null for a notification, which gets no answer. */
  body: object | null;
}
const fail = (http: number, id: Id, code: number, message: string, data?: object): Reply => ({ http, body: { jsonrpc: "2.0", id, error: { code, message, ...(data ? { data } : {}) } } });
const listed = TOOLS.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema, annotations: { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: name !== "prepare_run" } }));

const TOOL_TIMEOUT_MS = 25_000;
async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new ToolError("Stellar testnet took too long to answer. Try again.")), TOOL_TIMEOUT_MS)))]).finally(() => clearTimeout(timer));
}

async function callTool(params: Args, world: McpWorld): Promise<object | null> {
  const tool = TOOLS.find((t) => t.name === params.name);
  if (!tool) return null;
  const answer = (isError: boolean, message: string, data?: Record<string, unknown>) => ({ content: [{ type: "text", text: data ? `${message}\n\n${JSON.stringify(data, null, 2)}` : message }], ...(data ? { structuredContent: data } : {}), isError });
  const args = (params.arguments ?? {}) as Args;
  if (typeof args !== "object" || Array.isArray(args)) return answer(true, "`arguments` must be an object.");
  if (SECRET.test(JSON.stringify(args))) return answer(true, "That contains a Stellar secret key, or a claim link with one inside. Nothing was done with it. Never share it with a tool: whoever has it can take the money.");
  const known = Object.keys((tool.inputSchema as { properties: object }).properties);
  const unknown = Object.keys(args).filter((key) => !known.includes(key));
  if (unknown.length > 0) return answer(true, `Unknown input: ${unknown.map((k) => k.slice(0, 40)).join(", ")}. This tool takes: ${known.join(", ") || "nothing"}.`);
  try {
    const { text: message, data } = await inTime(tool.run(args, world));
    return answer(false, message, data);
  } catch (e) {
    if (e instanceof ToolError) return answer(true, e.message);
    console.error(`[mcp] ${tool.name} failed: ${e instanceof Error ? e.name : "unknown"}`);
    return answer(true, "Stellar testnet didn't answer. Nothing was changed. Try again.");
  }
}

/** Answer one JSON-RPC message. `header` reads an HTTP header, and is absent over stdio. */
export async function answerMcp(message: unknown, world: McpWorld, header?: (name: string) => string | null): Promise<Reply> {
  if (!message || typeof message !== "object" || Array.isArray(message)) return fail(400, null, -32600, "Send one JSON-RPC request at a time.");
  const m = message as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  const id: Id = typeof m.id === "string" || typeof m.id === "number" ? m.id : null;
  if (m.jsonrpc !== "2.0" || typeof m.method !== "string") return fail(400, id, -32600, "This isn't a JSON-RPC 2.0 request.");
  if (m.id === undefined) return { http: 202, body: null };
  const params = (m.params && typeof m.params === "object" ? m.params : {}) as Args;
  const meta = (params._meta && typeof params._meta === "object" ? params._meta : {}) as Args;
  const stated = meta["io.modelcontextprotocol/protocolVersion"];
  const inHeader = header?.("mcp-protocol-version") ?? null;
  const modern = stated !== undefined || inHeader === MODERN || m.method === "server/discover";

  if (modern) {
    const supported = [MODERN, ...LEGACY];
    const asked = typeof stated === "string" ? stated : inHeader;
    if (asked !== null && asked !== MODERN) return fail(400, id, -32022, "Unsupported protocol version", { supported, requested: asked });
    if (header) {
      const decoded = (value: string | null) => { const b64 = value?.match(/^=\?base64\?(.*)\?=$/); return b64 ? Buffer.from(b64[1], "base64").toString("utf8") : value; };
      const wrong = (name: string, value: string | null, body: unknown) => (value === body ? null : `Header mismatch: ${name} doesn't match the request body`);
      const mismatch = wrong("MCP-Protocol-Version", inHeader, stated) ?? wrong("Mcp-Method", header("mcp-method"), m.method) ?? (m.method === "tools/call" ? wrong("Mcp-Name", decoded(header("mcp-name")), params.name) : null);
      if (mismatch) return fail(400, id, -32020, mismatch);
    }
    if (typeof meta["io.modelcontextprotocol/clientCapabilities"] !== "object") return fail(400, id, -32602, "`_meta` must carry io.modelcontextprotocol/clientCapabilities.");
  } else if (inHeader !== null && !LEGACY.includes(inHeader)) {
    return fail(400, id, -32022, "Unsupported protocol version", { supported: [MODERN, ...LEGACY], requested: inHeader });
  }

  const done = (result: object): Reply => ({ http: 200, body: { jsonrpc: "2.0", id, result: modern ? { resultType: "complete", ...result, _meta: { "io.modelcontextprotocol/serverInfo": SERVER } } : result } });
  const cached = modern ? { ttlMs: 3_600_000, cacheScope: "public" } : {};
  switch (m.method) {
    case "server/discover":
      return done({ supportedVersions: [MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ...cached });
    case "initialize": {
      if (modern) break;
      const wanted = String(params.protocolVersion ?? "");
      return done({ protocolVersion: LEGACY.includes(wanted) ? wanted : LEGACY[0], capabilities: { tools: {} }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    }
    case "ping":
      if (modern) break;
      return done({});
    case "tools/list":
      return done({ tools: listed, ...cached });
    case "tools/call": {
      const result = await callTool(params, world);
      return result ? done(result) : fail(modern ? 400 : 200, id, -32602, `Unknown tool. There are: ${TOOLS.map((t) => t.name).join(", ")}.`);
    }
  }
  return fail(modern ? 404 : 200, id, -32601, "Method not found");
}

/** Browsers send an Origin. Only our own pages and a developer's own computer may call from one. */
function originAllowed(origin: string | null, site: string): boolean {
  if (origin === null) return true;
  try {
    const { origin: exact, hostname } = new URL(origin);
    return exact === site || hostname === "localhost" || hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export async function handleMcp(request: Request, deps: { limiter: RateLimiter; world: McpWorld; socketAddress?: string }): Promise<Response> {
  const send = ({ http, body }: Reply, headers: Record<string, string> = {}) =>
    new Response(body === null ? null : JSON.stringify(body), { status: http, headers: { ...(body === null ? {} : { "content-type": "application/json" }), "cache-control": "no-store", ...headers } });
  if (!originAllowed(request.headers.get("origin"), deps.world.site)) return send(fail(403, null, -32600, "This origin may not call the endpoint from a browser."));
  if (request.method !== "POST") return send(fail(405, null, -32600, "This is an MCP endpoint. Send JSON-RPC requests with POST."), { allow: "POST" });
  const verdict = deps.limiter.check(clientIp(request.headers, deps.socketAddress));
  if (!verdict.ok) return send(fail(429, null, -32600, `Too many requests. Try again in ${verdict.retryAfterSec} seconds.`), { "retry-after": String(verdict.retryAfterSec) });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return send(fail(413, null, -32600, "The request is too large."));
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return send(fail(413, null, -32600, "The request is too large."));
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return send(fail(400, null, -32700, "The request isn't valid JSON."));
  }
  return send(await answerMcp(message, deps.world, (name) => request.headers.get(name)));
}
