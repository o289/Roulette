import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createRoom } from "../../server/core/room/room-service.ts";
import { createWaitingRoomState } from "../../server/core/room/room-state.ts";
import { NPC_TRAITS } from "../../server/core/games/grand-seven/npc.ts";
import { traits } from "../../server/core/games/roulette/modes/deathmatch/npc-strategy.ts";
import { profile } from "../../server/core/games/roulette/modes/bluff/npc-strategy.ts";
import { TENDENCIES } from "../../server/core/games/splender-roulette/npc.ts";
import { CASINO_FLOOR_GAMES, type EnterableGameId } from "../../shared/casino-games.ts";
import { NPC_PERSONALITIES, NPC_RISK_ORDER } from "../../shared/games/common/npc.ts";
import {
  GAME_MODES,
  selectGameMode,
  type GameModeDefinition,
} from "../../shared/games/roulette/settings.ts";

/** 入れるゲームの、リスクを表す数値。ゲームを足して書き忘れると、型の検査が失敗する。 */
const RISK_VALUES = {
  roulette: {
    "deathmatch share": (name) => traits[name].share,
    "bluff stake": (name) => profile[name].stake,
    "bluff risk": (name) => profile[name].risk,
  },
  "splender-roulette": { risk: (name) => TENDENCIES[name].risk },
  "grand-seven": { risk: (name) => NPC_TRAITS[name].risk },
} satisfies Record<
  EnterableGameId | "grand-seven",
  Record<string, (name: keyof typeof NPC_PERSONALITIES) => number>
>;

test("各ゲームのNPCのリスクの数値は、堅実 < バランス < 戦略 < 攻撃 < ギャンブラーの順になる", () => {
  assert.deepEqual(
    [...NPC_RISK_ORDER],
    ["cautious", "balanced", "strategic", "aggressive", "gambler"],
  );
  assert.deepEqual([...NPC_RISK_ORDER].sort(), Object.keys(NPC_PERSONALITIES).sort());
  for (const [game, values] of Object.entries(RISK_VALUES)) {
    for (const [label, read] of Object.entries(values)) {
      const risks = NPC_RISK_ORDER.map(read);
      risks.slice(1).forEach((risk, index) => {
        assert.ok(risk > risks[index]!, `${game} ${label}: ${risks.join(" < ")}`);
      });
    }
  }
});

type SoloCase = { mode?: GameModeDefinition; npcs: number };

/** 人1人で始める組み合わせ。練習モードは対象外。BLUFF は最少3人。 */
const SOLO_CASES = {
  roulette: GAME_MODES.filter(({ id }) => id !== "practice").map((mode) => ({
    mode,
    npcs: mode.id === "bluff" ? 2 : 1,
  })),
  "splender-roulette": [{ npcs: 1 }],
  "grand-seven": [{ npcs: 1 }],
} satisfies Record<EnterableGameId, readonly SoloCase[]>;

/** ホスト1人の部屋で、フロアからゲームに入り、NPCを足して開始を頼む。 */
async function startSolo(gameId: EnterableGameId, { mode, npcs }: SoloCase) {
  const token = crypto.randomUUID();
  const state = createWaitingRoomState(token);
  let externalNpcs = 0;
  const room = createRoom(state, undefined, {
    casinoGames: {
      "splender-roulette": {
        start(seed) {
          externalNpcs = seed.settings.npcPreferences.length;
        },
        canReturn: () => true,
        reset() {},
      },
      "grand-seven": {
        start(seed) {
          externalNpcs = Object.keys(seed.npcs ?? {}).length;
        },
        canReturn: () => true,
        reset() {},
      },
    },
  });
  room.bindRoundDriver({ after: () => () => {}, playRound() {}, prepareBluff() {} });
  const errors: unknown[] = [];
  const connection = room.connect((message) => {
    if (message.type === "error") errors.push(message);
  });
  const send = (value: Record<string, unknown>) =>
    connection.receive(JSON.stringify({ ...value, roundId: state.round.id }));
  send({ type: "join", token });
  send({ type: "enterGame", gameId, transitionId: 1 });
  send({ type: "gameReady", transitionId: 1 });
  if (mode) send({ type: "updateSettings", settings: selectGameMode(undefined, mode) });
  for (let count = 0; count < npcs; count++) send({ type: "addNpc" });
  send({ type: "startSelectedGame", gameId });
  await new Promise((resolve) => setImmediate(resolve));
  return {
    errors,
    // 試合に入った NPC の数。ROULETTE は参加者から人1人を引き、専用卓は渡された性格の数。
    joinedNpcs: state.deathmatch ? Object.keys(state.deathmatch.players).length - 1 : externalNpcs,
    mode: state.room?.settings.mode,
    started:
      state.floor.phase === "game" && (state.floor.started || state.room?.phase === "playing"),
  };
}

test("入れるゲームは、全部が人1人 + NPCで開始できる", async () => {
  assert.deepEqual(
    Object.keys(SOLO_CASES).sort(),
    CASINO_FLOOR_GAMES.filter(({ enterable }) => enterable)
      .map(({ id }) => id as string)
      .sort(),
  );
  for (const [gameId, cases] of Object.entries(SOLO_CASES)) {
    for (const entry of cases as readonly SoloCase[]) {
      const result = await startSolo(gameId as EnterableGameId, entry);
      const label = `${gameId} ${entry.mode?.id ?? ""}`;
      assert.deepEqual(result.errors, [], label);
      assert.equal(result.started, true, label);
      assert.equal(result.joinedNpcs, entry.npcs, label);
      if (entry.mode) assert.equal(result.mode, entry.mode.id, label);
    }
  }
});
