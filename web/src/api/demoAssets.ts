export const DEMO_CSV =
  'table_name,ods_rows,snapshot_rows,diff,checked_at\ncore_orders,14829010,14829010,0,2026-12-22T14:05:12Z\ncore_accounts,2391405,2391405,0,2026-12-22T14:05:14Z\ncore_ledgers,89104220,89104220,0,2026-12-22T14:05:19Z\nauth_sessions,612880,612880,0,2026-12-22T14:05:21Z\nmanifest_checkpoints,64,64,0,2026-12-22T14:05:22Z';
const FALLBACK_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
export function createDemoArchitecturePng(): string {
  if (typeof document === 'undefined') return FALLBACK_PNG;
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: 880, height: 500 });
    const ctx = canvas.getContext('2d');
    if (!ctx) return FALLBACK_PNG;
    const SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif',
      MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
    const text = (s: string, x: number, y: number, c: string, f: string) => {
      ctx.fillStyle = c;
      ctx.font = f;
      ctx.fillText(s, x, y);
    };
    const box = (x: number, y: number, w: number, h: number, fill: string, stroke: string, lw = 1) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    };
    ctx.fillStyle = '#0E1012';
    ctx.fillRect(0, 0, 880, 500);
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let x = 40; x < 880; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, 500);
      ctx.stroke();
    }
    for (let y = 40; y < 500; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(880, y + 0.5);
      ctx.stroke();
    }
    text('Canary Architecture & Latency Snapshot · v2.1-rc1', 36, 46, '#E8EAEE', `500 18px ${SANS}`);
    text('prod-canary  |  2,000 RPS  |  P99 142ms  |  0 diff (64/64 tables)', 36, 70, '#8B909A', `13px ${MONO}`);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(36, 88.5);
    ctx.lineTo(844, 88.5);
    ctx.stroke();
    for (const [x, y, w, h, t, s, on] of [
      [36, 122, 184, 72, 'Auth Gateway', 'Dual-Key · 10% canary', true],
      [262, 122, 184, 72, 'Sync Worker', 'Idempotent batching'],
      [488, 114, 178, 56, 'Redshift ODS', '64 tables · 0 diff'],
      [488, 186, 178, 56, 'Snapshot S3', '7d rollback window'],
      [706, 146, 138, 64, 'v2.0 Rollback', '< 120s switch'],
    ] as Array<[number, number, number, number, string, string, boolean?]>) {
      box(x, y, w, h, '#161920', on ? 'rgba(94,106,210,0.85)' : 'rgba(255,255,255,0.14)', on ? 1.5 : 1);
      text(t, x + 16, y + 30, '#E8EAEE', `500 14px ${SANS}`);
      text(s, x + 16, y + 52, '#8B909A', `12px ${MONO}`);
    }
    ctx.strokeStyle = ctx.fillStyle = '#6E737D';
    ctx.lineWidth = 1.4;
    for (const [x1, y1, x2, y2, dash] of [
      [220, 158, 262, 158],
      [446, 146, 488, 142],
      [446, 170, 488, 214],
      [666, 142, 706, 172, 1],
      [666, 214, 706, 186, 1],
    ]) {
      ctx.save();
      if (dash) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 7, y2 - 4);
      ctx.lineTo(x2 - 7, y2 + 4);
      ctx.closePath();
      ctx.fill();
    }
    box(40, 274, 802, 186, '#111317', 'rgba(255,255,255,0.08)');
    text('P99 Latency Trace (ms) · Target < 160ms', 60, 302, '#E8EAEE', `500 13px ${SANS}`);
    text('avg 128ms   p95 136ms   p99 142ms', 580, 302, '#8B909A', `12px ${MONO}`);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(60, 336.5);
    ctx.lineTo(820, 336.5);
    ctx.stroke();
    ctx.restore();
    const pts = [138, 134, 141, 136, 132, 139, 142, 137, 135, 140, 133, 136, 141, 138, 134, 139, 142, 137];
    ctx.strokeStyle = '#5E6AD2';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((v, i) => {
      const x = 64 + i * (750 / (pts.length - 1)),
        y = 436 - ((v - 100) / 80) * 116;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.stroke();
    return canvas.toDataURL('image/png');
  } catch {
    return FALLBACK_PNG;
  }
}
