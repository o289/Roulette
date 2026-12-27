import { useEffect, useRef, useState } from "react";
import "../../styles/splender-card-demo.css";
import {
  CARD_GEM_ORDER,
  CARD_LEVELS,
  type CardFace,
  type CardLevel,
} from "../../../shared/games/splender-roulette/card-face.ts";
import { CardDemoScene, type CardDemoView } from "./card-demo-scene.ts";
import { loadCardVisuals } from "./card-visual.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import { LabControls } from "../common/presentation/lab-controls.tsx";

const SAMPLES: Record<CardLevel, readonly CardFace[]> = {
  1: [
    {
      id: "mine-demo",
      level: 1,
      artwork: "mine",
      points: 0,
      discount: "onyx",
      gemCost: { ruby: 3, diamond: 2 },
      coinCost: 500,
    },
    {
      id: "river-demo",
      level: 1,
      artwork: "river",
      points: 1,
      discount: "ruby",
      gemCost: { emerald: 2, sapphire: 1 },
      coinCost: 500,
    },
    {
      id: "quarry-demo",
      level: 1,
      artwork: "quarry",
      points: 1,
      discount: "emerald",
      gemCost: { diamond: 4 },
      coinCost: 500,
    },
  ],
  2: [
    {
      id: "workshop-demo",
      level: 2,
      artwork: "workshop",
      points: 3,
      discount: "emerald",
      gemCost: { emerald: 3, sapphire: 5, onyx: 2 },
      coinCost: 1500,
    },
    {
      id: "harbor-demo",
      level: 2,
      artwork: "harbor",
      points: 4,
      discount: "diamond",
      gemCost: { emerald: 3, ruby: 4 },
      coinCost: 1500,
    },
    {
      id: "market-demo",
      level: 2,
      artwork: "market",
      points: 2,
      discount: "sapphire",
      gemCost: { ruby: 2, onyx: 6 },
      coinCost: 1500,
    },
  ],
  3: [
    {
      id: "palace-demo",
      level: 3,
      artwork: "palace",
      points: 10,
      discount: "diamond",
      gemCost: { emerald: 1000, diamond: 1200, sapphire: 2100, onyx: 3100, ruby: 4100 },
      coinCost: 4500,
    },
    {
      id: "treasury-demo",
      level: 3,
      artwork: "treasury",
      points: 7,
      discount: "sapphire",
      gemCost: { diamond: 15, emerald: 4, ruby: 27 },
      coinCost: 4500,
    },
    {
      id: "city-demo",
      level: 3,
      artwork: "city",
      points: 5,
      discount: "ruby",
      gemCost: { sapphire: 18, onyx: 21 },
      coinCost: 4500,
    },
  ],
};

const VIEW_LABELS = { front: "表面", back: "裏面", deck: "山札" } satisfies Record<
  CardDemoView,
  string
>;

export default function CardDemo() {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<CardDemoScene | null>(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState<CardDemoView>("front");
  const [sampleIndexes, setSampleIndexes] = useState<Record<CardLevel, number>>({
    1: 0,
    2: 0,
    3: 0,
  });
  const samples = CARD_LEVELS.map((level) => SAMPLES[level][sampleIndexes[level]]);

  useEffect(() => {
    let active = true;
    void loadCardVisuals()
      .then((visuals) => {
        if (!active || !host.current) {
          visuals.dispose();
          return;
        }
        try {
          preview.current = new CardDemoScene(host.current, visuals);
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
    const currentSamples = CARD_LEVELS.map((level) => SAMPLES[level][sampleIndexes[level]]);
    setStatus("loading");
    void preview.current
      .show(currentSamples, view)
      .then(() => {
        if (active) setStatus("ready");
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [ready, sampleIndexes, view]);

  return (
    <main className="splender-card-demo">
      <header>
        <h1>カード</h1>
      </header>
      <LabControls>
        <div className="splender-card-tools" role="group" aria-label="カードの表示">
          {(Object.keys(VIEW_LABELS) as CardDemoView[]).map((key) => (
            <button
              key={key}
              type="button"
              disabled={!ready}
              aria-pressed={key === view}
              onClick={() => setView(key)}
            >
              {VIEW_LABELS[key]}
            </button>
          ))}
        </div>
      </LabControls>
      <div className="splender-card-viewport" ref={host} aria-busy={status === "loading"}>
        {status !== "ready" && (
          <p role="status">
            {status === "loading" ? "カードを読み込み中" : "カード画像を読み込めませんでした"}
          </p>
        )}
      </div>
      <LabControls>
        <section className="splender-card-samples" aria-label="Lv1〜Lv3のサンプル">
          {samples.map((card) => (
            <div key={card.level}>
              {view === "front" ? (
                <label>
                  Lv {card.level}
                  <select
                    aria-label={`Lv ${card.level} の入力`}
                    value={sampleIndexes[card.level]}
                    onChange={(event) =>
                      setSampleIndexes((indexes) => ({
                        ...indexes,
                        [card.level]: Number(event.target.value),
                      }))
                    }
                  >
                    {SAMPLES[card.level].map((sample, index) => (
                      <option key={sample.id} value={index}>
                        サンプル {index + 1}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span>
                  Lv {card.level}
                  {view === "deck" ? " · 12枚" : ""}
                </span>
              )}
              {view === "front" && (
                <p className="splender-card-description">
                  {card.points > 0 && (
                    <>
                      勝利点 {card.points}
                      <br />
                    </>
                  )}
                  割引 {GEM_CHIP_KINDS[card.discount].label}
                  <br />
                  {CARD_GEM_ORDER.flatMap((kind) => {
                    const amount = card.gemCost[kind];
                    return amount
                      ? [
                          <span key={kind}>
                            {GEM_CHIP_KINDS[kind].label} {amount.toLocaleString("ja-JP")}
                            <br />
                          </span>,
                        ]
                      : [];
                  })}
                  コイン {card.coinCost.toLocaleString("ja-JP")}
                </p>
              )}
            </div>
          ))}
        </section>
      </LabControls>
    </main>
  );
}
