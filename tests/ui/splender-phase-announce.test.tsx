// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { test, vi } from "vite-plus/test";
import {
  PHASE_ANNOUNCE_MS,
  type SplenderPhase,
  type SplenderPublicState,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import {
  SplenderPhaseAnnounce,
  usePhaseAnnouncement,
} from "../../src/games/splender-roulette/splender-phase-announce.tsx";
import { useScreenTest } from "./helpers/screen.ts";

useScreenTest();

function Screen({ phase, connecting }: { phase: SplenderPhase; connecting: boolean }) {
  const audio = useRef<AudioContext | null>(null);
  // 部屋の状態は、届くたびに新しいオブジェクトになる。
  const state = {
    phase,
    round: 2,
    active: "red",
    me: "red",
    players: [],
  } as unknown as SplenderPublicState;
  return <SplenderPhaseAnnounce item={usePhaseAnnouncement(state, connecting)} audio={audio} />;
}

test("BET受付に変わると、BETの案内が1回だけ出る", () => {
  vi.useFakeTimers();
  try {
    const view = render(<Screen phase="betweenRounds" connecting={false} />);
    assert.ok(!screen.queryByRole("status"));
    view.rerender(<Screen phase="betting" connecting={false} />);
    assert.match(screen.getByRole("status").textContent!, /BET PHASE/);
    assert.equal(screen.getAllByRole("status").length, 1);
    act(() => void vi.advanceTimersByTime(PHASE_ANNOUNCE_MS));
    assert.ok(!screen.queryByRole("status"));
    view.rerender(<Screen phase="betting" connecting={false} />);
    assert.ok(!screen.queryByRole("status"));
    // 2回目以降の案内も出る。
    view.rerender(<Screen phase="payout" connecting={false} />);
    view.rerender(<Screen phase="choosing" connecting={false} />);
    assert.match(screen.getByRole("status").textContent!, /SPLENDER PHASE/);
    act(() => void vi.advanceTimersByTime(PHASE_ANNOUNCE_MS));
    view.rerender(<Screen phase="betweenRounds" connecting={false} />);
    view.rerender(<Screen phase="betting" connecting={false} />);
    assert.match(screen.getByRole("status").textContent!, /BET PHASE/);
  } finally {
    vi.useRealTimers();
  }
});

test("つなぎ直した直後は、古い移り変わりを案内しない", () => {
  const view = render(<Screen phase="betweenRounds" connecting={false} />);
  view.rerender(<Screen phase="betweenRounds" connecting />);
  // 本番は、新しい段階と「接続済み」が同時に届く。
  view.rerender(<Screen phase="betting" connecting={false} />);
  assert.ok(!screen.queryByRole("status"));
  view.rerender(<Screen phase="payout" connecting={false} />);
  view.rerender(<Screen phase="choosing" connecting={false} />);
  assert.match(screen.getByRole("status").textContent!, /SPLENDER PHASE/);
});
