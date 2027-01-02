// @vitest-environment jsdom
// Issue #231: 両替の受け取る側、練習モードの2.5のボタン、順位表の端数。
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as THREE from "three";
import { beforeEach, test, vi } from "vite-plus/test";
import { CHIP_COLOR_RANGES } from "../helpers/chip-colors.ts";
import { BetAmountControls } from "../../src/games/common/presentation/bet-amount-controls.tsx";
import { ChipExchangeDialog } from "../../src/games/common/presentation/chip-exchange-dialog.tsx";
import { RankedLeaderboard } from "../../src/games/roulette/presentation/standings/ranked-presentation.tsx";
import { RouletteGame } from "../../src/games/roulette/roulette-game.tsx";
import type { RoomSession } from "../../src/game/use-room-session.ts";
import { serverNow } from "../../src/network/server-clock.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type { DeathmatchState } from "../../shared/games/roulette/public-room-state.ts";
import { tableScene } from "./helpers/fake-integrated-scene.ts";
import { rouletteLink } from "./helpers/roulette-link.ts";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/roulette/scene/integrated-scene.ts",
  () => import("./helpers/fake-integrated-scene.ts"),
);

useScreenTest();

beforeEach(() => {
  tableScene.reset();
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  document.elementFromPoint = () => null;
});

const held = (count: number) =>
  ({
    2.5: count,
    5: count,
    10: count,
    25: count,
    100: count,
    500: count,
    1000: count,
  }) as never;

const namesEnding = (suffix: string) =>
  screen
    .queryAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "")
    .filter((name) => name.endsWith(suffix))
    .map((name) => name.slice(0, -suffix.length));

test("両替の受け取る側に2.5は出ない(両替の画面)", () => {
  render(
    <ChipExchangeDialog
      owner="red"
      held={held(100)}
      selection={[]}
      assets={164_250}
      pending={false}
      onExchange={() => true}
      onDismiss={() => {}}
    />,
  );
  const all = ["2.5", "5", "10", "25", "100", "500", "1,000"];
  assert.deepEqual(namesEnding("を両替元に選択"), all);
  for (const from of all) {
    fireEvent.click(screen.getByRole("button", { name: `${from}を両替元に選択` }));
    assert.deepEqual(
      namesEnding("を両替先に選択"),
      all.filter((value) => value !== "2.5" && value !== from),
      `両替元 ${from}`,
    );
  }
  cleanup();
});

test("練習モードでは、2.5を賭けられる(額面ボタンから置く)", async () => {
  const send = vi.fn((_command: unknown) => true);
  const link = rouletteLink(send, () => {});
  const state = {
    round: { id: 1, phase: "open" },
    wheel: null,
    settlement: null,
    bets: [],
    owner: "red",
    held: held(0),
    role: "host",
    players: ["red", "blue"],
    room: { phase: "playing", settings: { mode: "practice", values: {} } },
    practice: { confirmed: [], roundNumber: 1, playerCount: 2 },
  } as unknown as RoomSnapshot;
  const session = {
    entry: { roomId: "ABC123", connectDedicated: link.connect },
    roomStatus: "",
    setRoomStatus: vi.fn(),
    roomPending: false,
    chipLimited: false,
    replaced: false,
    returnGate: { request: vi.fn(), reset: vi.fn(), settle: vi.fn() },
    connection: { current: { abortMatch: vi.fn() } },
    listen: () => () => {},
    send,
    room: link.split(state).common,
  } as unknown as RoomSession;
  await act(async () => {
    render(<RouletteGame session={session} reportScene={vi.fn()} memory={{}} />);
  });
  await link.deliver(link.split(state).table);
  const add = screen.getByRole<HTMLButtonElement>("button", { name: "2.5のコインを追加" });
  assert.equal(add.disabled, false);
  fireEvent.click(add);
  const board = screen.getByLabelText("ルーレットテーブル統合3Dシーン");
  await act(async () => {
    fireEvent.pointerDown(board, { pointerId: 1, isPrimary: true, button: 0 });
  });
  await act(async () => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  });
  assert.deepEqual(send.mock.calls, [[{ type: "place", betId: "straight:17", values: [2.5] }]]);
});

test("BLUFF の順位表で、102.5がそのまま出る", () => {
  const row = (owner: "red" | "blue", rank: number, assets: number) => ({
    owner,
    rank,
    assets,
    totalBet: 0,
    eliminated: false,
  });
  const match = {
    roundNumber: 2,
    players: {},
    competition: {
      roundLimit: 10,
      initialFunds: 5_000,
      settledRounds: 1,
      standings: [row("blue", 1, 5_102.5), row("red", 2, 102.5)],
      presentation: {
        kind: "standings",
        id: 1,
        // 増える演出が終わった後の時刻。
        startsAt: serverNow() - 10_000,
        endsAt: serverNow(),
        previous: [row("red", 1, 5_000), row("blue", 2, 5_000)],
      },
    },
  } as unknown as DeathmatchState;
  render(<RankedLeaderboard match={match} owner="red" visible />);
  const list = within(screen.getByLabelText("順位表")).getAllByRole("listitem");
  assert.equal(list[0]!.querySelector("b")!.textContent, "5,102.5");
  assert.equal(list[1]!.querySelector("b")!.textContent, "102.5");
});

/** 画面のチップの見本ごとの色。いちばん近い `--chip-color` の指定を読む。 */
function swatchColors(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>(".bet-value-chip")].map((chip) => {
    let element: HTMLElement | null = chip;
    while (element && !element.style.getPropertyValue("--chip-color"))
      element = element.parentElement;
    assert.ok(element, `${chip.textContent} の色の指定がある`);
    return {
      value: Number(chip.textContent!.replaceAll(",", "")),
      color: element.style.getPropertyValue("--chip-color").trim(),
    };
  });
}

function assertColorByValue(swatches: ReturnType<typeof swatchColors>) {
  for (const { value, color } of swatches) {
    const [, name, matches] = CHIP_COLOR_RANGES.find(([amount]) => amount === value)!;
    const hsl = { h: 0, s: 0, l: 0 };
    new THREE.Color(color).getHSL(hsl, THREE.SRGBColorSpace);
    assert.ok(matches(hsl.h * 360, hsl.s, hsl.l), `${value} は${name}: ${color}`);
  }
}

test("額面ボタンと両替のチップの色は、人が違っても金額で決まる", () => {
  for (const owner of ["red", "blue"] as const) {
    const buttons = render(
      <BetAmountControls
        owner={owner}
        held={held(1)}
        selection={[]}
        locked={false}
        dragging={false}
        canUndo={false}
        onAdd={() => {}}
        onUndo={() => {}}
        onClear={() => {}}
      />,
    );
    const onButtons = swatchColors(buttons.container);
    assert.deepEqual(
      onButtons.map(({ value }) => value),
      [2.5, 5, 10, 25, 100, 500, 1000],
    );
    assertColorByValue(onButtons);
    cleanup();

    const dialog = render(
      <ChipExchangeDialog
        owner={owner}
        held={held(100)}
        selection={[]}
        assets={164_250}
        pending={false}
        onExchange={() => true}
        onDismiss={() => {}}
      />,
    );
    const inDialog = swatchColors(dialog.container);
    assert.ok(inDialog.length >= 7);
    assertColorByValue(inDialog);
    cleanup();
  }
});
