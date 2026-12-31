import { Suspense, useEffect, useRef, useState } from "react";
import { LabSlotContext } from "../../games/common/presentation/lab-controls.tsx";
import { LAB_GROUPS, labGroup, type LabGroup } from "../dev-lab/lab-demos.tsx";
import "../../styles/dev-lab.css";

/** `/` : ゲームごとの開発画面の入口。 */
function LabIndex() {
  return (
    <main className="lab-index">
      <h1>開発パネル</h1>
      <p>確認したいゲームを選んでください。</p>
      <ul>
        {LAB_GROUPS.map((group) => (
          <li key={group.id}>
            <a href={`/?demo=${group.id}`}>
              <strong>{group.label}</strong>
              <small>{group.demos.map(({ label }) => label).join(" · ")}</small>
              <code>/?demo={group.id}</code>
            </a>
          </li>
        ))}
        <li>
          <a href="/?demo=prod">
            <strong>本番プレビュー（入口）</strong>
            <small>カジノの入口から、部屋の作成・参加までを本番と同じ流れで確認する</small>
            <code>/?demo=prod</code>
          </a>
        </li>
      </ul>
    </main>
  );
}

/** `/?demo=<ゲームID>` : 一覧から選んだデモを舞台に出し、その再生・設定を、選んだボタンの下に出す。 */
function LabShell({ group }: { group: LabGroup }) {
  const [selected, setSelected] = useState(0);
  const [open, setOpen] = useState(true);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const demo = group.demos[selected];
  const panel = useRef<HTMLElement>(null);

  // 再生のボタン(data-lab-play)を押したら、演出が隠れないようにパネルを閉じる。
  // デモのボタンは別の場所から差し込まれるため、React の onClick ではなく、パネルの要素で受け取る。
  useEffect(() => {
    const element = panel.current;
    const closeOnPlay = ({ target }: MouseEvent) => {
      if (target instanceof Element && target.closest("[data-lab-play]")) setOpen(false);
    };
    element?.addEventListener("click", closeOnPlay);
    return () => element?.removeEventListener("click", closeOnPlay);
  }, []);
  const choose = (index: number) => {
    if (index === selected) return;
    setSlot(null);
    setSelected(index);
  };

  return (
    <div className="lab-shell">
      <button
        type="button"
        className="lab-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "パネルを閉じる" : "開発パネル"}
      </button>
      <aside
        ref={panel}
        className={open ? "lab-panel" : "lab-panel lab-panel-closed"}
        aria-label={`${group.label}の開発パネル`}
      >
        <nav className="lab-nav">
          <a href="/">← ゲーム一覧</a>
          <h1>{group.label}</h1>
        </nav>
        <ul className="lab-items">
          {group.demos.map((item, index) => (
            <li key={item.label}>
              <button type="button" aria-pressed={index === selected} onClick={() => choose(index)}>
                {item.label}
              </button>
              {index === selected && <div className="lab-slot" ref={setSlot} />}
            </li>
          ))}
        </ul>
      </aside>
      <div className="lab-stage">
        {slot && (
          <LabSlotContext.Provider value={slot}>
            <Suspense fallback={<p role="status">読み込み中</p>}>
              <demo.View key={`${group.id}:${selected}`} />
            </Suspense>
          </LabSlotContext.Provider>
        )}
      </div>
    </div>
  );
}

export default function DevLab({ demo }: { demo: string | null }) {
  const group = labGroup(demo);
  return group ? <LabShell key={group.id} group={group} /> : <LabIndex />;
}
