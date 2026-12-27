import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** 開発パネルが、選択中のデモの「再生・設定」を出す場所。パネルの外では null。 */
export const LabSlotContext = createContext<HTMLElement | null>(null);

/**
 * デモの「再生・設定」をまとめる。
 * 開発パネルの中では、選んだボタンの下に出す。単体で開いたときは、その場に出す。
 */
export function LabControls({ children }: { children: ReactNode }) {
  const slot = useContext(LabSlotContext);
  return slot ? createPortal(children, slot) : <>{children}</>;
}
