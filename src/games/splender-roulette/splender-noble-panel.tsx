import type { SplenderPublicState } from "../../../shared/games/splender-roulette/splender-roulette.ts";
import { GEM_CHIP_KINDS } from "./gem-chip.ts";
import {
  NOBLE_PORTRAIT_LABELS,
  type NobleFace,
} from "../../../shared/games/splender-roulette/noble-face.ts";
import { noblePortraitUrl } from "./noble-artwork.ts";
import { SplenderActionPanel, SplenderGemMark } from "./splender-action-panel.tsx";
import { useSplenderHud } from "./splender-status-hud.tsx";

export function SplenderNoblePanel({
  state,
  choices,
  selected,
  onSelect,
  onConfirm,
}: {
  state: SplenderPublicState;
  choices: readonly NobleFace[];
  selected?: NobleFace;
  onSelect(tile: NobleFace): void;
  onConfirm(tile: NobleFace): void;
}) {
  const { timer } = useSplenderHud(state);
  const selectedChoice = choices.find(({ id }) => id === selected?.id);
  return (
    <SplenderActionPanel
      name="nobles"
      title="貴族の選択"
      subtitle={`条件を満たした貴族が${choices.length}名います。1名を選びます`}
      headingEnd={
        timer && (
          <div className="splender-ui-panel-time" data-low={timer.low}>
            <b>{timer.remaining}</b>
            {timer.total && <span> / {timer.total}</span>}
          </div>
        )
      }
    >
      <div className="splender-ui-choice-list" aria-label="候補の貴族">
        {choices.map((tile) => {
          const name = NOBLE_PORTRAIT_LABELS[tile.portrait];
          const active = tile.id === selectedChoice?.id;
          return (
            <button
              key={tile.id}
              type="button"
              className="splender-ui-button splender-ui-noble-choice"
              aria-label={`${name} ・ ${tile.points}点`}
              aria-pressed={active}
              onClick={() => onSelect(tile)}
            >
              <img src={noblePortraitUrl(tile.portrait)} alt="" />
              <span className="splender-ui-noble-copy">
                <b>
                  {name} ・ {tile.points}点
                </b>
                <span className="splender-ui-noble-requirements">
                  {tile.requirements.map(({ kind, cards }) => (
                    <span key={kind} aria-label={`${GEM_CHIP_KINDS[kind].label} ${cards}枚`}>
                      <SplenderGemMark kind={kind} />
                      {cards}
                    </span>
                  ))}
                </span>
              </span>
              {active && <span className="splender-ui-noble-selected">選択中</span>}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="splender-ui-button splender-ui-primary"
        disabled={!selectedChoice}
        onClick={() => {
          if (selectedChoice) onConfirm(selectedChoice);
        }}
      >
        この貴族を迎える
      </button>
      {!selectedChoice && (
        <p className="splender-ui-reason" role="status">
          迎える貴族を選んでください
        </p>
      )}
      <p className="splender-ui-panel-note">
        卓上の貴族を直接クリックしても選べます。時間切れは自動で選ばれます。
      </p>
    </SplenderActionPanel>
  );
}
