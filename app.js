const $ = s => document.querySelector(s);
const api = (path, opt) => fetch('/api' + path, {
  headers: { 'Content-Type': 'application/json' },
  ...opt
}).then(r => r.json());

// ═══════ CONFIG ═══════
async function loadConfig() {
  const cfg = await api('/config');
  $('#cfg-prefix').value = cfg.PREFIX || '';
  $('#cfg-pass').value = cfg.PASS || '';
  $('#cfg-bio').value = cfg.BIO || '';
  $('#cfg-pronouns').value = cfg.PRONOUNS || '';
  $('#cfg-wait').value = cfg.WAIT_BETWEEN_LOOPS || 50;
  $('#cfg-join').checked = cfg.AUTO_JOIN !== false;
  $('#cfg-captcha').checked = cfg.AUTO_SOLVE_CAPTCHA !== false;
  renderInvites(cfg.INVITE_LINKS || []);
}

$('#btn-save-cfg').onclick = async () => {
  const body = {
    PREFIX: $('#cfg-prefix').value.trim() || 'nmd',
    PASS: $('#cfg-pass').value || 'Mdang2010@',
    BIO: $('#cfg-bio').value,
    PRONOUNS: $('#cfg-pronouns').value,
    WAIT_BETWEEN_LOOPS: parseInt($('#cfg-wait').value) || 50,
    AUTO_JOIN: $('#cfg-join').checked,
    AUTO_SOLVE_CAPTCHA: $('#cfg-captcha').checked
  };
  await api('/config', { method: 'POST', body: JSON.stringify(body) });
  addLog('success', '✓ Đã lưu config');
};

// ═══════ INVITES ═══════
function renderInvites(list) {
  const ul = $('#inv-list');
  ul.innerHTML = list.map((l, i) => `
    <li class="${l.enabled ? '' : 'off'}">
      <span class="content" title="${l.url}">${l.url}</span>
      <button onclick="toggleInvite(${i})">${l.enabled ? 'ON' : 'OFF'}</button>
      <button class="btn-danger" onclick="delInvite(${i})">✕</button>
    </li>
  `).join('') || '<li style="opacity:0.5;justify-content:center">Chưa có link</li>';
}
window.toggleInvite = async (i) => {
  await api('/invites/toggle', { method: 'POST', body: JSON.stringify({ idx: i }) });
  loadConfig();
};
window.delInvite = async (i) => {
  if (!confirm('Xóa link?')) return;
  await api('/invites/' + i, { method: 'DELETE' });
  loadConfig();
};
$('#inv-add').onclick = async () => {
  const url = $('#inv-new').value.trim();
  if (!url) return;
  const r = await api('/invites', { method: 'POST', body: JSON.stringify({ url }) });
  if (r.ok) { $('#inv-new').value = ''; loadConfig(); }
};

// ═══════ GROQ ═══════
async function loadGroqKeys() {
  const { keys } = await api('/groq-keys');
  $('#gq-list').innerHTML = keys.map((k, i) => `
    <li>
      <span class="preview content">${k.slice(0, 20)}…${k.slice(-6)}</span>
      <button class="btn-danger" onclick="delGroq(${i})">✕</button>
    </li>
  `).join('') || '<li style="opacity:0.5;justify-content:center">Chưa có key</li>';
}
window.delGroq = async (i) => {
  if (!confirm('Xóa key?')) return;
  await api('/groq-keys/' + i, { method: 'DELETE' });
  loadGroqKeys();
};
$('#gq-add').onclick = async () => {
  const key = $('#gq-new').value.trim();
  if (!key) return;
  const r = await api('/groq-keys', { method: 'POST', body: JSON.stringify({ key }) });
  if (r.ok) { $('#gq-new').value = ''; loadGroqKeys(); }
  else alert(r.error || 'Lỗi');
};

// ═══════ TOKENS ═══════
async function loadTokens() {
  const { tokens } = await api('/tokens');
  $('#token-count').textContent = tokens.length;
  const q = ($('#token-search').value || '').toLowerCase();
  const filtered = q
    ? tokens.filter(t => (t.username || '').toLowerCase().includes(q) || (t.email || '').toLowerCase().includes(q))
    : tokens;
  $('#token-list').innerHTML = filtered.map(t => `
    <li>
      <span class="meta">@${t.username}</span>
      <span class="content preview" title="${t.token}">${t.token.slice(0, 30)}…</span>
      <button onclick="copyToken('${t.token.replace(/'/g, "\\'")}')">❐</button>
      <button class="btn-danger" onclick="delToken('${t.token.replace(/'/g, "\\'")}')">✕</button>
    </li>
  `).join('') || '<li style="opacity:0.5;justify-content:center">Chưa có token</li>';
}
window.copyToken = (t) => { navigator.clipboard.writeText(t); addLog('success', '📋 Copied'); };
window.delToken = async (t) => {
  if (!confirm('Xóa token?')) return;
  await api('/tokens/' + encodeURIComponent(t), { method: 'DELETE' });
  loadTokens();
};
$('#token-search').oninput = loadTokens;
$('#btn-copy-all').onclick = async () => {
  const { tokens } = await api('/tokens');
  await navigator.clipboard.writeText(tokens.map(t => t.token).join('\n'));
  addLog('success', `📋 Đã copy ${tokens.length} token`);
};
$('#btn-del-all').onclick = async () => {
  if (!confirm('Xóa tất cả token?')) return;
  await api('/tokens', { method: 'DELETE' });
  loadTokens();
};

// ═══════ RUN ═══════
$('#btn-start').onclick = async () => {
  const count = parseInt($('#count').value) || 1;
  const loop = $('#loop').checked;
  const r = await api('/start', { method: 'POST', body: JSON.stringify({ count, loop }) });
  if (r.ok) addLog('info', '▶ Đã bắt đầu');
  else addLog('error', r.error || 'Lỗi');
};
$('#btn-stop').onclick = async () => {
  await api('/stop', { method: 'POST' });
  addLog('warning', '■ Đã dừng');
};

// ═══════ STATUS ═══════
setInterval(async () => {
  try {
    const s = await api('/status');
    const pill = $('#status-pill');
    pill.textContent = s.running ? '● RUNNING' : '● IDLE';
    pill.className = 'status-pill' + (s.running ? ' running' : '');
    $('#stats').innerHTML = `Acc: <b>${s.accounts || 0}</b> · OK: <b style="color:#34d399">${s.success || 0}</b> · Fail: <b style="color:#f87171">${s.fail || 0}</b>`;
  } catch (_) {}
}, 2000);

// ═══════ LOGS (SSE) ═══════
const logsEl = $('#logs');
const es = new EventSource('/api/logs');
es.onmessage = (e) => {
  try {
    const d = JSON.parse(e.data);
    addLog(d.type, d.msg);
  } catch (_) {}
};
es.onerror = () => {
  setTimeout(() => {
    addLog('warning', '⚠ Mất kết nối log — tự kết nối lại...');
  }, 1000);
};
function addLog(type, msg) {
  const el = document.createElement('div');
  el.className = type;
  const time = new Date().toLocaleTimeString();
  el.textContent = `[${time}] ${msg}`;
  logsEl.appendChild(el);
  logsEl.scrollTop = logsEl.scrollHeight;
  while (logsEl.children.length > 500) logsEl.removeChild(logsEl.firstChild);
}

// ═══════ INIT ═══════
loadConfig();
loadGroqKeys();
loadTokens();