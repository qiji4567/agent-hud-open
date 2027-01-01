export function elapsedLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) {
    return "未知";
  }
  if (ms < 1000) {
    return `${Math.floor(ms)} 毫秒`;
  }
  return `${(ms / 1000).toFixed(3)} 秒`;
}
