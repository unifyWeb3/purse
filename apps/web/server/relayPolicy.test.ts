import { describe, expect, it } from "vitest";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { CLAIM_ACCOUNT_WASM_HASH } from "../src/constants";
import { deployment } from "../src/deployment";
import { isSponsoredCall } from "./relayPolicy";

// The two calls a real claim on testnet sent (Dec 26 2026).
const CREATE_ACCOUNT = "AAAAAwAAAAAAAAAAAAAAAAB+Onv0YiEAygRM9ujrPPTXBqU7uGocHhF/RUOMZXXLBgim9lx//hzAiPGwg1J+31OfCZ7+qN+Tf9Ep185riBEAAAAAxRTTXqZ+rqm/wfszJ4VMDAYRG8Hd69T+IXxQTBAEueEAAAACAAAAEAAAAAEAAAABAAAAEAAAAAEAAAADAAAADwAAAAhFeHRlcm5hbAAAABIAAAABvkUg8H7m3ggRgNo/CI7GqXXawtX6Y8x9asE/hN0z8ocAAAANAAAAYQTO5LyuhhRieApuqttANQhMSaJkIVAW36ViopkdgjK1ItAZtRoA6F8e4MpHV/O+AEgn8aUyFiN7bl42jGHOzwyQNvNEPRE0XCmZAbwKOy14+6qzts1frCviR1vO4ZecdQcAAAAAAAARAAAAAQAAAAA=";
const CLAIM = "AAAAAAAAAAEMFqORnmbRZwQigUDO4iSIct5osYirvetVnupQSEf9zQAAAAdleGVjdXRlAAAAAAMAAAASAAAAAR+7cpLxjrycSQ02V/DJZNQxGBG/xpsupB3EgzCpIx7RAAAADwAAAAVjbGFpbQAAAAAAABAAAAABAAAABAAAAAUAAAAAAAAACQAAAAMAAAACAAAAEgAAAAEMFqORnmbRZwQigUDO4iSIct5osYirvetVnupQSEf9zQAAAA0AAABAVIpMrGHxX1nDLYd9CO/b/1hr+ZTMvd6s5rlZUCihL05ZUDmki3bAjsnSZ7cXQje6yb+QhOw698BYvWBxfh1TBA==";

const ACCOUNT = deployment.redstone; // any contract address stands in for a passkey account
const otherCode = Buffer.from(Buffer.from(CREATE_ACCOUNT, "base64").toString("hex").replace(CLAIM_ACCOUNT_WASM_HASH, "00".repeat(32)), "hex").toString("base64");
const symbol = (s: string) => nativeToScVal(s, { type: "symbol" });
const address = (a: string) => new Address(a).toScVal();
function invoke(contract: string, name: string, args: xdr.ScVal[]): string {
  return xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: name, args }),
  ).toXdr("base64");
}
const none = xdr.ScVal.scvVec([]);

describe("relay sponsorship policy", () => {
  it("accepts the two calls a real claim makes", () => {
    expect(isSponsoredCall(CREATE_ACCOUNT)).toBe(true);
    // The claim fixture targets the contract it was captured on; rebuild it for the current one.
    expect(isSponsoredCall(invoke(ACCOUNT, "execute", [address(deployment.contractId!), symbol("claim"), none]))).toBe(true);
    expect(xdr.HostFunction.fromXdr(CLAIM, "base64").type).toBe("hostFunctionTypeInvokeContract");
  });

  it("accepts a passkey account sending XLM on", () => {
    const args = [address(deployment.contractId!), address(Keypair.random().publicKey()), nativeToScVal(1n, { type: "i128" })];
    expect(isSponsoredCall(invoke(deployment.xlmSac, "transfer", args))).toBe(true);
  });

  it("refuses everything else", () => {
    expect(otherCode).not.toBe(CREATE_ACCOUNT);
    const g = Keypair.random().publicKey();
    const amount = nativeToScVal(1n, { type: "i128" });
    const refused = {
      "another Purse function": invoke(ACCOUNT, "execute", [address(deployment.contractId!), symbol("create_run"), none]),
      "claim on another contract": invoke(ACCOUNT, "execute", [address(deployment.reflector), symbol("claim"), none]),
      "a direct contract call": invoke(deployment.contractId!, "pay_run", [none]),
      "a transfer from an ordinary account": invoke(deployment.xlmSac, "transfer", [address(g), address(g), amount]),
      "a transfer of another token": invoke(deployment.reflector, "transfer", [address(deployment.contractId!), address(g), amount]),
      "another contract's code": otherCode,
      "not XDR": "hello",
      empty: "",
    };
    for (const [name, func] of Object.entries(refused)) expect(isSponsoredCall(func), name).toBe(false);
  });
});
