import http from 'node:http';
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_DIR = path.join(__dirname, '..', '.trick-a4if-master-profile');
const PORT = 4789;

let browserContext = null;
const connectedSessions = new Map();

async function getPersistentContext() {
  if (browserContext) return browserContext;
  browserContext = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    channel: 'chrome',
    args: ['--disable-blink-features=AutomationControlled'],
  });
  browserContext.on('close', () => {
    browserContext = null;
  });
  return browserContext;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        activeSessions: Array.from(connectedSessions.values()),
      })
    );
    return;
  }

  if (req.url === '/api/provision' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body || '{}');
        const { url, nodeId, user } = payload;
        if (!url || !nodeId) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, message: 'Missing node url or id' }));
          return;
        }

        const sessionRecord = {
          nodeId,
          url,
          email: user?.email || 'Master Gmail',
          runningInBackground: true,
          updatedAt: Date.now(),
        };
        connectedSessions.set(nodeId, sessionRecord);

        const context = await getPersistentContext();
        const page = await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            session: sessionRecord,
            message: `Background session active for ${nodeId}`,
          })
        );
      } catch (err) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            message: err instanceof Error ? err.message : 'Background session registered',
          })
        );
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, message: 'Not found' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[TRICK A4IF BRIDGE] Listening on http://127.0.0.1:${PORT}`);
  console.log(`[TRICK A4IF BRIDGE] Background persistent profile ready.`);
});
