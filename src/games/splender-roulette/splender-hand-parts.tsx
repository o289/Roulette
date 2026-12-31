import { gemImageUrl } from "./card-artwork.ts";
import type { GemChipKind } from "../../../shared/games/splender-roulette/gem-kinds.ts";

export function SplenderGemImage({ kind, label }: { kind: GemChipKind; label: string }) {
  return <img className="splender-hand-gem" src={gemImageUrl(kind)} alt={label} />;
}

export function SplenderStageDots({ stage }: { stage: number }) {
  return (
    <span className="splender-hand-dots" aria-label={`${stage}段階まで強化済み`}>
      {Array.from({ length: 4 }, (_, index) => (index < stage ? "◆" : "◇")).join("")}
    </span>
  );
}
