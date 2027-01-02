import * as THREE from "three";
import { tableCameraEase } from "../common/scene/table-camera-ease.ts";
import { TABLE_ANCHORS } from "../common/scene/table-model.ts";
import { JEWELRY_WHEEL_SCALE } from "../../../shared/games/common/roulette.ts";
import tableLayout from "./splender-table-layout.json" with { type: "json" };

export const SPLENDER_TABLE_LAYOUT = tableLayout;
export const SPLENDER_VIEWS = {
  table: "卓全体",
  wheel: "ルーレット",
  board: "ベット盤",
  market: "カード市場",
  gems: "宝石",
  nobles: "貴族",
  splender: "SPLENDERエリア",
} as const;

export type SplenderView = keyof typeof SPLENDER_VIEWS;
type Focus = SplenderView | "result";
type Placement = [number, number, number];
type CameraFrame = Readonly<{
  center: Placement;
  offset: Placement;
  up?: Placement;
  width: number;
  height: number;
}>;

export const DEMO_PHASES = {
  waiting: { label: "待機", focus: "table" },
  betting: { label: "BET受付", focus: "board" },
  noMoreBet: { label: "BET締め切り", focus: "board", locked: true },
  spinning: { label: "ルーレット回転・落下", focus: "wheel", locked: true },
  result: { label: "結果発表", focus: "result", locked: true },
  payout: { label: "回収・配当", focus: "board", locked: true },
  choosing: { label: "アクション選択", focus: "table" },
  takingGems: { label: "宝石獲得", focus: "gems", locked: true },
  buying: { label: "カード購入", focus: "market", locked: true },
  reserving: { label: "カード予約", focus: "market", locked: true },
  upgrading: { label: "割引強化", focus: "table", locked: true },
  takingNoble: { label: "貴族獲得", focus: "nobles", locked: true },
  betweenRounds: { label: "ラウンド間の待機", focus: "table" },
} as const satisfies Record<string, { label: string; focus: Focus; locked?: boolean }>;

export type TablePreviewPhase = keyof typeof DEMO_PHASES;
export function canSwitchTableView(phase: TablePreviewPhase) {
  const event = DEMO_PHASES[phase];
  return !("locked" in event && event.locked);
}

const wheelDiameter = TABLE_ANCHORS.wheel.radius * JEWELRY_WHEEL_SCALE * 2;
const top: Placement = [0, 0, -1];
const { wheel, board, market, gems, outline } = SPLENDER_TABLE_LAYOUT;
const nobleCenter = market.nobles.firstX + ((market.nobles.count - 1) * market.nobles.pitch) / 2;

/** 山札(左端)から、いちばん長い列の右端まで。 */
const cardsCenter = {
  x: market.deckX + (Math.max(...market.rows.map((row) => row.count)) * market.cardPitch) / 2,
  z:
    (Math.min(...market.rows.map((row) => row.z)) + Math.max(...market.rows.map((row) => row.z))) /
    2,
};

/** 部屋のある卓の卓全体の視点(真上から30度、距離8.8、16:9で縦の画角26.99度)。 */
const ROOM_TILT = THREE.MathUtils.degToRad(30);
const ROOM_DISTANCE = 8.8;
const roomHeight = 2 * ROOM_DISTANCE * Math.tan(THREE.MathUtils.degToRad(26.99 / 2));
const ROOM_TABLE: CameraFrame = {
  center: [0.1, -0.05, -0.12],
  offset: [0, ROOM_DISTANCE * Math.cos(ROOM_TILT), ROOM_DISTANCE * Math.sin(ROOM_TILT)],
  width: (roomHeight * 16) / 9,
  height: roomHeight,
};

const FRAMES: Record<Focus, CameraFrame> = {
  table: { center: [0, -0.11, 0.03], offset: [0, 3.9, 3.05], width: 5.36, height: 2.08 },
  wheel: {
    center: [wheel.x, wheel.y, wheel.z],
    offset: [0, 2, 0],
    up: top,
    width: wheelDiameter * 1.1,
    height: wheelDiameter * 1.1,
  },
  board: {
    center: [board.x, 0, board.z + 0.06],
    offset: [0, 2.25, 0],
    up: top,
    width: 1.69,
    height: 1.55,
  },
  // カードと山札を大きく見せる。右の購入パネルに隠れないように、中心を右へずらす。
  market: {
    center: [cardsCenter.x + 0.232, 0, cardsCenter.z],
    offset: [0, 1.9, 0],
    up: top,
    width: 1.5,
    height: 0.98,
  },
  gems: { center: [1.7, 0.012, gems.z], offset: [0, 0.83, 0.53], width: 1.55, height: 0.34 },
  nobles: {
    center: [nobleCenter, 0, market.nobles.z + 0.006],
    offset: [0, 1.3, 0],
    up: top,
    width: 1.48,
    height: 0.27,
  },
  // 宝石・貴族・カード市場を、まとめて真上から見る(自分の手番の最初の視点)。
  splender: {
    center: [(outline.marketStart + outline.right) / 2, 0, 0.01],
    offset: [0, 1.9, 0],
    up: top,
    width: 1.75,
    height: 1.42,
  },
  result: {
    center: [wheel.x, wheel.y, wheel.z],
    offset: [0.38, 0.66, 0.92],
    width: 0.73,
    height: 0.68,
  },
};

export class SplenderTableCamera {
  readonly camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  private focus: Focus = "table";
  private fromPosition = new THREE.Vector3();
  private fromRotation = new THREE.Quaternion();
  private toPosition = new THREE.Vector3();
  private toRotation = new THREE.Quaternion();
  private target = new THREE.OrthographicCamera();
  private start = 0;
  private duration = 0;
  private aspect = 1;
  private halfHeight = 1;
  private fromHeight = 1;
  private toHeight = 1;
  private distance = 1;
  private fromDistance = 1;
  private toDistance = 1;
  private ballPosition: THREE.Vector3 | undefined;

  private room: boolean;

  constructor(room = false) {
    this.room = room;
    this.camera = room
      ? new THREE.PerspectiveCamera(45, 1, 0.01, 35)
      : new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 35);
    this.setFocus("table", 0, 0);
    this.update(0);
  }

  setFocus(focus: Focus, now: number, duration: number, resultPosition?: THREE.Vector3) {
    this.focus = focus;
    this.ballPosition = resultPosition?.clone();
    this.fromPosition.copy(this.camera.position);
    this.fromRotation.copy(this.camera.quaternion);
    this.fromHeight = this.halfHeight;
    this.fromDistance = this.distance;
    const frame = this.room && focus === "table" ? ROOM_TABLE : FRAMES[focus];
    const center = new THREE.Vector3(...frame.center);
    if (focus === "result" && resultPosition) center.copy(resultPosition);
    const offset = new THREE.Vector3(...frame.offset);
    this.toDistance = offset.length();
    this.toPosition.copy(center).add(offset);
    this.target.position.copy(this.toPosition);
    this.target.up.set(...(frame.up ?? [0, 1, 0]));
    this.target.lookAt(center);
    this.toRotation.copy(this.target.quaternion);
    this.toHeight = Math.max(frame.width / this.aspect, frame.height) / 2;
    this.start = now;
    const changed =
      this.fromPosition.distanceToSquared(this.toPosition) > 1e-8 ||
      this.fromRotation.angleTo(this.toRotation) > 1e-5 ||
      Math.abs(this.fromHeight - this.toHeight) > 1e-5;
    this.duration = changed ? duration : 0;
  }

  resize(aspect: number, now: number) {
    this.aspect = aspect;
    const remaining = Math.max(0, this.start + this.duration - now);
    this.setFocus(this.focus, now, remaining, this.ballPosition);
    this.update(now);
  }

  update(now: number) {
    const progress =
      this.duration === 0 ? 1 : THREE.MathUtils.clamp((now - this.start) / this.duration, 0, 1);
    const smooth = tableCameraEase(progress);
    this.camera.position.lerpVectors(this.fromPosition, this.toPosition, smooth);
    this.camera.quaternion.slerpQuaternions(this.fromRotation, this.toRotation, smooth);
    this.halfHeight = THREE.MathUtils.lerp(this.fromHeight, this.toHeight, smooth);
    this.distance = THREE.MathUtils.lerp(this.fromDistance, this.toDistance, smooth);
    if (this.camera instanceof THREE.PerspectiveCamera) {
      this.camera.aspect = this.aspect;
      this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.halfHeight / this.distance));
    } else {
      this.camera.left = -this.halfHeight * this.aspect;
      this.camera.right = this.halfHeight * this.aspect;
      this.camera.top = this.halfHeight;
      this.camera.bottom = -this.halfHeight;
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    return progress < 1;
  }
}
