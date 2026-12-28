import { Address, Keypair, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { deployment } from "../src/deployment";
import { signsForItself, submitOurselves } from "./ownSubmit";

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
