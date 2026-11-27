const puppeteerExtra = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
puppeteerExtra.use(StealthPlugin());

const fs = require('fs');
const path = require('path');

const CONFIG_FILE = path.join(__dirname, 'config.json');

let browser = null;
let running = false;
let shouldStop = false;
let status = { running: false, accounts: 0, success: 0, fail: 0, current: '', startedAt: 0 };

function readStore() { try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch { return {}; } }
function getVal(k, d) { const s = readStore(); return s[k] !== undefined ? s[k] : d; }
function setVal(k, v) { const s = readStore(); s[k] = v; try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(s, null, 2)); } catch (_) {} }

const log = (type, msg) => {
  console.log(`[${type}]`, msg);
  if (global.broadcastLog) global.broadcastLog(type, msg);
};

function loadCfg() {
  return Object.assign({
    PREFIX: 'nmd',
    PASS: 'Mdang2010@',
    AUTO_JOIN: true,
    AUTO_SOLVE_CAPTCHA: true,
    HEADLESS: true,
    BIO: '',
    PRONOUNS: 'He/Him',
    WAIT_BETWEEN_LOOPS: 50,
    INVITE_LINKS: []
  }, getVal('user_config', {}));
}

// ═══════════════════ INJECT SCRIPT (chạy trong page) ═══════════════════
function buildInjectScript() {
  const cfg = loadCfg();
  const groqKeys = getVal('groq_api_keys', []);
  const activeInvites = (cfg.INVITE_LINKS || []).filter(l => l && l.enabled && l.url).map(l => l.url);

  return `
(function () {
  'use strict';
  const CFG = ${JSON.stringify(cfg)};
  const GROQ_KEYS = ${JSON.stringify(groqKeys)};
  const INVITES = ${JSON.stringify(activeInvites)};

  const P = window.__HHD__ = { logs: [], phase: 'init', email: null, username: null, verifyLink: null };
  const emit = (t, m) => { P.logs.push({ t, m, ts: Date.now() }); console.log('[HHD]', t, m); };

  // ═════════ AI CAPTCHA SOLVER ═════════
  async function solveCaptchaWithAI(query) {
    query = (query || '').trim();
    if (!query) return '';
    const isVi = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i.test(query);
    const prompt = isVi
      ? 'Trả lời captcha tiếng Việt, ngắn 1-3 từ. Toán chỉ ghi số.\\nHỏi: ' + query + '\\nĐáp:'
      : 'Answer captcha in 1-3 words, math number only.\\nQ: ' + query + '\\nA:';
    const models = ['llama-3.1-8b-instant', 'openai/gpt-oss-20b'];
    for (const key of GROQ_KEYS) {
      for (const model of models) {
        try {
          const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              messages: [{ role: 'user', content: prompt }],
              temperature: 0, max_tokens: 20
            })
          });
          if (!r.ok) continue;
          const d = await r.json();
          let ans = (d.choices?.[0]?.message?.content || '').trim();
          ans = ans.replace(/^["']+|["']+$/g, '').replace(/[.,!?;:()\\[\\]{}]/g, '').trim();
          if (ans && ans.length < 50) return ans;
        } catch (e) {}
      }
    }
    return '';
  }

  // ═════════ DOM HELPERS ═════════
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const click = el => {
    if (!el) return false;
    try {
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      const opts = { bubbles: true, cancelable: true, clientX: r.left + r.width/2, clientY: r.top + r.height/2, button: 0 };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
      el.click();
      return true;
    } catch (e) { try { el.click(); return true; } catch (e2) { return false; } }
  };
  const setInput = (el, v) => {
    if (!el) return;
    try {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
      if (setter) setter.call(el, v); else el.value = v;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: v }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) { el.value = v; }
  };
  const waitFor = async (sel, timeout = 20000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) return el;
      await sleep(100);
    }
    return null;
  };

  // ═════════ EMAIL (smailpro) ═════════
  async function fetchEmail() {
    for (let i = 0; i < 10; i++) {
      try {
        const plRes = await fetch('https://smailpro.com/app/payload?url=' + encodeURIComponent('https://api.sonjj.com/v1/temp_email/create'));
        const pl = await plRes.text();
        const r = await fetch('https://api.sonjj.com/v1/temp_email/create?payload=' + encodeURIComponent(pl.trim()));
        const d = await r.json();
        if (d.email) return d.email;
      } catch (e) {}
      await sleep(1000);
    }
    return null;
  }

  async function pollMail(email, timeout = 240000) {
    const start = Date.now();
    const seen = new Set();
    while (Date.now() - start < timeout) {
      try {
        const plRes = await fetch('https://smailpro.com/app/payload?url=' + encodeURIComponent('https://api.sonjj.com/v1/temp_email/inbox') + '&email=' + encodeURIComponent(email));
        const pl = await plRes.text();
        const r = await fetch('https://api.sonjj.com/v1/temp_email/inbox?payload=' + encodeURIComponent(pl.trim()));
        const d = await r.json();
        const msgs = d.messages || [];
        for (const m of msgs) {
          const mid = String(m.mid || m.id);
          if (!mid || seen.has(mid)) continue;
          seen.add(mid);
          const pmRes = await fetch('https://smailpro.com/app/payload?url=' + encodeURIComponent('https://api.sonjj.com/v1/temp_email/message') + '&email=' + encodeURIComponent(email) + '&mid=' + encodeURIComponent(mid));
          const pm = await pmRes.text();
          const dmRes = await fetch('https://api.sonjj.com/v1/temp_email/message?payload=' + encodeURIComponent(pm.trim()));
          const dm = await dmRes.json();
          const body = dm.body || '';
          const m1 = body.match(/https?:\\/\\/[^\\s"'<>]*click\\.discord\\.com[^\\s"'<>]*/gi);
          if (m1 && m1.length) return m1[m1.length - 1].replace(/[.,;)"']+$/, '');
          const m2 = body.match(/https?:\\/\\/[^\\s"'<>]*(?:token=|verify)[^\\s"'<>]+/gi);
          if (m2 && m2.length) return m2[0].replace(/[.,;)"']+$/, '');
        }
      } catch (e) {}
      await sleep(3000);
    }
    return null;
  }

  // ═════════ CAPTCHA (chỉ chạy trên hcaptcha.com) ═════════
  function initHcaptchaSolver() {
    if (!CFG.AUTO_SOLVE_CAPTCHA) return;
    const check = async () => {
      const anchor = $('#anchor') || $('#checkbox');
      if (anchor && !$('.challenge-container')) {
        if (anchor.getAttribute('aria-checked') !== 'true') click(anchor);
        return;
      }
      const challenge = $('.challenge-container') || $('div.challenge-input');
      if (challenge) {
        const q = $('#prompt-question')?.innerText || $('.prompt-text')?.innerText || $('.prompt-question')?.innerText || '';
        if (!q) return;
        const ans = await solveCaptchaWithAI(q);
        if (!ans) return;
        const input = $('div.challenge-input input') || $('input[type="text"]') || $('textarea');
        if (input) {
          setInput(input, ans);
          const sub = $$('button, div[role="button"]').find(b => /verify|xác minh|submit|kiểm tra/i.test(b.textContent));
          if (sub) click(sub);
        }
      }
    };
    setInterval(check, 500);
  }

  if (location.hostname.includes('hcaptcha.com')) {
    initHcaptchaSolver();
    emit('info', 'hCaptcha solver loaded');
    return;
  }

  // ═════════ REGISTER ═════════
  window.__HHD_START_REG__ = async function () {
    try {
      emit('info', '🚀 Bắt đầu đăng ký...');
      const email = await fetchEmail();
      if (!email) { emit('error', 'Không lấy được email'); P.phase = 'fail'; return; }
      emit('success', '✉ Email: ' + email);
      P.email = email;

      const emailInput = await waitFor('input[type="email"]', 25000);
      if (!emailInput) { emit('error', 'Không thấy input email'); P.phase = 'fail'; return; }
      setInput(emailInput, email);
      await sleep(300);

      const user = (CFG.PREFIX || 'nmd') + Math.random().toString(36).slice(2, 8);
      const pass = CFG.PASS || 'Mdang2010@';
      P.username = user;

      await waitFor('input[name="username"]', 15000);
      await sleep(200);
      const uEl = $('input[name="username"]') || $('input[aria-label="Tên đăng nhập"]');
      const pEl = $('input[type="password"]') || $('input[aria-label="Mật khẩu"]');
      const dEl = $('input[name="global_name"]') || $('input[aria-label="Tên hiển thị"]');
      if (dEl) setInput(dEl, user);
      if (uEl) setInput(uEl, user);
      if (pEl) setInput(pEl, pass);
      await sleep(300);

      // DOB — dropdown
      async function setDOB(sel, val) {
        const dd = $(sel);
        if (!dd) return false;
        dd.click();
        await sleep(400);
        const opts = $$('div[role="option"]');
        const found = opts.find(o => o.textContent.trim() === val) ||
                      opts.find(o => o.textContent.trim().toLowerCase().includes(String(val).toLowerCase()));
        if (found) { found.click(); await sleep(300); return true; }
        document.body.click();
        return false;
      }
      await setDOB('div[aria-label*="Day"], div[aria-label*="Ngày"]', '15');
      await setDOB('div[aria-label*="Month"], div[aria-label*="Tháng"]', 'June');
      await setDOB('div[aria-label*="Year"], div[aria-label*="Năm"]', '1995');
      await sleep(300);

      // Checkbox điều khoản
      const cb = $('input[type="checkbox"]');
      if (cb && !cb.checked) { cb.click(); await sleep(200); }
      else {
        const cbDiv = $('div[role="checkbox"]');
        if (cbDiv && cbDiv.getAttribute('aria-checked') !== 'true') { cbDiv.click(); await sleep(200); }
      }

      // Submit
      const submit = $('button[type="submit"]') || $$('button').find(b => /continue|tiếp tục|đăng ký|register/i.test(b.textContent));
      if (submit) {
        click(submit);
        emit('success', '✓ Đã submit form');
        P.phase = 'waiting-verify';
      } else {
        emit('error', 'Không thấy nút submit');
        P.phase = 'fail';
      }
    } catch (e) {
      emit('error', 'Reg lỗi: ' + e.message);
      P.phase = 'fail';
    }
  };

  // ═════════ VERIFY POLL ═════════
  window.__HHD_WAIT_VERIFY__ = async function () {
    if (!P.email) return false;
    emit('info', '⌛ Chờ mail verify...');
    const link = await pollMail(P.email);
    if (!link) { emit('error', 'Không nhận được mail'); return false; }
    emit('success', '⚡ Có link — chuyển hướng');
    P.verifyLink = link;
    location.href = link;
    return true;
  };

  // ═════════ GET TOKEN ═════════
  window.__HHD_GET_TOKEN__ = function () {
    try {
      const t = localStorage.token || sessionStorage.token;
      if (t) return t.replace(/"/g, '');
    } catch (e) {}
    return null;
  };

  // ═════════ AUTO JOIN ═════════
  window.__HHD_JOIN__ = async function () {
    if (!CFG.AUTO_JOIN || !INVITES.length) return;
    emit('info', '🔗 Join ' + INVITES.length + ' server...');
    for (let i = 0; i < INVITES.length; i++) {
      const url = INVITES[i];
      emit('info', `[${i+1}/${INVITES.length}] ${url}`);
      try {
        location.href = url;
        await sleep(5000);
        const joinBtn = $$('button, a, div[role="button"]').find(b => /tham gia máy chủ|join server|accept invite/i.test(b.textContent || ''));
        if (joinBtn) { click(joinBtn); await sleep(3000); }
      } catch (e) {}
      await sleep(2000);
    }
    emit('success', '✓ Join xong');
  };

  emit('info', '✅ Inject loaded');
  return { ready: true };
})();
  `;
}

// ═══════════════════ PUPPETEER ═══════════════════
async function createBrowser() {
  const cfg = loadCfg();
  const BROWSERLESS_TOKEN = process.env.BROWSERLESS_TOKEN;

  if (BROWSERLESS_TOKEN) {
    log('info', '🌐 Kết nối Browserless...');
    return await puppeteerExtra.connect({
      browserWSEndpoint: `wss://chrome.browserless.io?token=${BROWSERLESS_TOKEN}&stealth=true`,
      defaultViewport: { width: 1280, height: 800 }
    });
  }

  log('warning', '⚠ Không có BROWSERLESS_TOKEN — thử chạy local (cần Chromium)');
  return await puppeteerExtra.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });
}

async function registerOne(cfg) {
  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');
  await page.setViewport({ width: 1280, height: 800 });

  const inject = buildInjectScript();
  await page.evaluateOnNewDocument(inject);

  // Bắt log từ page
  page.on('console', msg => {
    const t = msg.text();
    if (t.includes('[HHD]')) {
      const parts = t.replace('[HHD]', '').trim().split(' ');
      const type = parts[0]?.toLowerCase();
      const text = parts.slice(1).join(' ');
      if (['info', 'success', 'warning', 'error'].includes(type)) {
        log(type, text);
      }
    }
  });

  try {
    await page.goto('https://discord.com/register', { waitUntil: 'domcontentloaded', timeout: 60000 });
    log('info', '📄 Đã mở /register');

    await page.waitForFunction('window.__HHD_START_REG__', { timeout: 30000 });
    await page.evaluate(() => window.__HHD_START_REG__());
    log('info', '✏️ Đang điền form...');

    await page.waitForFunction(
      () => window.__HHD__?.phase === 'waiting-verify' || window.__HHD__?.phase === 'fail',
      { timeout: 90000 }
    );

    const phase = await page.evaluate(() => window.__HHD__?.phase);
    if (phase === 'fail') {
      log('error', '✗ Reg fail');
      return null;
    }

    log('success', '✓ Đã submit — chờ verify');

    // Poll mail
    await page.evaluate(() => window.__HHD_WAIT_VERIFY__());

    // Chờ chuyển sang click.discord.com
    await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 300000 }).catch(() => {
      log('warning', '⚠ Navigation timeout — có thể đã chuyển trang');
    });
    log('success', '✓ Đã vào link verify');

    // Chờ về /channels
    await page.waitForFunction(
      () => location.pathname.includes('/channels') || location.pathname.includes('/register'),
      { timeout: 120000 }
    ).catch(() => {});
    await new Promise(r => setTimeout(r, 3000));

    // Lấy token
    const token = await page.evaluate(() => window.__HHD_GET_TOKEN__());
    const username = await page.evaluate(() => window.__HHD__?.username || 'unknown');
    const email = await page.evaluate(() => window.__HHD__?.email || 'unknown');

    if (!token) { log('error', 'Không lấy được token'); return null; }

    // Set profile
    try {
      await page.evaluate(async ({ token, bio, pronouns }) => {
        await fetch('https://discord.com/api/v9/users/@me/profile', {
          method: 'PATCH',
          headers: { 'Authorization': token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ bio: bio || '', pronouns: pronouns || 'He/Him' })
        });
        await new Promise(r => setTimeout(r, 1200));
        await fetch('https://discord.com/api/v9/hypesquad/online', {
          method: 'POST',
          headers: { 'Authorization': token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ house_id: Math.floor(Math.random() * 3) + 1 })
        });
      }, { token, bio: cfg.BIO, pronouns: cfg.PRONOUNS });
      log('success', '✓ Set profile + hype');
    } catch (e) {
      log('warning', '⚠ Set profile fail: ' + e.message);
    }

    // Auto join
    if (cfg.AUTO_JOIN) {
      try {
        await page.evaluate(() => window.__HHD_JOIN__());
        await new Promise(r => setTimeout(r, 15000));
      } catch (e) {}
    }

    const short = {
      token,
      username: username.slice(0, 14),
      email: (email || '').split('@')[0].slice(0, 14),
      t: Date.now()
    };

    return short;
  } catch (e) {
    log('error', 'Lỗi registerOne: ' + e.message);
    return null;
  } finally {
    try { await page.close(); } catch (_) {}
  }
}

async function runRegister({ loop, count }) {
  if (running) throw new Error('Tool đang chạy');
  running = true;
  shouldStop = false;
  status = { running: true, accounts: 0, success: 0, fail: 0, current: '', startedAt: Date.now() };

  const cfg = loadCfg();

  try {
    browser = await createBrowser();
    log('info', '🌐 Browser ready');

    let i = 0;
    while (!shouldStop) {
      i++;
      status.accounts = i;
      status.current = `Acc #${i}`;
      log('info', `\n══════ BẮT ĐẦU ACC #${i} ══════`);

      try {
        const result = await registerOne(cfg);
        if (result) {
          const list = getVal('saved_tokens_list', []);
          if (!list.some(x => x.token === result.token)) {
            list.unshift(result);
            setVal('saved_tokens_list', list);
          }
          status.success++;
          log('success', `✓ Acc #${i} OK — @${result.username}`);
        } else {
          status.fail++;
          log('error', `✗ Acc #${i} fail`);
        }
      } catch (e) {
        status.fail++;
        log('error', `✗ Acc #${i} lỗi: ${e.message}`);
      }

      if (!loop && i >= count) break;
      if (shouldStop) break;
      log('info', `⌛ Chờ ${cfg.WAIT_BETWEEN_LOOPS}s...`);
      await new Promise(r => setTimeout(r, cfg.WAIT_BETWEEN_LOOPS * 1000));
    }
  } catch (e) {
    log('error', 'Fatal: ' + e.message);
  } finally {
    if (browser) {
      try {
        if (process.env.BROWSERLESS_TOKEN) await browser.disconnect();
        else await browser.close();
      } catch (_) {}
    }
    browser = null;
    running = false;
    status.running = false;
    log('info', `══════ DONE — ${status.success} OK / ${status.fail} fail ══════`);
  }
}

function stopRegister() {
  shouldStop = true;
  log('warning', '■ Yêu cầu dừng...');
}

function getStatus() { return status; }

module.exports = { runRegister, stopRegister, getStatus };