import { useCallback, useEffect, useState } from "react";

const AT_ONCE = 4;

/**
 * Reads many records, a few at a time. A record that fails or isn't there is "unread", never skipped.
 * `ids` and `read` must keep their identity between renders.
 */
export function useReads<T>(ids: string[], read: (id: string) => Promise<T | null>): { got: Record<string, T | "unread">; again: () => void } {
  const [got, setGot] = useState<Record<string, T | "unread">>({});
  const [round, setRound] = useState(0);
  const again = useCallback(() => {
    setGot({});
    setRound((n) => n + 1);
  }, []);

  useEffect(() => {
    let live = true;
    let next = 0;
    async function work() {
      while (live && next < ids.length) {
        const id = ids[next++];
        const value = await read(id).then((v) => v ?? ("unread" as const), () => "unread" as const);
        if (live) setGot((g) => ({ ...g, [id]: value }));
      }
    }
    for (let i = 0; i < AT_ONCE; i++) void work();
    return () => {
      live = false;
    };
  }, [ids, read, round]);

  return { got, again };
}
