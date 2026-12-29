import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { deployment } from "../src/deployment";
import { isDry, renewingWhenDry, signsForItself, submitOurselves } from "./ownSubmit";

const invocation = new xdr.SorobanAuthorizedInvocation({
  function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(new xdr.InvokeContractArgs({ contractAddress: new Address(deployment.contractId!).toScAddress(), functionName: "claim", args: [] })),
  subInvocations: [],
});
const entry = (credentials: xdr.SorobanCredentials) => new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: invocation }).toXdr("base64");
const borrowed = entry(xdr.SorobanCredentials.sorobanCredentialsSourceAccount());
const own = entry(xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(Keypair.random().publicKey()).toScAddress(), nonce: 1n, signatureExpirationLedger: 1, signature: xdr.ScVal.scvVoid() })));

describe("sending a call ourselves", () => {
  // Our account sends the transaction. A signature that says "whoever sends this agrees" would be ours.
  it("takes only signatures that name their own signer", async () => {
    expect(signsForItself([own])).toBe(true);
    expect(signsForItself([own, borrowed])).toBe(false);
    expect(signsForItself(["not xdr"])).toBe(false);
    await expect(submitOurselves({ func: "AAAA", auth: [borrowed] })).rejects.toThrow(/authority/);
  });
});

describe("a fee payer that ran dry", () => {
  it("is recognized by the network's words", () => {
    expect(isDry(new Error("the network answered ERROR txInsufficientBalance"))).toBe(true);
    expect(isDry(new Error("the network answered TRY_AGAIN_LATER"))).toBe(false);
  });
  it("is replaced once, and the call sent again", async () => {
    const renew = vi.fn();
    const attempt = vi.fn().mockRejectedValueOnce(new Error("txInsufficientBalance")).mockResolvedValueOnce("hash");
    expect(await renewingWhenDry(attempt, renew)).toBe("hash");
    expect(renew).toHaveBeenCalledTimes(1);
    const dry = vi.fn().mockRejectedValue(new Error("txInsufficientBalance"));
    await expect(renewingWhenDry(dry, renew)).rejects.toThrow("txInsufficientBalance");
    expect(dry).toHaveBeenCalledTimes(2);
    const other = vi.fn().mockRejectedValue(new Error("already claimed"));
    await expect(renewingWhenDry(other, renew)).rejects.toThrow("already claimed");
    expect(other).toHaveBeenCalledTimes(1);
  });
});
