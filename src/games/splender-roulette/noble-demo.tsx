import { useEffect, useRef, useState } from "react";
import "../../styles/splender-card-demo.css";
import { allocateNoblePortraits } from "./noble-artwork.ts";
import {
  NOBLE_PORTRAIT_LABELS,
  type NobleFace,
  type NobleRequirement,
} from "../../../shared/games/splender-roulette/noble-face.ts";
import { NobleDemoScene } from "./noble-demo-scene.ts";
import { loadNobleVisuals } from "./noble-visual.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import type { CardGemKind } from "../../../shared/games/splender-roulette/card-face.ts";
import { LabControls } from "../common/presentation/lab-controls.tsx";

const CHOICES: readonly (readonly CardGemKind[])[] = [
  ["sapphire", "ruby"],
  ["emerald", "onyx"],
  ["emerald", "sapphire", "ruby"],
  ["onyx", "ruby", "emerald"],
  ["sapphire", "diamond", "onyx"],
  ["onyx", "emerald", "diamond"],
  ["diamond", "ruby"],
];

function startingTiles() {
  const portraits = allocateNoblePortraits(CHOICES.length, Math.random);
  return CHOICES.map((kinds, index) => ({
    id: `noble-${index + 1}`,
    portrait: portraits[index],
    points: 3,
    requirements: kinds.map((kind) => ({ kind, cards: kinds.length === 2 ? 5 : 4 })),
  }));
}

export default function NobleDemo() {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<NobleDemoScene | null>(null);
  const [tiles, setTiles] = useState<readonly NobleFace[]>(startingTiles);
  const [selected, setSelected] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [top, setTop] = useState(true);
  const [back, setBack] = useState(false);
  const highlighted = tiles.find(({ id }) => id === selected);

  useEffect(() => {
    let active = true;
    void loadNobleVisuals()
      .then((visuals) => {
        if (!active || !host.current) {
          visuals.dispose();
          return;
        }
        try {
          preview.current = new NobleDemoScene(host.current, visuals);
          setReady(true);
        } catch (error) {
          visuals.dispose();
          throw error;
        }
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => {
      active = false;
      preview.current?.dispose();
      preview.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !preview.current) return;
    let active = true;
    setStatus("loading");
    void preview.current
      .show(tiles)
      .then(() => {
        if (active) setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [ready, tiles]);
  useEffect(() => {
    preview.current?.setTop(top);
  }, [top]);
  useEffect(() => {
    preview.current?.setBack(back);
  }, [back]);
  useEffect(() => {
    preview.current?.select(selected);
  }, [selected]);

  function changeRequirements() {
    if (!highlighted) return;
    const current = highlighted.requirements;
    const replacement: readonly NobleRequirement[] =
      current.length === 2
        ? [
            { kind: "diamond", cards: 4 },
            { kind: "onyx", cards: 4 },
            { kind: "sapphire", cards: 4 },
          ]
        : [
            { kind: "emerald", cards: 5 },
            { kind: "ruby", cards: 5 },
          ];
    setTiles((tiles) =>
      tiles.map((tile) => (tile.id === selected ? { ...tile, requirements: replacement } : tile)),
    );
  }

  function redealPortraits() {
    const portraits = allocateNoblePortraits(tiles.length, Math.random);
    setTiles((tiles) => tiles.map((tile, index) => ({ ...tile, portrait: portraits[index] })));
  }

  return (
    <main className="splender-card-demo splender-noble-demo">
      <header>
        <h1>貴族タイル</h1>
      </header>
      <LabControls>
        <div className="splender-card-tools" role="group" aria-label="貴族タイルの表示">
          <button
            type="button"
            disabled={!ready}
            aria-pressed={top}
            onClick={() => setTop((value) => !value)}
          >
            {top ? "斜め視点に切替" : "真上視点に切替"}
          </button>
          <button
            type="button"
            disabled={!ready}
            aria-pressed={back}
            onClick={() => setBack((value) => !value)}
          >
            {back ? "表面を表示" : "裏面を表示"}
          </button>
          <button type="button" disabled={!ready} onClick={redealPortraits}>
            肖像画を入れ替える
          </button>
        </div>
      </LabControls>
      <div
        className="splender-card-viewport"
        ref={host}
        aria-busy={status === "loading"}
        onPointerDown={(event) => {
          if (event.button === 0 && status === "ready")
            setSelected(preview.current?.pick(event.clientX, event.clientY) ?? null);
        }}
      >
        {status !== "ready" && (
          <p role="status">
            {status === "loading" ? "貴族タイルを読み込み中" : "タイル画像を読み込めませんでした"}
          </p>
        )}
      </div>
      <LabControls>
        <div className="splender-noble-select" role="group" aria-label="貴族タイルの選択">
          {tiles.map(({ id, portrait }, index) => (
            <button
              type="button"
              key={id}
              disabled={status !== "ready"}
              aria-pressed={selected === id}
              onClick={() => setSelected(id)}
            >
              {back ? `配置枠 ${index + 1}` : NOBLE_PORTRAIT_LABELS[portrait]}
            </button>
          ))}
        </div>
        {!back && (
          <div className="splender-noble-details">
            <p role="status">
              {highlighted ? (
                <>
                  {NOBLE_PORTRAIT_LABELS[highlighted.portrait]} · 勝利点 {highlighted.points} ·
                  所有カード{" "}
                  {highlighted.requirements
                    .map(({ kind, cards }) => `${GEM_CHIP_KINDS[kind].label} ${cards}枚`)
                    .join("、")}
                </>
              ) : (
                "タイルを選択すると獲得条件を確認できます。"
              )}
            </p>
            <button
              type="button"
              disabled={!highlighted || status !== "ready"}
              onClick={changeRequirements}
            >
              サンプルの条件を切替
            </button>
          </div>
        )}
      </LabControls>
    </main>
  );
}
