// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { SPLENDER_SCENARIOS } from "../../src/app/dev-lab/splender-scenarios.ts";
import { matchView } from "../../server/core/games/splender-roulette/state.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import type {
  SplenderPublicState,
  SplenderReply,
} from "../../shared/games/splender-roulette/splender-roulette.ts";
import { SplenderRoomGame } from "../../src/games/splender-roulette/splender-live.tsx";
import { useScreenTest } from "./helpers/screen.ts";

vi.mock(
  "../../src/games/splender-roulette/table-scene.ts",
  () => import("./helpers/fake-table-scene.ts"),
);
const server = vi.hoisted(() => ({ reply: (_reply: unknown) => {} }));
vi.mock("../../src/network/splender-client.ts", () => ({
  connectSplenderSession: (
    _roomId: string,
    _name: string,
    _token: string,
    onMessage: (reply: unknown) => void,
  ) => {
    server.reply = onMessage;
    return { send: () => true, close() {} };
  },
}));

useScreenTest();

const match = () => SPLENDER_SCENARIOS.find(({ name }) => name === "予約済み")!.create();
const receive = (reply: SplenderReply) => act(async () => server.reply(reply));
const stateReply = (state: SplenderPublicState) => receive({ type: "state", state });

/** SPLENDER の試合の画面を開き、サーバーの返事を送れるようにする。 */
async function openGame() {
  await act(async () => {
    render(
      <SplenderRoomGame
        roomId="ROOM42"
        owner="red"
        host
        token="token"
        commonRoom={
          {
            owner: "red",
            role: "host",
            players: ["red", "blue"],
            floor: { phase: "game", started: true },
          } as unknown as RoomSnapshot
        }
        commonPending={false}
        commonFeedback=""
        sendCommon={() => true}
        onInvite={() => {}}
        onLeave={() => {}}
        onReturn={() => {}}
        inviteUrl="https://example.invalid/?room=ROOM42"
        leaveError={false}
      />,
    );
  });
}

test("開始を押した後にエラーが届くと、もう一度開始を押せる", async () => {
  await openGame();
  const view = matchView(match(), "red", "red", Date.now());
  const waiting: SplenderPublicState = {
    ...view,
    phase: "waiting",
    settings: { ...view.settings, npcPreferences: [] },
  };
  await stateReply(waiting);
  const start = () => screen.getByRole<HTMLButtonElement>("button", { name: "ゲーム開始" });
  assert.equal(start().disabled, false);
  await act(async () => void fireEvent.click(start()));
  assert.equal(start().disabled, true);
  await receive({ type: "error", code: "rejected" } as SplenderReply);
  assert.equal(start().disabled, false);
  // 押し直すと前のエラーの文は消え、開始中のままになる。
  await act(async () => void fireEvent.click(start()));
  assert.equal(start().disabled, true);
  await stateReply({ ...waiting, phase: "betting" });
  await stateReply({ ...waiting });
  assert.equal(start().disabled, false);
});

test("自分の手番が終わると、右の壁から開いたパネルが閉じる", async () => {
  await openGame();
  const current = match();
  const mine = matchView(current, "red", "red", Date.now());
  await stateReply(mine);
  const open = () => screen.getAllByRole("button", { name: /^予約カード1を開く/ });
  await act(async () => void fireEvent.click(open()[0]!));
  // パネルを開いている間は、手元の欄を出さない。
  assert.ok(!screen.queryByRole("complementary", { name: "手元" }));
  // 同じ手番の状態が届いても、閉じない。
  await stateReply({ ...mine });
  assert.ok(!screen.queryByRole("complementary", { name: "手元" }));
  await stateReply({ ...mine, active: "blue" });
  await stateReply({ ...mine });
  assert.ok(screen.getByRole("complementary", { name: "手元" }));
  // 通信が切れた時も、手番の操作はできなくなるので閉じる(つながり直しても開き直さない)。
  await act(async () => void fireEvent.click(open()[0]!));
  await receive({ type: "error", code: "disconnected" } as SplenderReply);
  await stateReply({ ...mine });
  assert.ok(screen.getByRole("complementary", { name: "手元" }));
});
