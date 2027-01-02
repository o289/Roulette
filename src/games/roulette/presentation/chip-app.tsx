import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { ChipDemoScene } from "../../common/scene/chip-scene.ts";
import {
  CHIP_DENOMINATION_COLORS,
  CHIP_DENOMINATIONS,
  CHIP_DIAMETER_M,
  CHIP_OWNERS,
  CHIP_THICKNESS_M,
  chipStackHeight,
  type ChipDenomination,
  type ChipOwner,
  type ChipRecord,
} from "../../../../shared/games/common/state/chip-model.ts";
import { LabControls } from "../../common/presentation/lab-controls.tsx";

const OWNERS = Object.keys(CHIP_OWNERS) as ChipOwner[];
const INITIAL_STACK: ChipRecord[] = [
  { id: "shared-1", owner: "red", denomination: 5, location: "shared-spot" },
  { id: "shared-2", owner: "blue", denomination: 25, location: "shared-spot" },
  { id: "shared-3", owner: "green", denomination: 500, location: "shared-spot" },
  { id: "shared-4", owner: "purple", denomination: 100, location: "shared-spot" },
];
const format = (value: number) => value.toLocaleString("en-US");

export function ChipDemo() {
  const host = useRef<HTMLDivElement>(null),
    scene = useRef<ChipDemoScene | null>(null),
    nextId = useRef(5);
  const [chips, setChips] = useState(INITIAL_STACK);
  const counts = CHIP_DENOMINATIONS.map((value) => ({
    value,
    count: chips.filter((chip) => chip.denomination === value).length,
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

  const add = (denomination: ChipDenomination) => {
    const id = nextId.current++;
    // 持ち主は順に替える。色が変わらないことを確認できる。
    const owner = OWNERS[id % OWNERS.length];
    setChips((current) => [
      ...current,
      { id: `shared-${id}`, owner, denomination, location: "shared-spot" },
    ]);
  };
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
          <span className="live-dot" /> TABLE TOKENS <span className="tag-sep">/</span>{" "}
          DENOMINATIONS
        </div>
        <div className="chips-size">Ø 39 mm · 3.3 mm</div>
      </header>
      <section className="chips-title">
        <div className="eyebrow">CRAFTED FOR THE TABLE</div>
        <h1>カジノチップ</h1>
      </section>
      <div className="chip-owner-legend">
        {CHIP_DENOMINATIONS.map((value) => (
          <div className="owner-key" key={value}>
            <span
              className="owner-swatch"
              style={{ background: CHIP_DENOMINATION_COLORS[value] }}
            />
            <span>コイン</span>
            <b>{format(value)}</b>
          </div>
        ))}
      </div>
      <LabControls>
        <footer className="chip-controls">
          <div className="chip-action-row">
            {CHIP_DENOMINATIONS.map((value) => (
              <button
                className="chip-add"
                key={value}
                style={{ "--owner-color": CHIP_DENOMINATION_COLORS[value] } as CSSProperties}
                onClick={() => add(value)}
              >
                <span className="chip-add-swatch" />
                {format(value)} <small>+1</small>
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
                  <span key={item.value}>
                    {format(item.value)} ×{item.count}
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
