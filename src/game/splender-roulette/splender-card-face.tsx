import { useEffect, useState } from "react";
import { drawCardFront } from "./card-artwork.ts";
import { type CardFace } from "../../../shared/games/splender-roulette/card-face.ts";

/** 3Dの卓と同じ描画で作った、カードの表の絵。 */
export function SplenderCardFace({ card, alt }: { card: CardFace; alt: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    setSrc("");
    void drawCardFront(card).then(
      (canvas) => {
        if (alive) setSrc(canvas.toDataURL());
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [card]);
  return src ? (
    <img className="splender-hand-card" src={src} alt={alt} />
  ) : (
    <span className="splender-hand-card" role="img" aria-label={alt} />
  );
}
