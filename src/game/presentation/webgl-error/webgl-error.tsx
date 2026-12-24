import { useEffect, useRef, useState, type ReactNode } from "react";
import "../../../styles/webgl-error.css";

export const ENTRANCE_NOTE =
  "3D表示を使います。動作が重い場合は、他のアプリやタブを閉じてください。";

/** `unavailable` は3D画面を作れない時、`interrupted` は表示中に失われた時。 */
export type WebglErrorKind = "unavailable" | "interrupted";

/** 3D画面を表示できない時の案内。後ろの画面は操作できないので、手前に重ねて止める。 */
export function WebglErrorScreen({ kind }: { kind: WebglErrorKind }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const interrupted = kind === "interrupted";
  return (
    <dialog
      ref={dialog}
      className="webgl-error"
      data-kind={kind}
      aria-labelledby="webgl-error-heading"
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id="webgl-error-heading">
        {interrupted ? "3D画面が中断しました" : "3D画面を表示できません"}
      </h2>
      {interrupted ? (
        <>
          <p>復旧しています。このままお待ちください。</p>
          <p>
            戻らない場合は、負荷の高いアプリやタブを閉じて
            <br />
            再読み込みしてください。
          </p>
        </>
      ) : (
        <>
          <p>次の順にお試しください。</p>
          <ol>
            <li>動画編集や他のゲームなど、重いアプリやタブを閉じる</li>
            <li>このページを再読み込みする</li>
            <li>
              直らない場合は、ブラウザの設定で
              <br />
              「ハードウェアアクセラレーション」がオンか確認する
            </li>
          </ol>
        </>
      )}
      <button type="button" onClick={() => window.location.reload()}>
        再読み込み
      </button>
    </dialog>
  );
}

/** 3D画面を作れない端末では、中身(ロビーや部屋への再接続)を始めない。 */
export function WebglGate({ check, children }: { check(): boolean; children?: ReactNode }) {
  const [supported] = useState(check);
  return supported ? children : <WebglErrorScreen kind="unavailable" />;
}
