import type { How } from "./PageHead";

/** How a lock is decided by scores nobody opens. */
export const SCORED: How = {
  steps: [
    { title: "The sponsor locks the prizes", text: "The entries, their addresses, the prizes and the judges are fixed at the same moment." },
    { title: "Each judge seals their scores on their own device", text: "Every score is hidden under a mask shared with the other judges, and carries a proof that it is between 0 and 10. One sheet alone means nothing." },
    { title: "The contract adds the sheets up", text: "The masks cancel, so only each entry's total is left. No sheet is opened. That is how a sum can be public when the numbers aren't." },
    { title: "The highest totals are paid", text: "At a rate the contract reads itself, with a public receipt. What isn't needed goes back to the sponsor." },
  ],
  note: "No single key opens a sheet. All the others who scored could work one out together, so one real judge who scores beside you keeps yours secret.",
};

/** How a lock is decided by a list the judges sign. */
export const SIGNED: How = {
  steps: [
    { title: "The sponsor locks the prizes", text: "The judges and the total are fixed at the same moment." },
    { title: "The judges agree on the winners", text: "Each one signs the exact names, amounts and addresses with a passkey: a fingerprint, a face or a screen lock." },
    { title: "Anyone presses pay", text: "Once enough judges have signed the same list, the contract pays that list and no other." },
    { title: "The rest goes back", text: "What isn't needed goes to the sponsor. If the judges don't decide in time, all of it does." },
  ],
};
