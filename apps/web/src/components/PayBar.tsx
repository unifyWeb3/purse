import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Settle } from "./ui";

/**
 * Below 1000 px the summary is far down the page. This is true while neither the summary nor the
 * footer (which the bar would cover) is on screen, so the bar shows only when it is needed.
 */
export function useBarWanted(summary: RefObject<HTMLElement | null>): boolean {
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const watched = [summary.current, document.querySelector(".footer")].filter((el): el is Element => el !== null);
    const inView = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) inView.add(e.target);
        else inView.delete(e.target);
      }
      setWanted(inView.size === 0);
    });
    watched.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [summary]);
  return wanted;
}

/** The total and the next button, fixed to the bottom of a narrow screen. `reason` says why the button can't be pressed. */
export function PayBar({ wanted, label = "Prizes in total", total, reason, children }: { wanted: boolean; label?: string; total: string; reason?: string | null; children: ReactNode }) {
  return (
    <div className={wanted ? "paybar" : "paybar away"}>
      <div className="paybar-total">
        <span className="small muted">{label}</span>
        <span className="pay-total num"><Settle value={total}>{total}</Settle></span>
        {/* The summary's own line is the one that is announced and described. */}
        <span className="small muted paybar-reason" aria-hidden="true">{reason}</span>
      </div>
      {children}
    </div>
  );
}
