// @vitest-environment jsdom
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, test, vi } from "vite-plus/test";
import { EntryView } from "../../src/features/lobby/entry-view.tsx";
import { goToReception } from "./helpers/entry.ts";
import { useScreenTest } from "./helpers/screen.ts";

const room = vi.hoisted(() => ({ createRoom: vi.fn(), enterRoom: vi.fn() }));
vi.mock("../../src/network/room-client.ts", () => ({
  ...room,
  RoomAdmissionError: class extends Error {},
}));

// 今の入口は3Dなので、jsdom では、すぐ受付に着く代わりの部品を使う。
vi.mock("../../src/features/lobby/entrance-scene.ts", () => ({
  EntranceScene: class {
    constructor(
      _viewport: unknown,
      private readonly onPhase: (phase: string) => void,
      private readonly onLayout: (layout: object) => void,
    ) {}
    async load() {}
    enter() {
      this.onPhase("reception");
      this.onLayout({ create: {}, join: {} });
    }
    isDoorAt() {
      return false;
    }
    dispose() {}
  },
}));

useScreenTest();

const entered = { roomId: "ABC234", connection: { close() {} } };
beforeEach(() => {
  room.createRoom.mockReset().mockResolvedValue({ roomId: "ABC234", token: "token" });
  room.enterRoom.mockReset().mockResolvedValue(entered);
});

/** 入口を表示して、受付まで進む。 */
async function openReception(invitedRoomId: string | null = null) {
  const onEnter = vi.fn();
  render(<EntryView onEnter={onEnter} invitedRoomId={invitedRoomId} />);
  await goToReception();
  return onEnter;
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const roomIdInput = () => screen.getByRole<HTMLInputElement>("textbox", { name: "部屋ID" });
const typeRoomId = (value: string) => fireEvent.change(roomIdInput(), { target: { value } });

test("「部屋を作成」を押すと、部屋を作って入室する", async () => {
  const onEnter = await openReception();
  click("部屋を作成");
  await vi.waitFor(() => assert.deepEqual(onEnter.mock.calls, [[entered]]));
  assert.equal(room.createRoom.mock.calls.length, 1);
  assert.equal(room.enterRoom.mock.calls[0]![0], "ABC234");
  assert.equal(room.enterRoom.mock.calls[0]![2], "token");
});

test("部屋IDを入れて参加すると、入室する", async () => {
  const onEnter = await openReception();
  click("部屋に参加");
  typeRoomId("XYZ789");
  click("参加する");
  await vi.waitFor(() => assert.deepEqual(onEnter.mock.calls, [[entered]]));
  assert.equal(room.enterRoom.mock.calls[0]![0], "XYZ789");
  assert.equal(room.createRoom.mock.calls.length, 0);
});

test("部屋IDの形が違うと、確認の文が出て、入室しない", async () => {
  const onEnter = await openReception();
  click("部屋に参加");
  typeRoomId("あいう");
  click("参加する");
  assert.ok(screen.getByText("部屋IDを確認してください。"));
  assert.equal(room.enterRoom.mock.calls.length, 0);
  assert.equal(onEnter.mock.calls.length, 0);
});

test("接続に失敗すると、失敗の文が出て、もう一度押せる", async () => {
  room.enterRoom.mockRejectedValue(new Error("切断"));
  await openReception();
  click("部屋を作成");
  assert.ok(await screen.findByText("部屋に接続できませんでした。時間をおいてお試しください。"));
  assert.equal(
    screen.getByRole<HTMLButtonElement>("button", { name: "部屋を作成" }).disabled,
    false,
  );
});

test("招待のURLから開くと、参加の入力欄に部屋IDが入っている", async () => {
  await openReception("ABC234");
  click("部屋に参加");
  assert.equal(roomIdInput().value, "ABC234");
});
