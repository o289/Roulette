import React from 'react';
import { createRoot } from 'react-dom/client';
import { RouletteApp } from './game/presentation/roulette-app.tsx';
import { BoardDemo } from './game/board/board-app.tsx';
import { ChipDemo } from './game/presentation/chip-app.tsx';
import { TableDemo } from './game/presentation/table-app.tsx';
import { IntegratedTableDemo } from './game/GameView.tsx';
import { ChipBenchmark } from './game/presentation/chip-benchmark.tsx';
import { ResultReveal } from './game/presentation/result-reveal.tsx';
import './styles/style.css';

const demo = new URLSearchParams(window.location.search).get('demo');
const benchmark = import.meta.env.DEV && demo === 'chip-benchmark';
const resultDemo = import.meta.env.DEV && demo === 'result';
const app = demo === 'roulette'
  ? <RouletteApp />
  : demo === 'board'
    ? <BoardDemo />
    : demo === 'chips'
      ? <ChipDemo />
      : demo === 'table'
        ? <TableDemo />
        : benchmark
          ? <ChipBenchmark />
    : resultDemo
      ? <ResultReveal number={readResultDemoNumber()} demo />
      : demo === 'casino'
        ? <IntegratedTableDemo backgroundDebug />
        : <IntegratedTableDemo />;

function readResultDemoNumber() {
  const value = Number(new URLSearchParams(window.location.search).get('number') ?? 0);
  return Number.isInteger(value) && value >= 0 && value <= 36 ? value : 0;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode>{app}</React.StrictMode>);
