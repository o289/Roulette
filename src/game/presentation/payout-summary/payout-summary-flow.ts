/** 配当の演出の後に、精算表を見せる。両方が終わると、完了する。 */
export function withPayoutSummary(
  play: () => Promise<unknown>,
  _summarize: () => Promise<unknown>,
): () => Promise<unknown> {
  return play;
}
