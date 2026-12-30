import {
  useCallback,
  useLayoutEffect,
  useRef,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { MAP_HEIGHT, MAP_WIDTH } from "./casino-map-backdrop.tsx";

type Point = { readonly x: number; readonly y: number };

/** 最初に画面の中央に来る、地図の上の点。 */
const START: Point = { x: 1300, y: 740 };
/** これ以上(px)動いたらドラッグとする。 */
const DRAG_DISTANCE = 5;
/**
 * 卓の敷物の範囲(地図の座標)。横は中心からの幅、下は中心からの高さ。
 * 値は casino-map-backdrop.tsx の敷物の楕円(rx=174・ry=92 を13度傾ける)に、縁の線を足した大きさ。
 */
const TABLE_HALF_WIDTH = (MAP_WIDTH / 162.5) * 10.9;
const TABLE_BOTTOM = (MAP_WIDTH / 162.5) * 6.3;
/** 吹き出しの中心は、卓の中心より、この高さだけ上にある(CSS の translate と同じ 6.4u)。 */
const BUBBLE_RISE = (MAP_WIDTH / 162.5) * 6.4;
/** キーボードで選んだ卓と、画面の左右と下の端との間(吹き出しの拡大と枠の分)。 */
const FOCUS_MARGIN = MAP_WIDTH / 162.5;
/** 上の端との間。固定の見出しと「ルーム情報」「退出」の裏に、吹き出しが隠れない高さ。 */
const FOCUS_TOP_MARGIN = (MAP_WIDTH / 162.5) * 8;

/** 画面の中央の点を、部屋の外が見えない範囲にする。画面が部屋より広い向きは、部屋を中央に置く。 */
function insideRoom(center: number, view: number, room: number): number {
  return view >= room ? room / 2 : Math.min(Math.max(center, view / 2), room - view / 2);
}

/** `from` から `to` が画面に入るまで、必要な分だけ中央をずらす。 */
function reveal(center: number, view: number, from: number, to: number): number {
  return Math.min(Math.max(center, to - view / 2), from + view / 2);
}

/**
 * 地図をドラッグで動かす。位置は「画面の中央に来る地図上の点」で持ち、
 * 地図の絵を描き直さないように、要素の `transform` に直接書く。
 */
export function useMapPan() {
  const screenRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<HTMLDivElement>(null);
  const center = useRef(START);
  const press = useRef<{ id: number; x: number; y: number; from: Point; dragging: boolean }>(null);
  /** ドラッグの終わりに出る click を止める。 */
  const stopClick = useRef(false);

  /** 画面の px で、地図の 1 が何 px か。大きさがまだない時は 0。 */
  const scale = () => (mapRef.current?.offsetWidth ?? 0) / MAP_WIDTH || 0;

  const moveTo = useCallback((next: Point) => {
    const screen = screenRef.current;
    const map = mapRef.current;
    const ratio = scale();
    if (!screen || !map || !ratio) return;
    const { clientWidth, clientHeight } = screen;
    const { x, y } = {
      x: insideRoom(next.x, clientWidth / ratio, MAP_WIDTH),
      y: insideRoom(next.y, clientHeight / ratio, MAP_HEIGHT),
    };
    center.current = { x, y };
    map.style.transform = `translate(${clientWidth / 2 - x * ratio}px, ${clientHeight / 2 - y * ratio}px)`;
  }, []);

  useLayoutEffect(() => {
    moveTo(center.current);
    const observer = new ResizeObserver(() => moveTo(center.current));
    observer.observe(screenRef.current!);
    return () => observer.disconnect();
  }, [moveTo]);

  const release = () => {
    press.current = null;
  };

  const screenHandlers = {
    onPointerDown(event: PointerEvent) {
      stopClick.current = false;
      if (!event.isPrimary || event.button !== 0) return;
      const { pointerId: id, clientX: x, clientY: y } = event;
      press.current = { id, x, y, from: center.current, dragging: false };
    },
    onPointerMove(event: PointerEvent) {
      const current = press.current;
      if (!current || current.id !== event.pointerId) return;
      // 画面の外で離して、pointerup が届かなかった場合。
      if (!(event.buttons & 1)) return release();
      const dx = event.clientX - current.x;
      const dy = event.clientY - current.y;
      if (!current.dragging) {
        if (Math.hypot(dx, dy) < DRAG_DISTANCE) return;
        current.dragging = true;
        stopClick.current = true;
        // 押しただけの click を吹き出しに届けるため、捕まえるのはドラッグになってから。
        screenRef.current!.setPointerCapture(event.pointerId);
      }
      const ratio = scale();
      if (ratio) moveTo({ x: current.from.x - dx / ratio, y: current.from.y - dy / ratio });
    },
    onPointerUp: release,
    onPointerCancel: release,
    onClickCapture(event: MouseEvent) {
      if (!stopClick.current) return;
      stopClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    // click が出ないまま終わったドラッグの後に、キーボードで押せるようにする。
    onKeyDownCapture() {
      stopClick.current = false;
    },
    /** キーボードで吹き出しに移った時は、その卓が画面に入る分だけ動かす。 */
    onFocus(event: FocusEvent<HTMLElement>) {
      const bubble = event.target;
      const screen = screenRef.current;
      const ratio = scale();
      // マウスや指で押した時の focus は、:focus-visible にならない。
      if (!screen || !ratio || !bubble.matches(".casino-map-bubble:focus-visible")) return;
      const x = bubble.offsetLeft / ratio;
      const y = bubble.offsetTop / ratio;
      const top = y - BUBBLE_RISE - bubble.offsetHeight / ratio / 2;
      moveTo({
        x: reveal(
          center.current.x,
          screen.clientWidth / ratio,
          x - TABLE_HALF_WIDTH - FOCUS_MARGIN,
          x + TABLE_HALF_WIDTH + FOCUS_MARGIN,
        ),
        y: reveal(
          center.current.y,
          screen.clientHeight / ratio,
          top - FOCUS_TOP_MARGIN,
          y + TABLE_BOTTOM + FOCUS_MARGIN,
        ),
      });
    },
  };

  const recenter = () => moveTo(START);

  return { screenRef, mapRef, screenHandlers, recenter };
}
