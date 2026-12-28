import { useEffect, useRef, type CSSProperties, type ElementType, type ReactNode } from "react";

/**
 * Something that rises into place once, the first time it is in view. It is never hidden. It moves only while the page has
 * the `js-motion` class, which the front page adds after checking that motion is welcome. Without
 * the class (no script, reduced motion, no observer) it is just there.
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !document.documentElement.classList.contains("js-motion")) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        el.classList.add("in");
        io.disconnect();
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

/** `index` staggers things that come into view together, 80 ms apart. */
export function Reveal({ as, index = 0, className, children }: { as?: ElementType; index?: number; className?: string; children: ReactNode }) {
  const Tag = as ?? "div";
  const ref = useReveal<HTMLElement>();
  return <Tag ref={ref} className={className ? `reveal ${className}` : "reveal"} style={{ "--i": index } as CSSProperties}>{children}</Tag>;
}
