import fs from 'node:fs';
import path from 'node:path';

const MAX_BODY = 16 * 1024;

// POST /api/events  -> appends one JSON line to data/events.jsonl (usage log).
export function eventsMiddleware(root) {
  const dir = path.join(root, 'data'), file = path.join(dir, 'events.jsonl');
  return (req, res, next) => {
    if (new URL(req.url, 'http://local').pathname !== '/api/events') return next();
    if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
    let body = '';
    req.on('data', c => { body += c; if (body.length > MAX_BODY) req.destroy(); });
    req.on('end', () => {
      try {
        const e = JSON.parse(body);
        if (typeof e?.type !== 'string') throw new Error('bad event');
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(file, JSON.stringify(e) + '\n');
        res.statusCode = 204;
      } catch { res.statusCode = 400; }
      res.end();
    });
  };
}
