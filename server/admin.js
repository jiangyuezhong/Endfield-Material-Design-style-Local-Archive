import express from 'express';
import { ROLES } from './security.js';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const page = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>EFMD 本机配置</title>
<style>
:root { --paper:#f3f1ea; --ink:#161616; --muted:#6f6d64; --rule:#d8d4c8; --signal:#ffb31f; --mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; --ui:'Segoe UI','Microsoft YaHei',sans-serif; }
* { box-sizing:border-box; }
body { margin:0; background:var(--paper); color:var(--ink); font:14px/1.6 var(--ui); }
main { max-width:960px; margin:0 auto; padding:40px 24px 80px; }
header { border-bottom:1px solid var(--ink); padding-bottom:18px; margin-bottom:24px; display:flex; justify-content:space-between; gap:20px; align-items:end; }
h1 { font-size:32px; margin:4px 0 0; letter-spacing:-0.02em; }
.eyebrow { margin:0; font:700 10px/1.5 var(--mono); letter-spacing:.14em; color:var(--muted); }
.flag { display:inline-block; padding:4px 8px; background:var(--signal); font:700 10px/1 var(--mono); letter-spacing:.08em; }
section { background:#faf8f2; border:1px solid var(--ink); padding:20px; margin:18px 0; }
h2 { font-size:16px; margin:0 0 4px; }
p.hint { color:var(--muted); margin:0 0 16px; font-size:12px; }
label { display:block; font:600 11px/1.4 var(--mono); letter-spacing:.05em; color:var(--muted); margin:12px 0 4px; }
input, select { width:100%; min-height:36px; border:1px solid var(--ink); border-radius:0; background:var(--paper); padding:7px 9px; font:14px/1.3 var(--ui); color:var(--ink); }
input[type=checkbox] { width:18px; height:18px; min-height:0; }
.row { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
.row.three { grid-template-columns:1fr 1fr 1fr; }
.check { display:flex; align-items:center; gap:8px; margin-top:16px; font:600 13px/1.4 var(--ui); color:var(--ink); }
button { border:1px solid var(--ink); background:var(--ink); color:var(--paper); padding:8px 14px; font:600 12px/1 var(--ui); cursor:pointer; }
button:hover { background:var(--signal); color:var(--ink); }
button.ghost { background:transparent; color:var(--ink); }
button.danger { background:transparent; color:#a33; border-color:#a33; }
table { width:100%; border-collapse:collapse; margin-top:10px; }
th, td { text-align:left; border-bottom:1px solid var(--rule); padding:9px 6px; font-size:13px; }
th { font:700 10px/1.4 var(--mono); letter-spacing:.06em; color:var(--muted); }
code { font:12px/1.4 var(--mono); }
.status { margin-top:12px; min-height:20px; color:var(--muted); font-size:12px; }
.status.ok { color:#226b3a; }
.status.err { color:#a33; }
.user-form { display:grid; grid-template-columns:1.2fr 1fr 1.4fr auto; gap:10px; align-items:end; margin-top:14px; }
.user-form label { margin:0; }
@media (max-width:700px) { .row,.row.three,.user-form { grid-template-columns:1fr; } header { display:block; } table { font-size:12px; } }
</style>
</head>
<body>
<main>
  <header>
    <div><p class="eyebrow">EFMD / LOCAL CONTROL</p><h1>本机配置</h1></div>
    <span class="flag">127.0.0.1 ONLY</span>
  </header>
  <p class="hint">这个页面只监听回环地址，不经过公网服务。修改会立即生效；启用登录前请先创建至少一个管理员。</p>

  <section>
    <h2>登录与权限</h2>
    <p class="hint">角色：admin 全部权限；editor 可上传/删除；viewer 只读。</p>
    <div class="row">
      <div><label>会话有效期（小时）</label><input id="sessionHours" type="number" min="1" max="8760" /></div>
      <div class="check"><input id="authEnabled" type="checkbox" /><span>启用登录</span></div>
    </div>
    <div class="status" id="authStatus"></div>
  </section>

  <section>
    <h2>请求限速</h2>
    <p class="hint">按客户端 IP 统计；登录接口使用单独的更严格窗口。</p>
    <div class="row three">
      <div><label>普通窗口（毫秒）</label><input id="windowMs" type="number" min="1000" max="3600000" /></div>
      <div><label>普通窗口上限</label><input id="max" type="number" min="1" max="100000" /></div>
      <div><label>登录窗口（毫秒）</label><input id="loginWindowMs" type="number" min="1000" max="3600000" /></div>
    </div>
    <div class="row">
      <div><label>登录窗口上限</label><input id="loginMax" type="number" min="1" max="1000" /></div>
      <div style="display:flex;align-items:end"><button id="saveSettings">保存设置</button></div>
    </div>
    <div class="status" id="settingsStatus"></div>
  </section>

  <section>
    <h2>用户</h2>
    <p class="hint">密码不会回显，只会保存 scrypt 哈希。留空密码表示不修改现有密码。</p>
    <table><thead><tr><th>用户名</th><th>角色</th><th>创建时间</th><th></th></tr></thead><tbody id="users"></tbody></table>
    <div class="user-form">
      <div><label>用户名</label><input id="newUser" autocomplete="off" /></div>
      <div><label>角色</label><select id="newRole"><option value="viewer">viewer</option><option value="editor">editor</option><option value="admin">admin</option></select></div>
      <div><label>密码（至少 6 位）</label><input id="newPass" type="password" autocomplete="new-password" /></div>
      <div><button id="addUser">添加 / 更新</button></div>
    </div>
    <div class="status" id="userStatus"></div>
  </section>

  <section>
    <h2>说明</h2>
    <p class="hint">配置文件：<code>security.json</code>。登录态保存在服务进程内存中，重启服务后需要重新登录。修改限速或登录开关不需要重启。</p>
    <p class="hint">启用登录后，客户端首次连接会看到登录页；Cookie 为 HttpOnly + SameSite=Lax，HTTPS 下自动加 Secure。</p>
  </section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const setStatus = (id, text, kind = '') => { const el = $(id); el.textContent = text; el.className = 'status ' + kind; };
let config = null;

function renderUsers() {
  const body = $('users');
  body.innerHTML = '';
  for (const user of config.auth.users) {
    const tr = document.createElement('tr');
    const name = document.createElement('td'); name.textContent = user.username;
    const role = document.createElement('td'); role.textContent = user.role;
    const created = document.createElement('td'); created.textContent = new Date(user.createdAt).toLocaleString('zh-CN');
    const action = document.createElement('td');
    const reset = document.createElement('button'); reset.className = 'ghost'; reset.textContent = '改密'; reset.onclick = () => {
      const pass = prompt('输入 ' + user.username + ' 的新密码（至少 6 位）');
      if (pass) saveUser(user.username, user.role, pass);
    };
    const del = document.createElement('button'); del.className = 'danger'; del.textContent = '删除'; del.style.marginLeft = '6px';
    del.onclick = async () => {
      if (!confirm('删除用户 ' + user.username + '？')) return;
      const res = await fetch('/api/users/' + encodeURIComponent(user.username), { method: 'DELETE', headers: { 'X-EFMD-Admin': '1' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setStatus('userStatus', data.message || '删除失败', 'err'); return; }
      config = data; renderAll(); setStatus('userStatus', '已删除', 'ok');
    };
    action.append(reset, del);
    tr.append(name, role, created, action);
    body.append(tr);
  }
}

function renderAll() {
  $('authEnabled').checked = !!config.auth.enabled;
  $('sessionHours').value = config.auth.sessionHours;
  $('windowMs').value = config.rateLimit.windowMs;
  $('max').value = config.rateLimit.max;
  $('loginWindowMs').value = config.rateLimit.loginWindowMs;
  $('loginMax').value = config.rateLimit.loginMax;
  renderUsers();
}

async function load() {
  const res = await fetch('/api/config');
  if (!res.ok) throw new Error('无法读取配置');
  config = await res.json();
  renderAll();
}

async function saveSettings() {
  const body = {
    auth: { enabled: $('authEnabled').checked, sessionHours: Number($('sessionHours').value) },
    rateLimit: {
      windowMs: Number($('windowMs').value),
      max: Number($('max').value),
      loginWindowMs: Number($('loginWindowMs').value),
      loginMax: Number($('loginMax').value),
    },
  };
  const res = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EFMD-Admin': '1' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { setStatus('settingsStatus', data.message || '保存失败', 'err'); return; }
  config = data; renderAll(); setStatus('settingsStatus', '设置已保存', 'ok');
  setStatus('authStatus', config.auth.enabled ? '登录已启用' : '登录未启用', 'ok');
}

async function saveUser(username, role, password) {
  const res = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-EFMD-Admin': '1' }, body: JSON.stringify({ username, role, password }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { setStatus('userStatus', data.message || '保存失败', 'err'); return; }
  config = data; renderAll(); setStatus('userStatus', '用户已保存', 'ok');
}

$('saveSettings').onclick = saveSettings;
$('addUser').onclick = () => {
  const username = $('newUser').value.trim();
  const role = $('newRole').value;
  const password = $('newPass').value;
  if (!username || !password) { setStatus('userStatus', '用户名和密码不能为空', 'err'); return; }
  saveUser(username, role, password).then(() => { $('newUser').value = ''; $('newPass').value = ''; });
};

load().then(() => setStatus('authStatus', config.auth.enabled ? '登录已启用' : '登录未启用，仅本机配置页可访问配置')).catch((e) => setStatus('authStatus', e.message, 'err'));
</script>
</body>
</html>`;

export function startAdmin({ port, security, log = console.log }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));
  app.use((req, res, next) => {
    const remote = req.socket.remoteAddress || '';
    if (!LOOPBACK.has(remote)) return res.status(403).json({ error: 'localhost_only' });
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.get('X-EFMD-Admin') !== '1') return res.status(403).json({ error: 'admin_header_required' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.get('/', (req, res) => res.type('html').send(page));
  app.get('/api/config', (req, res) => res.json(security.publicConfig()));
  app.get('/api/roles', (req, res) => res.json({ roles: ROLES }));
  app.post('/api/settings', (req, res) => {
    try {
      res.json(security.updateSettings(req.body || {}));
    } catch (error) {
      res.status(400).json({ error: 'settings_failed', message: error.message });
    }
  });
  app.post('/api/users', (req, res) => {
    try {
      const { username, role, password } = req.body || {};
      res.json(security.upsertUser({ username, role, password }));
    } catch (error) {
      res.status(400).json({ error: 'user_failed', message: error.message });
    }
  });
  app.delete('/api/users/:username', (req, res) => {
    try {
      res.json(security.removeUser(req.params.username));
    } catch (error) {
      res.status(400).json({ error: 'user_failed', message: error.message });
    }
  });

  try {
    const server = app.listen(port, '127.0.0.1', () => {
      log(`admin listening on http://127.0.0.1:${port}`);
    });
    server.on('error', (error) => log(`admin: ${error.message}`));
    return server;
  } catch (error) {
    log(`admin: ${error.message}`);
    return null;
  }
}
