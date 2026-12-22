import { useEffect, useState, type ComponentProps } from "react";
import { IntegratedTableDemo } from "../../game/GameView.tsx";
import { createLocalRoom, type LocalRoom } from "../../network/local-room.ts";

type TableProps = Omit<NonNullable<ComponentProps<typeof IntegratedTableDemo>>, "online" | "entry">;

/**
 * 開発パネル用の統合テーブル。ブラウザの中だけで動く卓(`createLocalRoom`)につないで開く。
 * 卓を背景にするデモも、本番と同じ経路(サーバーコア → 卓の画面)で動かす。
 * `onRoom` で、つないだ卓の操作(本番と同じコマンドの送信、状態の購読)を受け取れる。
 */
export function LocalIntegratedTable({
  onRoom,
  ...props
}: TableProps & { onRoom?: (room: LocalRoom | null) => void }) {
  const [room, setRoom] = useState<LocalRoom | null>(null);
  useEffect(() => {
    const created = createLocalRoom();
    setRoom(created);
    onRoom?.(created);
    return () => {
      created.dispose();
      setRoom(null);
      onRoom?.(null);
    };
  }, [onRoom]);
  return room ? <IntegratedTableDemo {...props} online entry={room.entry} /> : null;
}
