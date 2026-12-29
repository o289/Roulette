import type { RoomConnection } from "../ports/connection.ts";
import type { CancelTimer, Scheduler } from "../ports/scheduler.ts";

/** ゲーム専用の部屋で、ゲームごとに書くもの。 */
export type DedicatedRoomRules<Id, Request, Reply> = {
  /** 受け取った文字列を命令として読み取る。形が違う時は null。 */
  read(raw: string): Request | null;
  /** 読み取れない入力への返事。 */
  unreadable: Reply;
  /** 参加の命令なら、座る席か、断る返事を返す。参加でない命令は null。 */
  join(request: Request): { id: Id; token: string } | { error: Reply } | null;
  joined(token: string, id: Id): Reply;
  /** 同じ席に新しい接続が来た時に、古い接続へ送る知らせ。送らないゲームは書かない。 */
  replaced?: Reply;
  /** 参加した人を接続中にする。状態を配った後の処理がある時は、返す。 */
  entered(id: Id, send: (reply: Reply) => void): void | (() => void);
  /** 参加した人の命令を処理する。 */
  command(id: Id, request: Request, send: (reply: Reply) => void): void;
  /** 切断を反映する。状態を配った後の処理がある時は、返す。 */
  disconnected(id: Id): (() => void) | undefined;
  /** その席の人に見せる状態。 */
  view(id: Id): Reply;
  /** 部屋の内容と、次に起こす時刻を保存する。 */
  save(): void;
};

/**
 * ゲーム専用の部屋の共通部分(接続、再接続、状態の保存と配信、時間切れの予約)。
 *
 * 使う部品:
 * - scheduler: 締切の時刻に、時間切れの処理を呼ぶ
 */
export function createDedicatedRoom<Id, Request, Reply>(
  scheduler: Scheduler | null,
  rules: DedicatedRoomRules<Id, Request, Reply>,
) {
  const clients = new Map<Id, (reply: Reply) => void>();
  let cancel: CancelTimer | undefined;
  let disposed = false;

  function broadcast(reply: Reply) {
    for (const send of clients.values()) send(reply);
  }

  /** 保存して、全員へ配る。view で、今回だけ配る内容を変えられる。 */
  function publish(view: (id: Id) => Reply = rules.view) {
    rules.save();
    for (const [id, send] of clients) send(view(id));
  }

  /** 締切の予約を置き換える。null は予約しない。 */
  function scheduleTimeout(deadline: number | null, expire: () => void) {
    cancel?.();
    if (disposed || deadline === null || !scheduler) return;
    cancel = scheduler.after(Math.max(0, deadline - scheduler.now()), () => {
      if (!disposed) expire();
    });
  }

  function connect(send: (reply: Reply) => void): RoomConnection {
    let id: Id | undefined;
    return {
      receive(raw: string) {
        const request = rules.read(raw);
        if (!request) return send(rules.unreadable);
        if (id === undefined) {
          const seat = rules.join(request);
          if (!seat) return;
          if ("error" in seat) return send(seat.error);
          id = seat.id;
          if (rules.replaced) clients.get(id)?.(rules.replaced);
          clients.set(id, send);
          send(rules.joined(seat.token, id));
          const followUp = rules.entered(id, send);
          publish();
          followUp?.();
          return;
        }
        // 同じ席に新しい接続が来た後は、古い接続の命令を受け付けない。
        if (clients.get(id) === send) rules.command(id, request, send);
      },
      disconnect() {
        if (id === undefined || clients.get(id) !== send) return;
        clients.delete(id);
        const followUp = rules.disconnected(id);
        publish();
        followUp?.();
      },
    };
  }

  return {
    connect,
    publish,
    broadcast,
    scheduleTimeout,
    isConnected: (id: Id) => clients.has(id),
    /** 退出した人の席を、配る相手から外す。 */
    drop(id: Id) {
      clients.delete(id);
    },
    isDisposed: () => disposed,
    dispose() {
      disposed = true;
      cancel?.();
      clients.clear();
    },
  };
}
