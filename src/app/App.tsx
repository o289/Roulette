import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ROOM_ID } from '../../shared/protocol.ts';
import type { EnteredRoom } from '../network/room-client.ts';

const IntegratedTableDemo = lazy(() => import('../game/GameView.tsx').then((module) => ({ default: module.IntegratedTableDemo })));
const Room = lazy(() => import('./routes/room.tsx').then((module) => ({ default: module.Room })));
const Lobby = lazy(() => import('./routes/lobby.tsx').then((module) => ({ default: module.Lobby })));
const DevLab = import.meta.env.DEV ? lazy(() => import('./routes/dev-lab.tsx')) : null;

export function App() {
  const query = new URLSearchParams(window.location.search);
  const roomId = query.get('room');

  return <Suspense fallback={null}>
    {import.meta.env.PROD || query.get('demo') === 'prod' ? <ProductionFlow invitedRoomId={roomId} />
      : roomId === ROOM_ID ? <IntegratedTableDemo online />
      : roomId ? <ProductionFlow invitedRoomId={roomId} />
      : DevLab && <DevLab />}
  </Suspense>;
}

function ProductionFlow({ invitedRoomId }: { invitedRoomId: string | null }) {
  const [entered, setEntered] = useState<EnteredRoom>();
  useEffect(() => () => entered?.connection.close(), [entered]);
  const leave = useCallback(() => setEntered(undefined), []);

  // Keep the connection owner mounted while the room module loads.
  if (entered) return <Suspense fallback={null}>
    <Room key={entered.roomId} entry={entered} onLeave={leave} />
  </Suspense>;
  return <Lobby onEnter={setEntered} invitedRoomId={invitedRoomId} />;
}
