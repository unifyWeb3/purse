import type { ReactNode } from "react";
import back from "../art/purse-back.webp";
import back2 from "../art/purse-back@2x.webp";
import front from "../art/purse-front.webp";
import front2 from "../art/purse-front@2x.webp";
import shut from "../art/purse-shut.webp";
import shut2 from "../art/purse-shut@2x.webp";
import smallOpen from "../art/claim-open.webp";
import smallShut from "../art/claim-shut.webp";

/*
 * The purse is our own drawing: a shape described in code and engraved line by line
 * (docs/design/purse.frag). It says what the money does: open when a payment is on record, shut when
 * the contract refuses or a prize still waits.
 */

/** The open purse with a receipt coming out of it: the back of the purse, the paper, then its front. */
export function OpenPurse({ children }: { children: ReactNode }) {
  return (
    <div className="purse-open">
      <img src={back} srcSet={`${back} 640w, ${back2} 1280w`} sizes="640px" alt="" width={640} height={512} className="purse-back" />
      <div className="purse-paper">{children}</div>
      <img src={front} srcSet={`${front} 640w, ${front2} 1280w`} sizes="640px" alt="" width={640} height={512} className="purse-front" />
    </div>
  );
}

export function ShutPurse({ className }: { className?: string }) {
  return <img src={shut} srcSet={`${shut} 600w, ${shut2} 1200w`} sizes="600px" alt="" width={600} height={400} className={className} loading="lazy" />;
}

/** The small purse on the claim page: shut on the prize, open once it is claimed. */
export function ClaimPurse({ open }: { open: boolean }) {
  return <img src={open ? smallOpen : smallShut} alt="" width={168} height={140} />;
}
