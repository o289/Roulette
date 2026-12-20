export function splenderPixelRatio(nativeRatio: number, movingToTable: boolean) {
  return Math.min(nativeRatio || 1, movingToTable ? 1.5 : 2);
}
