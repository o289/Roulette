export type CancelTimer = () => void;

export interface Scheduler {
  now(): number;
  after(delayMs: number, callback: () => void): CancelTimer;
  every(intervalMs: number, callback: () => void): CancelTimer;
}
