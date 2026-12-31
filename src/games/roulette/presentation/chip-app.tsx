import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ChipDemoScene } from "../../common/scene/chip-scene.ts";
import {
  CHIP_DIAMETER_M,
  CHIP_OWNERS,
  CHIP_THICKNESS_M,
  chipUnitValue,
  chipStackHeight,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";
import { LabControls } from "../../common/presentation/lab-controls.tsx";

const OWNERS = Object.keys(CHIP_OWNERS) as ChipOwner[];
const INITIAL_STACK: ChipRecord[] = [
  { id: "shared-1", owner: "red", location: "shared-spot" },
  { id: "shared-2", owner: "blue", location: "shared-spot" },
  { id: "shared-3", owner: "green", location: "shared-spot" },
  { id: "shared-4", owner: "purple", location: "shared-spot" },
];

export function ChipDemo() {
  const host = useRef<HTMLDivElement>(null),
    scene = useRef<ChipDemoScene | null>(null),
    nextId = useRef(5);
  const [chips, setChips] = useState(INITIAL_STACK);
  const counts = OWNERS.map((owner) => ({
    owner,
    count: chips.filter((chip) => chip.owner === owner).length,
  }));

  useEffect(() => {
    if (!host.current) return;
    const demoScene = new ChipDemoScene(host.current);
    scene.current = demoScene;
    demoScene.setSharedStack(chips);
    return () => {
      demoScene.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    scene.current?.setSharedStack(chips);
  }, [chips]);

  const add = (owner: ChipOwner) =>
    setChips((current) => [
      ...current,
      { id: `shared-${nextId.current++}`, owner, location: "shared-spot" },
    ]);
  const undo = () => setChips((current) => current.slice(0, -1));
  const clear = () => setChips([]);

  return (
    <main className="chips-demo">
      <div className="chips-scene" ref={host} aria-label="三次元カジノチップ積層デモ" />
      <div className="chips-vignette" />
      <header className="chips-topbar">
        <div className="brand">
          <span className="brand-mark">✦</span>
          <span>
            MAISON <i>DU</i> JEU
          </span>
        </div>
        <div className="chips-tag">
          <span className="live-dot" /> TABLE TOKENS <span className="tag-sep">/</span> PLAYER
          COLORS
        </div>
        <div className="chips-size">Ø 39 mm · 3.3 mm</div>
      </header>
      <section className="chips-title">
        <div className="eyebrow">CRAFTED FOR THE TABLE</div>
        <h1>カジノチップ</h1>
      </section>
      <div className="chip-owner-legend">
        {OWNERS.map((owner) => (
          <div className="owner-key" key={owner}>
            <span className="owner-swatch" style={{ background: CHIP_OWNERS[owner].color }} />
            <span>{ownerName(owner)}</span>
            <b>{chipUnitValue(owner)} unit</b>
          </div>
        ))}
      </div>
      <LabControls>
        <footer className="chip-controls">
          <div className="chip-action-row">
            {OWNERS.map((owner) => (
              <button
                className="chip-add"
                key={owner}
                style={{ "--owner-color": CHIP_OWNERS[owner].color } as CSSProperties}
                onClick={() => add(owner)}
              >
                <span className="chip-add-swatch" />
                {ownerName(owner)} <small>+1</small>
              </button>
            ))}
            <span className="chip-control-divider" />
            <button className="chip-utility" onClick={undo} disabled={!chips.length}>
              戻す
            </button>
            <button className="chip-utility" onClick={clear} disabled={!chips.length}>
              クリア
            </button>
          </div>
          <div className="chip-stack-summary">
            <span>
              <b>{chips.length}</b> 枚
            </span>
            <i>·</i>
            <span>
              積層高 <b>{(chipStackHeight(chips) * 1000).toFixed(1)} mm</b>
            </span>
            <div className="chip-counts">
              {counts
                .filter((item) => item.count)
                .map((item) => (
                  <span key={item.owner} style={{ color: CHIP_OWNERS[item.owner].edge }}>
                    {ownerName(item.owner)} ×{item.count}
                  </span>
                ))}
            </div>
          </div>
        </footer>
      </LabControls>
      <aside className="dev-panel chips-dev-panel">
        <div className="dev-title">
          <span className="dev-dot" /> CHIP LAB <span className="dev-sub">DEV ONLY</span>
        </div>
        <div className="dev-readout">
          <span>直径</span>
          <b>
            {(CHIP_DIAMETER_M * 1000).toFixed(0)} <i>mm</i>
          </b>
        </div>
        <div className="dev-readout">
          <span>厚み / 枚</span>
          <b>
            {(CHIP_THICKNESS_M * 1000).toFixed(1)} <i>mm</i>
          </b>
        </div>
        <div className="dev-readout">
          <span>同一スポット</span>
          <b>
            {chips.length} <i>枚</i>
          </b>
        </div>
        <button onClick={() => scene.current?.captureImage()}>描画を保存</button>
        <small>beveled edge · stamped crest · exact stack pitch</small>
      </aside>
    </main>
  );
}

function ownerName(owner: ChipOwner) {
  return (
    {
      red: "ルージュ",
      blue: "サファイア",
      green: "エメラルド",
      black: "オニキス",
      gold: "ゴールド",
      purple: "アメジスト",
    } satisfies Record<ChipOwner, string>
  )[owner];
}
