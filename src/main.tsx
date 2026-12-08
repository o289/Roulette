import React from 'react';
import { createRoot } from 'react-dom/client';
import { RouletteApp } from './roulette-app';
import { BoardDemo } from './board-app.tsx';
import { ChipDemo } from './chip-app.tsx';
import { TableDemo } from './table-app.tsx';
import { IntegratedTableDemo } from './integrated-app.tsx';
import { ChipBenchmark } from './chip-benchmark.tsx';
import './style.css';

const demo = new URLSearchParams(window.location.search).get('demo');
const benchmark = import.meta.env.DEV && demo === 'chip-benchmark';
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
          : <IntegratedTableDemo />;

createRoot(document.getElementById('root')!).render(<React.StrictMode>{app}</React.StrictMode>);
