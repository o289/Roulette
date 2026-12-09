import React from 'react';
import { createRoot } from 'react-dom/client';
import { RouletteApp } from './game/presentation/roulette-app.tsx';
import { BoardDemo } from './game/board/board-app.tsx';
import { ChipDemo } from './game/presentation/chip-app.tsx';
import { TableDemo } from './game/presentation/table-app.tsx';
import { IntegratedTableDemo } from './game/GameView.tsx';
import { ChipBenchmark } from './game/presentation/chip-benchmark.tsx';
import { ResultReveal } from './game/presentation/result-reveal.tsx';
import { ROOM_ID } from '../shared/protocol.ts';
import './styles/style.css';

const query = new URLSearchParams(window.location.search);
const online = import.meta.env.PROD || query.get('room') === ROOM_ID;
const demo = import.meta.env.DEV && !online ? query.get('demo') : null;

function selectApp() {
  switch (demo) {
    case 'roulette': return <RouletteApp />;
    case 'board': return <BoardDemo />;
    case 'chips': return <ChipDemo />;
    case 'table': return <TableDemo />;
    case 'chip-benchmark': return <ChipBenchmark />;
    case 'result': return <ResultReveal number={readResultDemoNumber()} demo />;
    case 'casino': return <IntegratedTableDemo backgroundDebug />;
    default: return <IntegratedTableDemo online={online} />;
  }
}

function readResultDemoNumber() {
  const value = Number(new URLSearchParams(window.location.search).get('number') ?? 0);
  return Number.isInteger(value) && value >= 0 && value <= 36 ? value : 0;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode>{selectApp()}</React.StrictMode>);
