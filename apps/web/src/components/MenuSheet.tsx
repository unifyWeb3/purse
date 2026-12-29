import { useRef, type MouseEvent, type ReactNode } from "react";
import { Icon } from "./icons";
import { Brand } from "./Frame";

/**
 * The navigation on a narrow screen. A native dialog brings the keyboard and Escape with it.
 * Following a link closes it, and so does a tap beside it.
 */
export function MenuSheet({ children }: { children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const open = () => {
    // Not every browser focuses a clicked button, and the dialog gives focus back to what had it.
    button.current?.focus();
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();
  const click = (e: MouseEvent) => {
    if (e.target === dialog.current || (e.target as Element).closest("a")) close();
  };
  return (
    <>
      <button ref={button} type="button" className="btn menu-button" onClick={open} aria-haspopup="dialog"><Icon name="menu" />Menu</button>
      <dialog ref={dialog} className="menu" aria-label="Menu" onClick={click}>
        <div className="menu-body">
          <div className="menu-head">
            <Brand />
            <button type="button" className="btn menu-close" onClick={close} aria-label="Close the menu"><Icon name="close" /></button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
