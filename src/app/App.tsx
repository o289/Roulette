import { lazy, Suspense, useEffect, useState } from 'react';
import { RouletteApp } from '../game/presentation/roulette-app.tsx';
import { BoardDemo } from '../game/board/board-app.tsx';
import { ChipDemo } from '../game/presentation/chip-app.tsx';
import { TableDemo } from '../game/presentation/table-app.tsx';
import { ChipBenchmark } from '../game/presentation/chip-benchmark.tsx';
import { ResultReveal } from '../game/presentation/result-reveal.tsx';
import { ROOM_ID } from '../../shared/protocol.ts';
import type { EnteredRoom } from '../network/room-client.ts';

const IntegratedTableDemo = lazy(() => import('../game/GameView.tsx').then((module) => ({ default: module.IntegratedTableDemo })));
const Room = lazy(() => import('./routes/room.tsx').then((module) => ({ default: module.Room })));
const Lobby = lazy(() => import('./routes/lobby.tsx').then((module) => ({ default: module.Lobby })));
const MatchResultDemo = import.meta.env.DEV ? lazy(() => import('../game/presentation/deathmatch/match-result-demo.tsx')) : null;
const EliminationDemo = import.meta.env.DEV ? lazy(() => import('../game/presentation/deathmatch/elimination-demo.tsx')) : null;
const SettingsDemo = import.meta.env.DEV ? lazy(() => import('../game/presentation/game-settings-demo.tsx')) : null;

export function App() {
  return <Suspense fallback={null}><AppRoutes /></Suspense>;
}

function AppRoutes() {
  const query = new URLSearchParams(window.location.search);
  const [entered, setEntered] = useState<EnteredRoom>();
  useEffect(() => () => entered?.connection.close(), [entered]);

  if (entered) return <Suspense fallback={null}><Room key={entered.roomId} entry={entered} onLeave={() => setEntered(undefined)} /></Suspense>;
  if (import.meta.env.PROD) return <Lobby onEnter={setEntered} />;
  if (query.get('room') === ROOM_ID) return <IntegratedTableDemo online />;
  const demo = query.get('demo');

  switch (demo) {
    case 'roulette': return <RouletteApp />;
    case 'board': return <BoardDemo />;
    case 'chips': return <ChipDemo />;
    case 'table': return <TableDemo />;
    case 'chip-benchmark': return <ChipBenchmark />;
    case 'result': return <ResultReveal number={readResultDemoNumber(query)} demo />;
    case 'settings':
      if (SettingsDemo) return <SettingsDemo participant={query.get('view') === 'participant'} />;
      return <IntegratedTableDemo />;
    case 'match-result': return MatchResultDemo ? <MatchResultDemo /> : <IntegratedTableDemo />;
    case 'elimination': return EliminationDemo ? <EliminationDemo /> : <IntegratedTableDemo />;
    case 'casino': return <IntegratedTableDemo backgroundDebug />;
    case 'entry': return <Lobby onEnter={setEntered} />;
    default: return <IntegratedTableDemo />;
  }
}

function readResultDemoNumber(query: URLSearchParams) {
  const value = Number(query.get('number') ?? 0);
  return Number.isInteger(value) && value >= 0 && value <= 36 ? value : 0;
}
