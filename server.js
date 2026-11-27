const express = require('express');
const path = require('path');
const fs = require('fs');
const { runRegister, stopRegister, getStatus } = require('./runner');

const app = express();
const PORT = process.env.PORT || 3000;
const CONFIG_FILE = path.join(__dirname, 'config.json');

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Storage ----------
function readStore() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; }
}
function writeStore(obj) {
  try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(obj, null, 2)); } catch (e) { console.error('write fail', e); }
}
function getVal(key, def) {
  const s = readStore();
  return s[key] !== undefined ? s[key] : def;
}
function setVal(key, value) {
  const s = readStore();
  s[key] = value;
  writeStore(s);
}

const DEFAULT_CONFIG = {
  PREFIX: 'nmd',
  PASS: 'Mdang2010@',
  WAIT_BETWEEN_LOOPS: 50,
  INVITE_LINKS: [
    { url: 'https://discord.gg/xwTVdbpKT', enabled: true },
    { url: 'https://discord.gg/Fd9YjMqmC', enabled: true }
  ],
  BIO: 'Shop Tokens : 0393515434 ',
  PRONOUNS: 'He/Him',
  AUTO_JOIN: true,
  AUTO_SOLVE_CAPTCHA: true,
  GROQ_API_KEYS: [
    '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',
    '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',
    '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'
  ],
  HEADLESS: true,
  LOOP: false,
  MAX_ACCOUNTS: 1
};

function loadConfig() {
  const saved = getVal('user_config', {});
  return Object.assign({}, DEFAULT_CONFIG, saved);
}

// ---------- Config API ----------
app.get('/api/config', (req, res) => res.json(loadConfig()));
app.post('/api/config', (req, res) => {
  const merged = Object.assign(loadConfig(), req.body || {});
  setVal('user_config', merged);
  res.json({ ok: true, config: merged });
});
app.post('/api/config/reset', (req, res) => {
  setVal('user_config', DEFAULT_CONFIG);
  res.json({ ok: true, config: DEFAULT_CONFIG });
});

// ---------- Tokens ----------
app.get('/api/tokens', (req, res) => {
  const list = getVal('saved_tokens_list', []);
  res.json({ total: list.length, tokens: list });
});
app.delete('/api/tokens/:token', (req, res) => {
  const target = req.params.token;
  let list = getVal('saved_tokens_list', []);
  const before = list.length;
  list = list.filter(t => t.token !== target);
  setVal('saved_tokens_list', list);
  res.json({ ok: true, deleted: before !== list.length });
});
app.delete('/api/tokens', (req, res) => {
  setVal('saved_tokens_list', []);
  res.json({ ok: true });
});

// ---------- Groq keys ----------
app.get('/api/groq-keys', (req, res) => {
  res.json({ keys: getVal('groq_api_keys', DEFAULT_CONFIG.GROQ_API_KEYS) });
});
app.post('/api/groq-keys', (req, res) => {
  const key = String(req.body.key || '').trim();
  if (!key.startsWith('gsk_')) return res.status(400).json({ error: 'Key phải bắt đầu bằng gsk_' });
  const list = getVal('groq_api_keys', DEFAULT_CONFIG.GROQ_API_KEYS);
  if (list.includes(key)) return res.status(400).json({ error: 'Key đã tồn tại' });
  list.push(key);
  setVal('groq_api_keys', list);
  res.json({ ok: true, keys: list });
});
app.delete('/api/groq-keys/:idx', (req, res) => {
  const i = parseInt(req.params.idx);
  const list = getVal('groq_api_keys', DEFAULT_CONFIG.GROQ_API_KEYS);
  if (isNaN(i) || i < 0 || i >= list.length) return res.status(400).json({ error: 'index không hợp lệ' });
  list.splice(i, 1);
  setVal('groq_api_keys', list);
  res.json({ ok: true, keys: list });
});

// ---------- Invites ----------
app.post('/api/invites', (req, res) => {
  const url = String(req.body.url || '').trim();
  if (!url) return res.status(400).json({ error: 'URL trống' });
  const cfg = loadConfig();
  cfg.INVITE_LINKS = [...(cfg.INVITE_LINKS || []), { url, enabled: true }];
  setVal('user_config', cfg);
  res.json({ ok: true, INVITE_LINKS: cfg.INVITE_LINKS });
});
app.post('/api/invites/toggle', (req, res) => {
  const idx = parseInt(req.body.idx);
  const cfg = loadConfig();
  if (!cfg.INVITE_LINKS?.[idx]) return res.status(400).json({ error: 'index không hợp lệ' });
  cfg.INVITE_LINKS[idx].enabled = !cfg.INVITE_LINKS[idx].enabled;
  setVal('user_config', cfg);
  res.json({ ok: true, INVITE_LINKS: cfg.INVITE_LINKS });
});
app.delete('/api/invites/:idx', (req, res) => {
  const i = parseInt(req.params.idx);
  const cfg = loadConfig();
  if (!cfg.INVITE_LINKS?.[i]) return res.status(400).json({ error: 'index không hợp lệ' });
  cfg.INVITE_LINKS.splice(i, 1);
  setVal('user_config', cfg);
  res.json({ ok: true, INVITE_LINKS: cfg.INVITE_LINKS });
});

// ---------- Run ----------
app.post('/api/start', async (req, res) => {
  const { loop, count } = req.body || {};
  try {
    runRegister({ loop: !!loop, count: Math.max(1, parseInt(count) || 1) });
    res.json({ ok: true, message: 'Đã bắt đầu' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
app.post('/api/stop', (req, res) => {
  stopRegister();
  res.json({ ok: true });
});
app.get('/api/status', (req, res) => res.json(getStatus()));
app.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

// ---------- Logs (SSE) ----------
const logClients = new Set();
app.get('/api/logs', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write('data: {"type":"info","msg":"Connected"}\n\n');
  logClients.add(res);
  req.on('close', () => logClients.delete(res));
});

global.broadcastLog = (type, msg) => {
  const payload = JSON.stringify({ type, msg, t: Date.now() });
  for (const c of logClients) {
    try { c.write(`data: ${payload}\n\n`); } catch (_) {}
  }
};

app.listen(PORT, () => {
  console.log(`🌐 Web tool running at http://localhost:${PORT}`);
  console.log(`🔑 BROWSERLESS_TOKEN: ${process.env.BROWSERLESS_TOKEN ? 'SET ✓' : 'MISSING ✗'}`);
});