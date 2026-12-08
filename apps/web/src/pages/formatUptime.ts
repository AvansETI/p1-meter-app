/** Uptime as `Xs`, `Xm Ys`, `Xh Ym Zs` or `Xd Xh Ym Zs`, leaving out leading zero units. */
export function formatUptime(ms: number): string {
  const total = Math.floor(ms / 1000);
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [
    days > 0 ? `${days}d` : '',
    days + hours > 0 ? `${hours}h` : '',
    days + hours + minutes > 0 ? `${minutes}m` : '',
    `${seconds}s`,
  ]
    .filter(Boolean)
    .join(' ');
}
