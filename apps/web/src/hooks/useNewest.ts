import { useCallback, useRef } from "react";

/**
 * For pages that ask the network the same thing again and again. Answers can take longer than the time
 * between questions, and can come back out of order. So an answer is used unless a newer question has
 * already been answered. (Dropping an answer because a newer question was *asked* would, on a slow
 * connection, drop every one of them.)
 */
export function useNewest(): () => () => boolean {
  const asked = useRef(0);
  const shown = useRef(0);
  return useCallback(() => {
    const question = ++asked.current;
    return () => {
      if (question < shown.current) return false;
      shown.current = question;
      return true;
    };
  }, []);
}
