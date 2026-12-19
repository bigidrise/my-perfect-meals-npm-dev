import { addDaysISOSafe } from "@/utils/midnight";

export function buildBiometricSeries(
  history: readonly { date: string; value: number }[],
  today: string,
  dayCount: number,
  precision: number | null,
) {
  const byDay = new Map<string, number[]>();
  for (const row of history) {
    const key = row.date.slice(0, 10);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key)!.push(row.value);
  }
  return Array.from({ length: dayCount }, (_, index) => {
    const date = addDaysISOSafe(today, index - dayCount + 1);
    const values = byDay.get(date);
    const average = values?.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
    const metricAvg = average === null ? null
      : precision === null ? average
      : precision === 0 ? Math.round(average)
      : Number(average.toFixed(precision));
    return { date, metricAvg };
  });
}
