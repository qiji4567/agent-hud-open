export function dueHint(due: string, today: string, done: boolean): string {
  if (done || !due) {
    return "";
  }
  if (due < today) {
    return "已逾期";
  }
  if (due === today) {
    return "今日截止";
  }
  return "";
}
