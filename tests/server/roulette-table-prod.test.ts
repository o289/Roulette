// ROULETTE の卓の本番の部屋(保存と設定)と、分ける前の保存の読み直し(#247)。
// `fixtures/pre-220/` は、分ける前のコード(develop b7977d0)の本番の部屋が保存した内容。
// `fixtures/pre-231/` は、額面が4種類だった頃(今の main)の保存。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { unpackCheckpoint } from "../../server/prod/checkpoint-pack.ts";
import { defaultSplenderSettings } from "../../shared/games/splender-roulette/modes/simple.ts";
import { PRACTICE } from "../../shared/games/roulette/modes/practice.ts";
import { SIMPLE } from "../../shared/games/roulette/modes/simple.ts";
import { selectGameMode, type GameSettings } from "../../shared/games/roulette/settings.ts";
import type { RoomMessage, RoomSnapshot } from "../../shared/protocol.ts";
import { WheelPhysics } from "../../shared/games/common/wheel/wheel-physics.ts";
import { parseJsonc } from "../helpers/parse-jsonc.ts";
import bettingFourValues from "./fixtures/pre-231/roulette-betting.json" with { type: "json" };
import finishedFourValues from "./fixtures/pre-231/roulette-finished.json" with { type: "json" };
import commonGrandSeven from "./fixtures/pre-220/common-grand-seven.json" with { type: "json" };
import commonSplender from "./fixtures/pre-220/common-splender-roulette.json" with { type: "json" };
import betting from "./fixtures/pre-220/roulette-betting.json" with { type: "json" };
import finished from "./fixtures/pre-220/roulette-finished.json" with { type: "json" };
import waiting from "./fixtures/pre-220/roulette-waiting.json" with { type: "json" };
import { grandSevenSeed } from "./helpers/grand-seven.ts";
import {
  prodGrandSevenRoom,
  prodRoom,
  prodRouletteTable,
  prodSplenderRoom,
} from "./helpers/prod-room.ts";

type Round = { id: number; phase: string };
const NOW = Date.parse("2027-01-01T00:00:10Z");
const TOKEN = "00000000-0000-4000-8000-000000000000";
const BLUE_TOKEN = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  // Workers の performance.now は Date.now と同じ起点なので、テストでもそろえる。
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rouletteSeed = {
  host: "red",
  members: [
    { owner: "red", token: TOKEN },
    { owner: "blue", token: BLUE_TOKEN },
  ],
  settings: selectGameMode(undefined, PRACTICE),
  replay: false,
};

const lastState = (sent: Record<string, unknown>[]) =>
  [...sent].reverse().find((reply) => reply.state)!.state as {
    bets: unknown[];
    held: Record<string, number>;
    room: unknown;
    practice: unknown;
    round: { id: number; phase: string };
  };

test("ROULETTEの卓の保存は、同じチップをまとめた形にし、読み直すと元に戻る", async () => {
  const table = await prodRouletteTable();
  assert.equal((await table.start(rouletteSeed)).status, 204);
  const player = await table.connect(TOKEN);
  player.send({
    type: "place",
    roundId: lastState(player.sent).round.id,
    betId: "straight:1",
    values: Array(30).fill(5),
  });
  await vi.advanceTimersByTimeAsync(0);
  const { bets, held, round, room, practice } = lastState(player.sent);
  assert.equal(bets.length, 30);
  assert.equal(round.phase, "open");
  assert.match(JSON.stringify(table.saved()), /"\$run"/);
  const restored = await prodRouletteTable(structuredClone(table.saved()));
  const again = await restored.connect(TOKEN);
  const reloaded = lastState(again.sent);
  assert.deepEqual(reloaded.bets, bets);
  assert.deepEqual(reloaded.held, held, "手持ち");
  assert.deepEqual(reloaded.round, round, "段階");
  assert.deepEqual(reloaded.room, room, "部屋の段階と設定");
  assert.deepEqual(reloaded.practice, practice, "確定の状態");
});

const splenderSeed = () => ({
  host: "red",
  members: [
    { id: "red", token: TOKEN, name: "ホスト" },
    { id: "blue", token: BLUE_TOKEN, name: "参加者" },
  ],
  settings: defaultSplenderSettings(),
});

const games = [
  ["ROULETTE", () => prodRouletteTable(), () => rouletteSeed],
  ["SPLENDER", () => prodSplenderRoom(), splenderSeed],
  ["GRAND SEVEN", () => prodGrandSevenRoom(), () => grandSevenSeed()],
] as const;

for (const [name, open, seed] of games) {
  test(`開始の時の保存に失敗すると、専用の部屋の開始も失敗する(${name})`, async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const room = await open();
    room.storage.failing = true;
    const started = await Promise.resolve()
      .then(() => room.start(seed()))
      .then(
        (response) => (response as unknown as { status: number }).status === 204,
        () => false,
      );
    assert.equal(started, false);
    assert.ok(logged.mock.calls.some((entry) => entry.some((value) => value instanceof Error)));
    // 始めた試合は残さない。
    assert.equal(((await room.status()) as { phase: string | null }).phase, null);
  });
}

test("専用の部屋の保存に失敗すると、理由が記録に残る(ROULETTE)", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const table = await prodRouletteTable();
  await table.start(rouletteSeed);
  const player = await table.connect(TOKEN);
  table.storage.failing = true;
  player.send({
    type: "place",
    roundId: lastState(player.sent).round.id,
    betId: "straight:1",
    values: [5],
  });
  await vi.advanceTimersByTimeAsync(0);
  assert.ok(logged.mock.calls.some((entry) => entry.some((value) => value instanceof Error)));
});

test("専用の部屋の保存に失敗すると、理由が記録に残る(SPLENDER)", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const table = await prodSplenderRoom();
  await table.start(splenderSeed());
  table.storage.failing = true;
  await table.connect(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  assert.ok(logged.mock.calls.some((entry) => entry.some((value) => value instanceof Error)));
});

test("専用の部屋の保存に失敗すると、理由が記録に残る(GRAND SEVEN)", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const table = await prodGrandSevenRoom();
  await table.start(grandSevenSeed());
  table.storage.failing = true;
  await table.connect((grandSevenSeed().members[0] as { token: string }).token);
  await vi.advanceTimersByTimeAsync(0);
  assert.ok(logged.mock.calls.some((entry) => entry.some((value) => value instanceof Error)));
});

type SplenderSaved = { match: { players: { bets: object[] }[] } };

test("SPLENDER の専用の部屋の保存は、同じチップをまとめた形にし、読み直すと元に戻る", async () => {
  const first = await prodSplenderRoom();
  await first.start(splenderSeed());
  // SPLENDER の今の BET の番号はまとまらない形なので、連番のチップを保存に足して確かめる。
  const checkpoint = unpackCheckpoint(first.saved()) as SplenderSaved;
  const bets = [0, 1, 2].map((index) => ({
    id: `chips:${index}`,
    owner: "red",
    betId: "straight:1",
    asset: "coin",
    amount: 5,
    values: [5],
  }));
  checkpoint.match.players[0]!.bets = structuredClone(bets);

  const restored = await prodSplenderRoom(checkpoint);
  await restored.connect(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  assert.match(JSON.stringify(restored.saved()), /"\$run"/);

  const again = await prodSplenderRoom(structuredClone(restored.saved()));
  await again.connect(TOKEN);
  await vi.advanceTimersByTimeAsync(0);
  assert.deepEqual((unpackCheckpoint(again.saved()) as SplenderSaved).match.players[0]!.bets, bets);
});

test("本番の設定は、ROULETTEの卓の結び付けと移行を足し、今までの移行を変えない", () => {
  const config = parseJsonc(
    readFileSync(new URL("../../server/prod/wrangler.jsonc", import.meta.url), "utf8"),
  ) as {
    durable_objects: { bindings: { name: string; class_name: string }[] };
    migrations: { tag: string; new_sqlite_classes: string[] }[];
  };
  const classes = Object.fromEntries(
    config.durable_objects.bindings.map((binding) => [binding.name, binding.class_name]),
  );
  assert.equal(classes.ROOMS, "RouletteRoom");
  assert.equal(classes.ROULETTE_ROOMS, "RouletteTableRoom");
  assert.deepEqual(config.migrations.slice(0, 3), [
    { tag: "v1", new_sqlite_classes: ["RouletteRoom"] },
    { tag: "v2", new_sqlite_classes: ["SplenderRouletteRoom"] },
    { tag: "v3", new_sqlite_classes: ["GrandSevenRoom"] },
  ]);
  const added = config.migrations
    .slice(3)
    .filter((migration) => migration.new_sqlite_classes.includes("RouletteTableRoom"));
  assert.equal(added.length, 1);
  assert.equal(new Set(config.migrations.map(({ tag }) => tag)).size, config.migrations.length);
});

const latest = (sent: RoomMessage[]) =>
  ([...sent].reverse().find((message) => message.type === "state" || message.type === "joined") as
    | { state: RoomSnapshot }
    | undefined)!.state;

/** 卓へ移る ROULETTE の項目。共通の部屋の保存に残ってはいけない。 */
const TABLE_ONLY = [
  "ledger",
  "room",
  "wheel",
  "settlement",
  "deathmatch",
  "practice",
  "statistics",
  "bluff",
];

const tableOnly = (saved: unknown) => {
  const { state } = unpackCheckpoint(saved) as { state: object };
  return TABLE_ONLY.filter((key) => key in state);
};

type Saved = {
  state: {
    floor: { settings?: object };
    sessions: Record<string, string>;
    npcs?: object;
    room: { settings: object };
  };
};

for (const [name, fixture] of [
  ["BETの受付中", betting],
  ["額面が4種類の頃のBETの受付中", bettingFourValues],
  ["額面が4種類の頃の結果の画面", finishedFourValues],
  ["結果の画面", finished],
  ["待機中", waiting],
] as const) {
  test(`公開前の形で保存した ROULETTE の試合中の部屋は、席、NPC、ルール設定を残して待機に戻り、始め直せる(${name})`, async () => {
    const saved = fixture as unknown as Saved;
    const room = await prodRoom({ name: "ABC123", saved: structuredClone(saved) });
    const host = await room.connect(TOKEN);
    const state = () => latest(host.sent);
    assert.equal(state().role, "host");
    assert.equal(state().floor?.phase, "floor");
    assert.ok(!state().floor?.started, "試合中の印が消える");
    // #246 より後の保存は、待機中に選んだ設定が floor にある。それより前は room にある。
    assert.deepEqual(
      state().floor?.settings,
      saved.state.floor.settings ?? saved.state.room.settings,
    );
    assert.deepEqual(Object.keys(state().npcs ?? {}), Object.keys(saved.state.npcs ?? {}));
    const guest = await room.connect(saved.state.sessions.blue);
    assert.equal(latest(guest.sent).owner, "blue", "同じ席に戻れる");
    await vi.advanceTimersByTimeAsync(0);
    assert.deepEqual(tableOnly(room.saved()), [], "共通の部屋に、ROULETTE の項目が残る");

    host.send({ type: "startGame", roundId: state().round.id });
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(state().floor?.started, true);
    assert.equal((state() as unknown as { room: { phase: string } }).room.phase, "playing");
    assert.equal((await room.table.status()).phase, "playing");
  });
}

for (const [name, fixture] of [
  ["SPLENDER", commonSplender],
  ["GRAND SEVEN", commonGrandSeven],
] as const) {
  test(`公開前の形で保存した SPLENDER と GRAND SEVEN の試合中の共通の部屋は、同じ試合に戻れる(${name})`, async () => {
    const saved = fixture as unknown as Saved;
    const room = await prodRoom({ name: "ABC123", saved: structuredClone(saved) });
    const host = await room.connect(TOKEN);
    assert.deepEqual(latest(host.sent).floor, saved.state.floor);
    const guest = await room.connect(saved.state.sessions.blue);
    assert.equal(latest(guest.sent).owner, "blue");
    await vi.advanceTimersByTimeAsync(0);
    assert.deepEqual(tableOnly(room.saved()), [], "ROULETTE の項目が残る");
    const requests = [...room.splenderRequests, ...room.grandSevenRequests];
    assert.ok(!requests.includes("/reset"), "専用の部屋の試合を片付けた");
  });
}

const practiceSettings = selectGameMode(undefined, PRACTICE);

type Prod = Awaited<ReturnType<typeof prodRoom>>;

/** 2人の部屋で、指定した設定の試合を始める。 */
async function startedRoom(settings: GameSettings) {
  const room = await prodRoom({ name: "ABC123" });
  await room.create(TOKEN);
  const host = await room.connect(TOKEN);
  const guest = await room.connect();
  const id = () => latest(host.sent).round.id;
  host.send({ type: "updateSelectedGameSettings", gameId: "roulette", roundId: id(), settings });
  host.send({ type: "startGame", roundId: id() });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal((await room.table.status()).phase, "playing");
  return { room, host, guest, id };
}

const leaveAndAbort = async (game: {
  room: Prod;
  host: Awaited<ReturnType<Prod["connect"]>>;
  guest: Awaited<ReturnType<Prod["connect"]>>;
  id(): number;
}) => {
  game.guest.send({ type: "leave" });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(game.guest.sent.at(-1)?.type, "left");
  game.host.send({ type: "abortMatch" });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(latest(game.host.sent).floor?.phase, "floor");
  assert.ok(!latest(game.host.sent).floor?.started);
  assert.ok(game.room.tableRequests.includes("/leave"));
  assert.ok(game.room.tableRequests.includes("/abort"));
};

test("本番でも、練習のゲストの退出と中止が、卓の /leave と /abort を通る", async () => {
  await leaveAndAbort(await startedRoom(practiceSettings));
});

test("卓に試合がない時も、退出と練習の終了ができる(本番: 卓を片付けた後)", async () => {
  const game = await startedRoom(practiceSettings);
  await game.room.table.reset();
  await leaveAndAbort(game);
});

for (const [name, lose] of [
  [
    "順位戦の再戦では、ROULETTEの卓はNPCの性格を引き継ぎ、つながっている人の接続を切らない(本番: /next で始める)",
    false,
  ],
  ["卓への /next の返事が届かない時は、/status で聞き直して、再戦を成立させる(本番)", true],
] as const)
  test(
    name,
    async () => {
      // ホイールの回転まで進める。準備(WASM)は本物の非同期なので setImmediate は偽物にせず、
      // ホイールが時間を測る performance は偽物の時計に合わせる(prod-room-round と同じ)。
      await (await WheelPhysics.create("european")).dispose();
      vi.restoreAllMocks();
      vi.useRealTimers();
      vi.useFakeTimers({
        toFake: [
          "Date",
          "performance",
          "setTimeout",
          "clearTimeout",
          "setInterval",
          "clearInterval",
        ],
      });
      const simple = selectGameMode(undefined, SIMPLE);
      const game = await startedRoom({
        ...simple,
        values: { ...simple.values, rounds: 3 },
      } as GameSettings);
      const { room, host, guest, id } = game;
      const table = () => latest(host.sent) as unknown as { room: { phase: string }; round: Round };
      // 3ラウンドを遊び、順位戦の結果の画面にする。
      for (let step = 0; step < 3000 && table().round.phase !== "finished"; step++) {
        const { id: roundId, phase } = table().round;
        if (phase === "open" && step % 20 === 0)
          for (const player of [host, guest]) {
            player.send({ type: "place", roundId, betId: "straight:1", values: [500] });
            player.send({ type: "confirmBet", roundId });
          }
        await vi.advanceTimersByTimeAsync(500);
        await new Promise((resolve) => setImmediate(resolve));
        await room.wake();
      }
      assert.equal(table().round.phase, "finished");
      const joined = () => guest.sent.filter((message) => message.type === "joined").length;
      const before = joined();
      if (lose) room.lost.add("/next");

      host.send({ type: "rematch", roundId: id() });
      await vi.advanceTimersByTimeAsync(0);
      assert.equal(table().room.phase, "playing");
      assert.equal(latest(guest.sent).floor?.started, true);
      assert.equal(
        (latest(guest.sent) as unknown as { room: { phase: string } }).room.phase,
        "playing",
      );
      assert.equal(joined(), before, "入り直しになっている");
      assert.ok(room.tableRequests.includes("/next"));
      assert.equal(room.tableRequests.filter((path) => path === "/start").length, 1);
      assert.equal(room.tableRequests.includes("/status"), lose);
      assert.equal(typeof ((await room.table.status()) as { request?: number }).request, "number");
      const answered = [...host.sent].reverse().find((message) => message.type === "state");
      assert.equal(answered?.type === "state" && answered.accepted, "rematch");
    },
    60_000,
  );

test("SPLENDER と GRAND SEVEN の専用の部屋の /status は、段階だけを返す", async () => {
  const splender = await prodSplenderRoom();
  await splender.start(splenderSeed());
  assert.deepEqual(Object.keys(await splender.status()), ["phase"]);
  const grandSeven = await prodGrandSevenRoom();
  await grandSeven.start(grandSevenSeed());
  assert.deepEqual(Object.keys(await grandSeven.status()), ["phase"]);
});
