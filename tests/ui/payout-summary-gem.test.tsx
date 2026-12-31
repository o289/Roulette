// @vitest-environment jsdom
import assert from "node:assert/strict";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { test, vi } from "vite-plus/test";
import { SPLENDER_SCENARIOS } from "../../src/app/dev-lab/splender-scenarios.ts";
import { matchView } from "../../server/core/games/splender-roulette/state.ts";
import type { RoomSnapshot } from "../../shared/protocol.ts";
import { SplenderRoomGame } from "../../src/games/splender-roulette/splender-live.tsx";
import SplenderPayoutSummaryDemo from "../../src/app/dev-lab/demos/splender-roulette/splender-payout-summary.tsx";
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

/** 本番の SPLENDER の画面を、宝石を賭けた配当の段階で開く。 */
async function openPayout() {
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
  const match = SPLENDER_SCENARIOS.find(({ name }) => name === "予約済み")!.create();
  const view = matchView(match, "red", "red", Date.now());
  await act(async () =>
    server.reply({
      type: "state",
      state: {
        ...view,
        phase: "payout",
        pocket: 17,
        settlements: [{ owner: "red", asset: "ruby", stake: 2, payout: 6 }],
      },
    }),
  );
}

test("精算表の宝石の行は、宝石の画像を出し、コインの行は画像を出さない", async () => {
  render(<SplenderPayoutSummaryDemo />);
  fireEvent.click(screen.getByRole("button", { name: "精算表を再生" }));
  const images = await screen.findAllByRole("img", { name: "ruby" });
  assert.equal(images[0].getAttribute("src"), "/splender-roulette/gems/ruby.png");
  // 宝石の行は2つで、BET、戻り、手持ちのうち0でない所に画像が出る。
  assert.equal(images.length, 5);
  assert.equal(screen.getByRole("table").querySelectorAll("img").length, 5);
  cleanup();

  // 本番の画面でも、宝石の行に画像が出る。
  await openPayout();
  const table = await screen.findByRole("table");
  const live = table.querySelectorAll('img[alt="ruby"]');
  assert.ok(live.length > 0);
  assert.equal(live[0].getAttribute("src"), "/splender-roulette/gems/ruby.png");
});
