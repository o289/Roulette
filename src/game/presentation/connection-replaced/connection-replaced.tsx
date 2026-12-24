import { useEffect, useRef } from "react";
import "../../../styles/connection-replaced.css";

/** 同じ席に別の画面が接続した時の表示。この画面は再接続しないので、操作を止める。 */
export function ConnectionReplacedNotice() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="connection-replaced"
      aria-labelledby="connection-replaced-heading"
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id="connection-replaced-heading">別の画面で接続しました</h2>
      <p>この画面の操作はできません。</p>
      <p>この画面で続けるには、ページを再読み込みしてください。</p>
    </dialog>
  );
}
