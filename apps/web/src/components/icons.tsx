import type { ReactNode } from "react";

/** One set: a 20 px box, a 1.5 px line, round ends, the colour of the text beside it. Always next to a word. */
const PATHS = {
  home: <path d="M3 9.2 10 3.5l7 5.7V16a1 1 0 0 1-1 1h-3.8v-4.6H7.8V17H4a1 1 0 0 1-1-1z" />,
  pay: <><rect x="2.5" y="5" width="15" height="10" rx="1.5" /><circle cx="10" cy="10" r="2.2" /><path d="M5.2 10h.01M14.8 10h.01" /></>,
  lock: <><rect x="4" y="9" width="12" height="8" rx="1.5" /><path d="M6.8 9V6.7a3.2 3.2 0 0 1 6.4 0V9M10 12.2v1.6" /></>,
  judge: <><path d="M3 5.5h7.5M14.5 5.5H17M3 10h2.5M9.5 10H17M3 14.5h8.5M15.5 14.5H17" /><circle cx="12.5" cy="5.5" r="2" /><circle cx="7.5" cy="10" r="2" /><circle cx="13.5" cy="14.5" r="2" /></>,
  receive: <path d="M10 3v9M6.5 8.8 10 12.3l3.5-3.5M3 13v2.8a1.2 1.2 0 0 0 1.2 1.2h11.6a1.2 1.2 0 0 0 1.2-1.2V13" />,
  rate: <path d="M3 16.5h14M3 12.5l4-4 3 2.6L17 4M13.2 4H17v3.8" />,
  address: <><path d="M10 17.5s5.5-4.6 5.5-9a5.5 5.5 0 0 0-11 0c0 4.4 5.5 9 5.5 9z" /><path d="m7.8 8.5 1.6 1.6 2.9-3.1" /></>,
  proof: <><path d="M10 2.8 16 5v4.6c0 3.7-2.5 6.3-6 7.6-3.5-1.3-6-3.9-6-7.6V5z" /><path d="m7.3 9.8 1.9 1.9 3.5-3.8" /></>,
  receipt: <path d="M5 2.8h10v14.4l-2-1.3-1.5 1.3-1.5-1.3-1.5 1.3L7 15.9l-2 1.3zM7.7 6.5h4.6M7.7 9.5h4.6M7.7 12.5h2.3" />,
  wallet: <><path d="M15.5 6.5V4.7a1.2 1.2 0 0 0-1.2-1.2H4.5a2 2 0 0 0 0 4h11.3A1.2 1.2 0 0 1 17 8.7v6.6a1.2 1.2 0 0 1-1.2 1.2H4.5a2 2 0 0 1-2-2v-9" /><path d="M13.7 12h.01" /></>,
  network: <><circle cx="10" cy="10" r="7" /><path d="M3 10h14M10 3c2 2 2.9 4.4 2.9 7S12 15 10 17c-2-2-2.9-4.4-2.9-7S8 5 10 3z" /></>,
  docs: <path d="M10 5.5C8.5 4.3 6.3 3.8 3 3.8v11.4c3.3 0 5.5.5 7 1.7 1.5-1.2 3.7-1.7 7-1.7V3.8c-3.3 0-5.5.5-7 1.7zM10 5.5v11.4" />,
  menu: <path d="M3 5.5h14M3 10h14M3 14.5h14" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  help: <><circle cx="10" cy="10" r="7" /><path d="M8 8a2 2 0 1 1 2.7 1.9c-.5.2-.7.5-.7 1v.3M10 13.6h.01" /></>,
  plus: <path d="M10 4v12M4 10h12" />,
  next: <path d="M4 10h12M11.5 5.5 16 10l-4.5 4.5" />,
  back: <path d="M16 10H4M8.5 5.5 4 10l4.5 4.5" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return <svg className="icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{PATHS[name]}</svg>;
}
