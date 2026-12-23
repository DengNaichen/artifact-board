import { readFile } from 'node:fs/promises';

const origin = (process.env.ARTIFACT_URL ?? 'http://127.0.0.1:19486').replace(/\/$/, '');
const token = process.env.ARTIFACT_TOKEN ?? 'local-demo-token';

async function post(path, body) {
  const response = await fetch(origin + path, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

async function upload(path, { filename, type, bytes, targetId }) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), filename);
  form.append('targetId', targetId);
  const response = await fetch(origin + path, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

const examples = [
  {
    file: 'q2-platform-delivery.json', clause: 'cl_scope', target: 'delivery', body: '请在生产切换前补充恢复演练日志。',
    attachment: {
      filename: 'status-sample.png', type: 'image/png', targetId: 'delivery',
      bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOIy7oEAALEAZsmm+uxAAAAAElFTkSuQmCC', 'base64')
    },
    checks: [
      { entryId: 'ver_access', status: 'passed', observed: '24/24 通过', evidenceRef: 'staging-regression-001' },
      { entryId: 'ver_recovery', status: 'blocked', observed: '待演练' }
    ]
  },
  {
    file: 'data-sync-acceptance.json', clause: 'cl_rows', target: 'sync_checks', body: '请补充连续 24 小时的延迟监测记录。',
    attachment: {
      filename: 'reconcile.csv', type: 'text/csv', targetId: 'ver_rows',
      bytes: 'table,source_rows,target_rows\norders,12800,12800\ninventory,6400,6400\n'
    },
    checks: [
      { entryId: 'ver_rows', status: 'passed', observed: '12/12 表 0 差异', evidenceRef: 'reconcile-demo-001' },
      { entryId: 'ver_latency', status: 'failed', observed: '峰值 6 分钟', evidenceRef: 'latency-demo-001' }
    ]
  }
];

for (const example of examples) {
  const document = JSON.parse(await readFile(new URL('../examples/' + example.file, import.meta.url), 'utf8'));
  const board = await post('/api/boards', { document, publishImmediately: true, changelog: '联调示例 v1' });
  const base = '/api/boards/' + board.id;
  const revision = board.currentRevision;
  await post(base + '/receipts', { revision, targetId: example.clause, action: 'approved', note: '示例条款确认' });
  const attachment = await upload(base + '/attachments', example.attachment);
  await post(base + '/comments', { revision, targetId: example.target, body: example.body, attachmentIds: [attachment.id] });
  for (const check of example.checks) await post(base + '/verifications', { revision, ...check });
  console.log(`已写入 ${document.title} · ${board.id} · ${attachment.filename}`);
}
