export const rate = (value: number | null) =>
  value === null ? '未計測' : Math.round(value * 100) + '%';
export const duration = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
export const date = (ms: number) =>
  new Date(ms).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });
