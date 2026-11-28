import { wireTheme, toast } from './assets/fx.js';

/* ------------------------------------------------------------------ *
 * EFMD LOCAL ARCHIVE — client
 * Vanilla ES module, no build step. Server is the only source of truth.
 * ------------------------------------------------------------------ */

const app = document.getElementById('app');
const audio = document.getElementById('audio');
const playerEl = document.getElementById('player');
const viewerEl = document.getElementById('viewer');
const nowEl = document.getElementById('nowplaying');
const netState = document.getElementById('net-state');
const netLabel = document.getElementById('net-state-label');

const state = {
  library: null,
  info: null,
  auth: null,
  homeFilter: 'all',
  homeQuery: '',
  homeSort: 'name',
  detail: null,
  photoSort: 'desc',
  currentPhotos: [],
  viewerList: [],
  viewerIndex: 0,
  searchQuery: '',
  searchResults: null,
  searchToken: 0,
  routeToken: 0,
  scanTimer: null,
  playing: {
    queue: [],
    collectionId: null,
    collectionName: '',
    index: -1,
    item: null,
    lyrics: [],
    lyricIndex: -1,
    lrcFound: false,
    lyricToken: 0,
    seeking: false,
  },
};

const ACCENTS = [
  { id: 'amber', name: '琥珀', color: '#ffb31f' },
  { id: 'tide', name: '潮汐', color: '#2a9d8f' },
  { id: 'deep', name: '深海', color: '#3d5a80' },
  { id: 'moss', name: '苔原', color: '#6b8e23' },
  { id: 'rose', name: '锈玫', color: '#b56576' },
  { id: 'violet', name: '紫蚀', color: '#7b5ea7' },
  { id: 'rust', name: '赤铜', color: '#b35c37' },
  { id: 'mono', name: '单色', color: '#8a877c' },
];
const DEFAULT_ACCENT = '#ffb31f';
const normalizeHex = (value) => {
  const match = String(value || '').trim().match(/^#?([0-9a-f]{6})$/i);
  return match ? '#' + match[1].toLowerCase() : null;
};
const accentInk = (hex) => {
  const value = normalizeHex(hex) || DEFAULT_ACCENT;
  const r = parseInt(value.slice(1, 3), 16) / 255;
  const g = parseInt(value.slice(3, 5), 16) / 255;
  const b = parseInt(value.slice(5, 7), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.58 ? '#161616' : '#f4f4f2';
};
const currentAccent = () => normalizeHex(getComputedStyle(document.documentElement).getPropertyValue('--ef-signal')) || DEFAULT_ACCENT;
function applyAccent(color, { persist = true, monet = false } = {}) {
  const hex = normalizeHex(color);
  if (!hex) return;
  document.documentElement.style.setProperty('--ef-signal', hex);
  document.documentElement.style.setProperty('--ef-on-signal', accentInk(hex));
  if (persist) {
    try {
      localStorage.setItem('efmdAccent', hex);
      if (monet) localStorage.setItem('efmdMonet', '1');
      else localStorage.removeItem('efmdMonet');
    } catch {}
  }
}
function nativeMonetPalette() {
  try {
    const bridge = window.EFMD_NATIVE || (window.EFMD && typeof window.EFMD.getMonetPalette === 'function' ? window.EFMD : null);
    if (!bridge || typeof bridge.getMonetPalette !== 'function') return null;
    const raw = bridge.getMonetPalette();
    if (!raw) return null;
    const palette = JSON.parse(raw);
    return palette && palette.supported && normalizeHex(palette.accent) ? palette : null;
  } catch {
    return null;
  }
}
function initAccent() {
  let saved = null;
  let follow = false;
  try {
    saved = normalizeHex(localStorage.getItem('efmdAccent'));
    follow = localStorage.getItem('efmdMonet') === '1';
  } catch {}
  if (follow) {
    const palette = nativeMonetPalette();
    if (palette) {
      applyAccent(palette.accent, { persist: false });
      return;
    }
    try { localStorage.removeItem('efmdMonet'); } catch {}
  }
  if (saved) applyAccent(saved, { persist: false });
}

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const pad2 = (n) => String(n).padStart(2, '0');
const count = (n) => Number(n || 0).toLocaleString('zh-CN');

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())}`;
}

function fmtDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${fmtDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtDuration(seconds) {
  if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return '0:00';
  const s = Math.round(Number(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${pad2(m)}:${pad2(r)}` : `${m}:${pad2(r)}`;
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function countUnit(collection) {
  if (collection.kind === 'image') return `${collection.counts.images} 张`;
  if (collection.kind === 'music') return `${collection.counts.tracks} 首`;
  return `${collection.counts.total} 项`;
}

function kindLabel(kind) {
  return kind === 'image' ? '图像' : kind === 'music' ? '音乐' : '混合';
}

function dateRange(collection) {
  const a = fmtDate(collection.startedAt);
  const b = fmtDate(collection.updatedAt);
  return a === b ? a : `${a} — ${b}`;
}

function totalDuration(items) {
  return items.reduce((sum, item) => sum + (Number(item.duration) || 0), 0);
}

function formatLrcTime(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(s / 60)}:${pad2(Math.floor(s % 60))}`;
}

const svgPlay = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';

async function api(path, options = {}) {
  const res = await fetch(path, { cache: 'no-store', ...options });
  if (!res.ok) {
    let message = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.message) message = data.message;
    } catch {}
    if (res.status === 401 && !path.startsWith('/api/auth/') && state.auth?.enabled) {
      state.auth = { ...state.auth, authenticated: false, user: null, canWrite: false };
      if (!document.querySelector('.login-page')) renderLogin('登录已过期，请重新登录。');
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

/* ------------------------------------------------------------------ *
 * Frame / navigation
 * ------------------------------------------------------------------ */

function setNet(mode, label) {
  netState.classList.toggle('is-scanning', mode === 'scanning');
  netState.classList.toggle('is-offline', mode === 'offline');
  netLabel.textContent = window.EFMD_I18N?.translateText ? window.EFMD_I18N.translateText(label) : label;
}

function updateFrame() {
  if (!state.library) return;
  const lib = state.library;
  const scanning = Boolean(lib.scan?.scanning);
  setNet(scanning ? 'scanning' : 'online', scanning ? '扫描中' : '内网在线');
  const root = document.getElementById('foot-root');
  const scan = document.getElementById('foot-scan');
  if (root) root.textContent = lib.rootName || 'library';
  if (scan) scan.textContent = scanning ? `读取中 ${lib.scan.done} / ${lib.scan.total}` : fmtDateTime(lib.scannedAt);
}

function setNav(path) {
  const section = path === '/' ? 'home' : path.startsWith('/folder/') ? 'home' : path.startsWith('/search') ? 'search' : path.startsWith('/files') || path.startsWith('/mid') || path.startsWith('/convert') ? 'files' : path.startsWith('/connect') ? 'connect' : '';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === section) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

function setTitle(title) {
  const tr = (value) => window.EFMD_I18N?.translateText ? window.EFMD_I18N.translateText(value) : value;
  document.title = title ? `${tr(title)} · EFMD` : `EFMD · ${tr('本地媒资库')}`;
}

function updateThemeLabels() {
  const dark = document.documentElement.dataset.theme === 'dark';
  document.querySelectorAll('[data-theme-label]').forEach((el) => {
    const next = dark ? '日间' : '夜间';
    el.textContent = window.EFMD_I18N?.translateText ? window.EFMD_I18N.translateText(next) : next;
  });
}

async function ensureLibrary(force = false) {
  if (state.library && !force) return state.library;
  const data = await api('/api/library');
  state.library = data;
  updateFrame();
  if (data.scan?.scanning) scheduleScanPoll();
  return data;
}

function librarySignature(lib) {
  if (!lib) return '';
  return JSON.stringify({
    counts: lib.counts,
    list: (lib.collections || []).map((c) => [c.id, c.counts?.total, c.updatedAt]),
  });
}

function scheduleScanPoll() {
  if (state.scanTimer) return;
  state.scanTimer = setInterval(async () => {
    try {
      const before = librarySignature(state.library);
      const data = await api('/api/library');
      const changed = librarySignature(data) !== before;
      state.library = data;
      updateFrame();
      const scanning = Boolean(data.scan?.scanning);
      if (scanning) {
        updateInlineScan(data.scan);
        return;
      }
      clearInterval(state.scanTimer);
      state.scanTimer = null;
      updateInlineScan(null);
      toast('媒体库扫描完成。');
      const path = location.pathname;
      if (changed && (path === '/' || path.startsWith('/folder/') || path.startsWith('/connect'))) {
        await route({ keepScroll: true });
      }
    } catch (err) {
      clearInterval(state.scanTimer);
      state.scanTimer = null;
      setNet('offline', '已断开');
      toast('与本地服务的连接中断。');
    }
  }, 1500);
}

function updateInlineScan(scan) {
  const box = document.getElementById('scan-inline');
  if (!box) return;
  if (!scan) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const total = Number(scan.total) || 0;
  const done = Number(scan.done) || 0;
  const p = total ? done / total : 0;
  const bar = box.querySelector('.ef-progress');
  if (bar) {
    bar.style.setProperty('--p', String(p));
    const readout = bar.querySelector('.ef-field');
    if (readout) readout.textContent = `${pad2(Math.round(p * 100))}%`;
  }
  const label = box.querySelector('[data-scan-label]');
  if (label) label.textContent = scan.phase === 'collect' ? '正在读取文件夹' : `正在读取文件 ${done} / ${total}`;
  const bootBar = document.querySelector('.boot .ef-progress');
  if (bootBar) {
    bootBar.style.setProperty('--p', String(p));
    bootBar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    const bootLabel = bootBar.querySelector('[data-scan-label]');
    if (bootLabel) bootLabel.textContent = scan.phase === 'collect' ? '正在读取文件夹' : `正在读取文件 ${done} / ${total}`;
    const readout = bootBar.parentElement?.querySelector('.ef-field');
    if (readout) readout.textContent = `${done} / ${total || '—'}`;
  }
}

function initRouting() {
  document.addEventListener('click', (event) => {
    const anchor = event.target.closest('a[href]');
    if (!anchor) return;
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (anchor.target && anchor.target !== '_self') return;
    if (anchor.hasAttribute('download')) return;
    const url = new URL(anchor.href, location.href);
    if (url.origin !== location.origin) return;
    if (url.pathname.startsWith('/media/') || url.pathname.startsWith('/api/') || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/v3/')) return;
    if (url.pathname === location.pathname && url.hash) return;
    event.preventDefault();
    if (url.href === location.href) return;
    history.pushState(null, '', `${url.pathname}${url.search}${url.hash}`);
    route();
  });
  window.addEventListener('popstate', () => route({ fromHistory: true }));
}

function navigateTo(url) {
  if (`${location.pathname}${location.search}` === url) return;
  history.pushState(null, '', url);
  route();
}

async function route({ fromHistory = false, keepScroll = false } = {}) {
  if (state.auth?.enabled && !state.auth.authenticated) { renderLogin(); return; }
  if (state.midiStop) { try { state.midiStop(); } catch {} state.midiStop = null; }
  const token = ++state.routeToken;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  setNav(path);
  if (!keepScroll && !fromHistory) window.scrollTo({ top: 0, behavior: 'auto' });
  try {
    await ensureLibrary();
    if (token !== state.routeToken) return;
    if (path === '/') {
      setTitle('');
      renderHome();
      return;
    }
    if (path === '/search') {
      setTitle('搜索');
      await renderSearchPage();
      return;
    }
    if (path === '/files') {
      setTitle('文件');
      await renderFilesPage();
      return;
    }
    if (path === '/mid') {
      setTitle('MIDI');
      await renderMidPage();
      return;
    }
    if (path === '/convert') {
      setTitle('转换');
      await renderConvertPage();
      return;
    }
    if (path === '/connect') {
      setTitle('连接');
      await renderConnectPage();
      return;
    }
    if (path.startsWith('/folder/')) {
      const id = decodeURIComponent(path.slice('/folder/'.length));
      await renderCollection(id);
      return;
    }
    renderNotFound();
  } catch (err) {
    if (token !== state.routeToken) return;
    renderError(err);
  }
}

function renderError(err) {
  setNet('offline', '已断开');
  const canSearch = Boolean(window.EFMD?.showDiscovery);
  app.innerHTML = `
    <section class="notice-block">
      <p class="ef-eyebrow slash">Connection / 连接</p>
      <h1 class="ef-sheet-head" style="display:block;border-bottom:1px solid var(--ef-ink);font-size:2rem;margin:0.5rem 0 1rem">无法读取媒体库</h1>
      <p class="ef-notice" data-flag="注意">${esc(err.message || '本地服务没有响应。')} 请确认这台电脑上的服务仍在运行，手机与电脑连接同一个 Wi-Fi。</p>
      <p class="ef-actions">
        <button class="ef-btn go" type="button" id="retry-load">重新连接</button>
        ${canSearch ? '<button class="ef-btn" type="button" id="retry-discover">重新搜索服务器</button>' : ''}
      </p>
    </section>`;
  document.getElementById('retry-load')?.addEventListener('click', () => boot());
  document.getElementById('retry-discover')?.addEventListener('click', () => window.EFMD.showDiscovery());
}

function renderNotFound() {
  app.innerHTML = `
    <section class="notice-block">
      <p class="ef-eyebrow slash">404 / Not Found</p>
      <h1 style="font-size:2.5rem;margin:0.4rem 0 0.8rem">没有这个页面</h1>
      <p class="ef-empty">地址可能已经改变。回到资料库，重新选择一个文件夹。</p>
      <p class="ef-actions"><a class="ef-btn go" href="/" data-link>回到资料库</a></p>
    </section>`;
}

/* ------------------------------------------------------------------ *
 * Home
 * ------------------------------------------------------------------ */

function latestCollection() {
  const list = state.library?.collections || [];
  return [...list].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))[0] || null;
}

function renderScanning(lib) {
  const scan = lib.scan || {};
  const total = Number(scan.total) || 0;
  const done = Number(scan.done) || 0;
  const p = total ? done / total : 0;
  app.innerHTML = `
    <section class="boot" role="status" aria-live="polite">
      <p class="ef-eyebrow slash">Reading Library / 读取媒体库</p>
      <p class="boot-title">正在整理文件夹</p>
      <p class="ef-empty">第一次打开会读取文件的尺寸、时长与音乐标签，之后会快很多。</p>
      <div class="ef-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p * 100)}" style="--p:${p}">
        <span class="ef-eyebrow" data-scan-label>正在读取文件夹</span><span class="ef-field">${pad2(Math.round(p * 100))}%</span><i></i>
      </div>
      <p class="ef-field">${done} / ${total || '—'}</p>
    </section>`;
  updateInlineScan(scan);
}

function renderHome() {
  const lib = state.library;
  if (!lib) return;
  if (lib.scan?.error && !lib.collections?.length) {
    app.innerHTML = `
      <section class="notice-block">
        <p class="ef-eyebrow slash">Library / 媒体库</p>
        <h1 style="font-size:2.2rem;margin:0.4rem 0 1rem">没有找到媒体库目录</h1>
        <p class="ef-notice" data-flag="路径">${esc(lib.scan.error)}</p>
        <p class="ef-empty">在项目根目录运行服务，或使用 <code>--library "D:\\你的文件夹"</code> 指定媒体库路径。</p>
      </section>`;
    return;
  }
  if (lib.scan?.scanning && !lib.collections?.length) {
    renderScanning(lib);
    return;
  }

  const latest = latestCollection();
  const imageCollections = (lib.collections || []).filter((c) => c.coverUrl && c.counts.images > 0).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const featured = imageCollections[0] || latest;
  const counts = lib.counts || { collections: 0, images: 0, tracks: 0, items: 0 };
  const cover = featured?.coverUrl || '';
  const updated = latest ? fmtDate(latest.updatedAt) : '—';
  const scanNote = lib.scan?.scanning
    ? `<div id="scan-inline" class="scan-progress"><p class="ef-eyebrow slash">Scanning / 正在扫描</p><div class="ef-progress is-unknown" role="progressbar" aria-label="正在扫描媒体库"><span class="ef-eyebrow" data-scan-label>正在读取文件</span><span class="ef-field">—</span><i></i></div></div>`
    : '';

  app.innerHTML = `
    <section class="hero">
      <div class="hero-copy">
        <p class="ef-eyebrow slash">Local Media Archive / ${new Date().getFullYear()}</p>
        <h1 class="ef-wordmark hero-wordmark" aria-label="ARCHIVE LOCAL">
          <span class="solid ef-in-drive">ARCHIVE</span>
          <span class="hollow ef-in-drive" aria-hidden="true" style="animation-delay:120ms">LOCAL</span>
        </h1>
        <p class="hero-cn">本地媒资库</p>
        <p class="hero-lede">这台机器上的图像与音乐，按文件夹归档。打开文件夹，按文件时间翻阅；不经过云端，也不上传任何内容。</p>
        <ul class="ef-facts">
          <li><span class="ef-field">文件夹</span> ${count(counts.collections)}</li>
          <li><span class="ef-field">图像</span> ${count(counts.images)}</li>
          <li><span class="ef-field">曲目</span> ${count(counts.tracks)}</li>
          <li><span class="ef-field">更新</span> ${updated}</li>
        </ul>
        <div class="ef-actions hero-actions">
          <a class="ef-btn go" href="#index">浏览文件夹 <span class="sub">${pad2(counts.collections)}</span></a>
          <a class="ef-btn" href="/search" data-link>搜索全部</a>
        </div>
        ${scanNote}
      </div>
      <div class="hero-visual">
        ${featured ? `
        <figure class="ef-frame hero-frame">
          <span class="hero-frame-no">No.${pad2((lib.collections.findIndex((c) => c.id === featured.id) + 1) || 1)}</span>
          <div class="window">${cover ? `<img src="${esc(cover)}" alt="${esc(featured.name)} 的封面" />` : `<div class="cover-fallback">NO COVER</div>`}</div>
          <figcaption class="ef-plate">
            <b>${esc(featured.name)}</b>
            <span>${dateRange(featured)} │ ${countUnit(featured)}</span>
          </figcaption>
        </figure>
        <div class="hero-latest">
          <div>
            <p class="ef-eyebrow slash" style="margin:0 0 0.25rem">From the archive</p>
            <a href="/folder/${encodeURIComponent(featured.id)}" data-link>${esc(featured.name)}</a>
          </div>
          <p class="ef-field">${fmtDateTime(featured.updatedAt)}<br />${fmtBytes(featured.bytes)}</p>
        </div>` : ''}
      </div>
    </section>

    <section class="library-section" id="index">
      <div class="section-head">
        <div class="ef-pair"><span class="ef-eyebrow slash">Index / Folders</span><span>文件夹</span></div>
        <p class="ef-field"><span id="folder-visible-count">${count(counts.collections)}</span> / ${count(counts.collections)}</p>
      </div>
      <div class="index-tools">
        <div class="filter-chips" role="group" aria-label="按类型筛选">
          <button class="ef-chip" type="button" data-filter="all" aria-pressed="true">全部 <span class="n">${count(counts.collections)}</span></button>
          <button class="ef-chip" type="button" data-filter="image" aria-pressed="false">图像 <span class="n">${count(lib.collections.filter((c) => c.kind === 'image').length)}</span></button>
          <button class="ef-chip" type="button" data-filter="music" aria-pressed="false">音乐 <span class="n">${count(lib.collections.filter((c) => c.kind === 'music').length)}</span></button>
          <button class="ef-chip" type="button" data-filter="mixed" aria-pressed="false">混合 <span class="n">${count(lib.collections.filter((c) => c.kind === 'mixed').length)}</span></button>
        </div>
        <label class="ef-search index-search"><input id="index-search" type="search" placeholder="筛选文件夹名称" aria-label="筛选文件夹名称" value="${esc(state.homeQuery)}" /></label>
        <button class="ef-btn small" type="button" id="home-rescan">重新扫描</button>
      </div>
      <ol class="folder-list" id="folder-list"></ol>
    </section>`;

  updateFrame();
  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.homeFilter = btn.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((b) => {
        const on = b.dataset.filter === state.homeFilter;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderFolderRows();
    });
  });
  const search = document.getElementById('index-search');
  let timer = null;
  search?.addEventListener('input', () => {
    state.homeQuery = search.value;
    clearTimeout(timer);
    timer = setTimeout(renderFolderRows, 90);
  });
  document.getElementById('home-rescan')?.addEventListener('click', rescanLibrary);
  renderFolderRows();
  if (lib.scan?.scanning) {
    updateInlineScan(lib.scan);
    scheduleScanPoll();
  }
}

function renderFolderRows() {
  const listEl = document.getElementById('folder-list');
  if (!listEl || !state.library) return;
  const all = state.library.collections || [];
  let rows = [...all];
  if (state.homeFilter !== 'all') rows = rows.filter((c) => c.kind === state.homeFilter);
  if (state.homeQuery.trim()) {
    const q = state.homeQuery.trim().toLocaleLowerCase('zh-CN');
    rows = rows.filter((c) => c.name.toLocaleLowerCase('zh-CN').includes(q));
  }
  if (state.homeSort === 'updated') rows.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const indexOf = new Map(all.map((c, i) => [c.id, i + 1]));
  const visible = document.getElementById('folder-visible-count');
  if (visible) visible.textContent = count(rows.length);

  if (!all.length) {
    listEl.innerHTML = `
      <li style="padding:2rem 0">
        <p class="ef-empty">媒体库还没有内容。把图像或音乐文件夹放进 <code>library/</code>，然后重新扫描。</p>
        <p class="ef-actions"><button class="ef-btn go" type="button" id="empty-rescan">重新扫描媒体库</button></p>
      </li>`;
    document.getElementById('empty-rescan')?.addEventListener('click', rescanLibrary);
    return;
  }
  if (!rows.length) {
    listEl.innerHTML = '<li style="padding:2rem 0"><p class="ef-empty">没有符合这个筛选的文件夹。换一个类型或清空搜索。</p></li>';
    return;
  }

  listEl.innerHTML = rows
    .map((c) => {
      const seen = new Set();
      const previews = (c.preview || [])
        .filter((p) => {
          const key = p.thumb || p.id;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 3)
        .map((p) => (p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy" />` : `<span class="no-art">NO ART</span>`))
        .join('');
      return `
      <li>
        <a class="folder-row" href="/folder/${encodeURIComponent(c.id)}" data-link>
          <span class="folder-no">No.${pad2(indexOf.get(c.id) || 0)}</span>
          <span class="folder-title">
            <b>${esc(c.name)}</b>
            <small>${dateRange(c)} │ ${fmtBytes(c.bytes)}</small>
          </span>
          <span class="folder-previews" aria-hidden="true">${previews || '<span class="no-art">NO ART</span>'}</span>
          <span class="folder-kind kind-${esc(c.kind)}">${kindLabel(c.kind)}</span>
          <span class="folder-count"><b>${count(c.counts.total)}</b><span>${c.kind === 'music' ? '首' : c.kind === 'image' ? '张' : '项'}</span></span>
          <span class="folder-open">打开</span>
        </a>
      </li>`;
    })
    .join('');
}

async function rescanLibrary() {
  try {
    await api('/api/rescan', { method: 'POST' });
    toast('已开始重新扫描。');
    state.library = await api('/api/library');
    updateFrame();
    scheduleScanPoll();
    await route({ keepScroll: true });
  } catch (err) {
    toast(err.message || '无法开始扫描。');
  }
}

/* ------------------------------------------------------------------ *
 * Collection detail
 * ------------------------------------------------------------------ */

async function renderCollection(id) {
  const data = await api(`/api/collections/${encodeURIComponent(id)}`);
  const collection = data.collection;
  state.detail = collection;
  state.photoSort = 'desc';
  const index = (state.library?.collections.findIndex((c) => c.id === id) ?? -1) + 1;
  const images = collection.items.filter((i) => i.kind === 'image');
  const tracks = collection.items.filter((i) => i.kind === 'audio');
  const hasMusic = tracks.length > 0;
  const primary = hasMusic
    ? `<button class="ef-btn go" type="button" id="detail-play">播放全部 <span class="sub">${count(tracks.length)} 首</span></button>`
    : images.length
      ? `<button class="ef-btn go" type="button" id="detail-browse">从最新看起</button>`
      : '';
  const secondary = hasMusic && images.length ? '<a class="ef-btn" href="#photos">查看图像</a>' : '';
  const primaryArtist = tracks.find((t) => t.artist)?.artist || '';
  const album = tracks.find((t) => t.album)?.album || '';
  const year = tracks.find((t) => t.year)?.year || '';
  const totalTime = totalDuration(tracks);

  const aside = hasMusic
    ? `<aside class="collection-aside">
        <div class="cover-panel">
          <div class="cover-frame">
            ${collection.coverUrl ? `<img src="${esc(collection.coverUrl)}" alt="${esc(collection.name)} 的封面" />` : `<div class="cover-fallback">NO COVER</div>`}
          </div>
          <div class="cover-caption">
            <h2>${esc(primaryArtist || album || collection.name)}</h2>
            <p>${esc(album || collection.name)}${year ? ` │ ${year}` : ''}</p>
          </div>
          <ul class="ef-ledger aside-ledger">
            <li><span>曲目</span><span class="ef-field">${count(tracks.length)} 首</span></li>
            <li><span>总时长</span><span class="ef-field">${fmtDuration(totalTime)}</span></li>
            ${images.length ? `<li><span>图像</span><span class="ef-field">${count(images.length)} 张</span></li>` : ''}
            <li><span>占用</span><span class="ef-field">${fmtBytes(collection.bytes)}</span></li>
          </ul>
          <p class="aside-path">library / ${esc(collection.rel || collection.name)}</p>
        </div>
      </aside>`
    : '';

  const imageBlock = images.length
    ? `<section class="collection-block" id="photos">
        <div class="block-head">
          <h2>图像 <span class="ef-field">${count(images.length)} 张</span></h2>
          <div class="ef-field">
            <span>按文件时间</span>
            <button class="sort-btn" type="button" id="photo-sort">最新在前 ↓</button>
          </div>
        </div>
        <div class="photo-grid" id="photo-grid"></div>
      </section>`
    : '';

  const trackBlock = hasMusic
    ? `<section class="collection-block" id="tracks">
        <div class="block-head">
          <h2>曲目 <span class="ef-field">${count(tracks.length)} 首 │ ${fmtDuration(totalTime)}</span></h2>
          <div class="ef-field"><span>按文件时间</span><span>最新在前 ↓</span></div>
        </div>
        <ol class="tracklist" id="tracklist">
          ${tracks
            .map((item, i) => {
              const no = String(i + 1).padStart(2, '0');
              return `
              <li>
                <button class="track-row" type="button" data-track-index="${i}" data-track-id="${esc(item.id)}">
                  <span class="track-play" aria-hidden="true">${svgPlay}</span>
                  <span class="track-no">${no}</span>
                  <span class="track-main">
                    <span class="track-name">${esc(item.name)}</span>
                    <span class="track-sub">
                      <span>${esc(item.artist || '未标注作者')}</span>
                      ${item.album ? `<span class="album">│ ${esc(item.album)}</span>` : ''}
                    </span>
                  </span>
                  <span class="track-badges">
                    ${item.hasLyrics ? '<span class="track-badge">词</span>' : ''}
                    <span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
                  </span>
                  <span class="track-duration">${fmtDuration(item.duration)}</span>
                </button>
              </li>`;
            })
            .join('')}
        </ol>
      </section>`
    : '';

  app.innerHTML = `
    <article class="collection">
      <p class="collection-crumb ef-field">
        <a href="/" data-link>全部文件夹</a>
        <span>No.${pad2(index || 1)}</span>
        <span>${kindLabel(collection.kind)}</span>
      </p>
      <div class="collection-title-row">
        <div>
          <p class="ef-eyebrow slash">Collection / ${esc(collection.rel || collection.name)}</p>
          <h1 class="collection-title">${esc(collection.name)}</h1>
        </div>
        <div class="ef-actions">${primary}${secondary}${canWriteNow() ? '<button class="ef-btn" type="button" id="collection-upload">上传文件 <span class="sub">↑</span></button><input type="file" id="collection-file" accept="image/*,audio/*,.lrc" multiple class="file-input-hidden" />' : ''}</div>
      </div>
      <ul class="ef-facts collection-fields">
        <li>${count(collection.counts.total)} 项</li>
        <li>${dateRange(collection)}</li>
        <li>${fmtBytes(collection.bytes)}</li>
        <li>更新 ${fmtDateTime(collection.updatedAt)}</li>
      </ul>
      <div class="ef-tri" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="collection-body ${hasMusic ? 'has-aside' : ''}">
        ${aside}
        <div class="collection-main">
          ${imageBlock}
          ${trackBlock}
        </div>
      </div>
    </article>`;

  setTitle(collection.name);
  state.currentPhotos = [...images].sort((a, b) => new Date(b.time) - new Date(a.time));
  if (images.length) renderPhotoGrid();
  syncPlayerToRows();

  document.getElementById('detail-play')?.addEventListener('click', () => {
    if (!tracks.length) return;
    playQueue(tracks, 0, collection);
  });
  const collectionInput = document.getElementById('collection-file');
  document.getElementById('collection-upload')?.addEventListener('click', () => collectionInput?.click());
  collectionInput?.addEventListener('change', () => {
    const files = [...collectionInput.files];
    collectionInput.value = '';
    if (files.length) uploadFilesTo('/api/upload?collection=' + encodeURIComponent(collection.id), files);
  });
  document.getElementById('detail-browse')?.addEventListener('click', () => {
    openViewer(state.currentPhotos, 0);
  });
  document.getElementById('photo-sort')?.addEventListener('click', () => {
    state.photoSort = state.photoSort === 'desc' ? 'asc' : 'desc';
    const btn = document.getElementById('photo-sort');
    if (btn) btn.textContent = state.photoSort === 'desc' ? '最新在前 ↓' : '最早在前 ↑';
    renderPhotoGrid();
  });
  document.getElementById('photo-grid')?.addEventListener('click', (event) => {
    const card = event.target.closest('[data-photo-index]');
    if (!card) return;
    openViewer(state.currentPhotos, Number(card.dataset.photoIndex));
  });
  document.getElementById('tracklist')?.addEventListener('click', (event) => {
    const row = event.target.closest('[data-track-index]');
    if (!row) return;
    const i = Number(row.dataset.trackIndex);
    if (state.playing.collectionId === collection.id && state.playing.index === i) {
      togglePlay();
      return;
    }
    playQueue(tracks, i, collection);
  });

  const query = new URLSearchParams(location.search);
  const playId = query.get('play');
  const imageId = query.get('image');
  if (playId) {
    const i = tracks.findIndex((t) => t.id === playId);
    if (i >= 0) playQueue(tracks, i, collection);
    history.replaceState(null, '', `/folder/${encodeURIComponent(collection.id)}`);
  } else if (imageId) {
    const i = state.currentPhotos.findIndex((p) => p.id === imageId);
    if (i >= 0) openViewer(state.currentPhotos, i);
    history.replaceState(null, '', `/folder/${encodeURIComponent(collection.id)}`);
  }
}

function renderPhotoGrid() {
  const grid = document.getElementById('photo-grid');
  if (!grid) return;
  const images = [...(state.detail?.items || []).filter((i) => i.kind === 'image')];
  images.sort((a, b) => (state.photoSort === 'desc' ? new Date(b.time) - new Date(a.time) : new Date(a.time) - new Date(b.time)));
  state.currentPhotos = images;
  grid.innerHTML = images
    .map((item, i) => {
      const ratio = item.width && item.height ? `${item.width} / ${item.height}` : '4 / 3';
      return `
      <button class="photo-card" type="button" data-photo-index="${i}" aria-label="查看 ${esc(item.name)}">
        <span class="photo-shell" style="aspect-ratio:${ratio}">
          <img src="${esc(item.thumb)}" alt="${esc(item.name)}" loading="lazy" decoding="async" />
          <span class="photo-no">No.${pad2(i + 1)}</span>
        </span>
        <span class="photo-caption">
          <span class="name">${esc(item.name)}</span>
          <time datetime="${esc(item.time)}">${fmtDate(item.time)}</time>
        </span>
      </button>`;
    })
    .join('');
}

/* ------------------------------------------------------------------ *
 * Image viewer
 * ------------------------------------------------------------------ */

function openViewer(list, index) {
  if (!list?.length) return;
  state.viewerList = list;
  state.viewerIndex = Math.max(0, Math.min(list.length - 1, index));
  if (!viewerEl.open) viewerEl.showModal();
  renderViewer();
}

function renderViewer() {
  const item = state.viewerList[state.viewerIndex];
  if (!item) return;
  const img = document.getElementById('viewer-img');
  const empty = document.getElementById('viewer-empty');
  document.getElementById('viewer-count').textContent = `IMAGE / ${pad2(state.viewerIndex + 1)} OF ${pad2(state.viewerList.length)}`;
  document.getElementById('viewer-title').textContent = item.name;
  const viewerDownload = document.getElementById('viewer-download');
  if (viewerDownload) {
    viewerDownload.href = `/api/download/${encodeURIComponent(item.id)}`;
    viewerDownload.setAttribute('download', item.fileName || item.name);
  }
  document.getElementById('viewer-fields').textContent = `${item.width && item.height ? `${item.width} × ${item.height}` : '尺寸未知'} │ ${fmtBytes(item.size)}`;
  document.getElementById('viewer-hint').textContent = `${state.viewerIndex + 1} / ${state.viewerList.length} │ ← → 切换 │ Esc 关闭`;
  empty.hidden = true;
  img.hidden = false;
  const needsConverted = ['.heic', '.heif', '.tif', '.tiff'].includes(String(item.ext || '').toLowerCase());
  img.src = needsConverted ? `/api/thumb/${encodeURIComponent(item.id)}?w=1600` : `/media/${encodeURIComponent(item.id)}`;
  img.alt = item.name;
  document.getElementById('viewer-prev').disabled = state.viewerList.length < 2;
  document.getElementById('viewer-next').disabled = state.viewerList.length < 2;
  const preload = (i) => {
    const candidate = state.viewerList[i];
    if (candidate) {
      const pre = new Image();
      pre.src = `/media/${encodeURIComponent(candidate.id)}`;
    }
  };
  preload(state.viewerIndex + 1);
  preload(state.viewerIndex - 1);
}

function stepViewer(delta) {
  if (!state.viewerList.length) return;
  const next = state.viewerIndex + delta;
  if (next < 0 || next >= state.viewerList.length) return;
  state.viewerIndex = next;
  renderViewer();
}

function wireViewer() {
  const img = document.getElementById('viewer-img');
  img.addEventListener('error', () => {
    img.hidden = true;
    document.getElementById('viewer-empty').hidden = false;
  });
  document.getElementById('viewer-close').addEventListener('click', () => viewerEl.close());
  document.getElementById('viewer-prev').addEventListener('click', () => stepViewer(-1));
  document.getElementById('viewer-next').addEventListener('click', () => stepViewer(1));
  viewerEl.addEventListener('click', (event) => {
    if (event.target === viewerEl) viewerEl.close();
  });
  document.addEventListener('keydown', (event) => {
    if (!viewerEl.open) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepViewer(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepViewer(1);
    }
  });
}

/* ------------------------------------------------------------------ *
 * Search
 * ------------------------------------------------------------------ */

async function renderSearchPage() {
  const initial = new URLSearchParams(location.search).get('q') || '';
  state.searchQuery = initial;
  app.innerHTML = `
    <section class="page search-page">
      <header class="page-head">
        <div>
          <p class="ef-eyebrow slash">Search / All folders</p>
          <h1>搜索</h1>
        </div>
        <p class="ef-field">文件名 │ 曲名 │ 作者 │ 专辑 │ 文件夹</p>
      </header>
      <div class="search-bar">
        <label class="ef-search"><input id="search-input" type="search" value="${esc(initial)}" placeholder="输入关键词" aria-label="搜索媒体库" autofocus /></label>
        <button class="ef-btn" type="button" id="search-clear">清空</button>
      </div>
      <div class="search-meta">
        <p class="ef-eyebrow slash" id="search-count">Input / 等待输入</p>
        <p class="ef-field" id="search-note"></p>
      </div>
      <div id="search-results"></div>
    </section>`;
  setTitle('搜索');
  const input = document.getElementById('search-input');
  const run = async (q, immediate = false) => {
    state.searchQuery = q;
    const token = ++state.searchToken;
    const url = new URL(location.href);
    if (q.trim()) url.searchParams.set('q', q);
    else url.searchParams.delete('q');
    history.replaceState(null, '', `${url.pathname}${url.search}`);
    if (!q.trim()) {
      document.getElementById('search-count').textContent = 'Input / 等待输入';
      document.getElementById('search-results').innerHTML = renderSearchPrompt();
      document.getElementById('search-note').textContent = '';
      return;
    }
    document.getElementById('search-count').textContent = 'Searching / 搜索中';
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
      if (token !== state.searchToken) return;
      state.searchResults = data.results;
      renderSearchResults(data);
    } catch (err) {
      if (token !== state.searchToken) return;
      document.getElementById('search-results').innerHTML = `<p class="ef-notice" data-flag="注意">${esc(err.message)}</p>`;
    }
  };
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => run(input.value), 160);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      clearTimeout(timer);
      run(input.value);
    }
  });
  document.getElementById('search-clear').addEventListener('click', () => {
    input.value = '';
    input.focus();
    run('');
  });
  if (initial.trim()) await run(initial);
  else document.getElementById('search-results').innerHTML = renderSearchPrompt();
  input.focus();
  const pos = input.value.length;
  input.setSelectionRange(pos, pos);
}

function renderSearchPrompt() {
  const list = (state.library?.collections || []).slice(0, 4);
  if (!list.length) {
    return '<p class="ef-empty">媒体库里还没有文件。添加文件夹后，可以在这里搜索文件名、曲名和作者。</p>';
  }
  return `
    <div class="search-group">
      <h2>从文件夹开始</h2>
      <ul class="search-rows">
        ${list
          .map(
            (c) => `
          <li>
            <a class="search-row" href="/folder/${encodeURIComponent(c.id)}" data-link>
              ${c.coverUrl ? `<img class="search-thumb" src="${esc(c.coverUrl)}" alt="" loading="lazy" />` : '<span class="search-thumb-fallback">NO ART</span>'}
              <span class="search-main"><span class="search-name">${esc(c.name)}</span><span class="search-sub">${kindLabel(c.kind)} │ ${countUnit(c)} │ ${dateRange(c)}</span></span>
              <span class="search-side">打开</span>
            </a>
          </li>`
          )
          .join('')}
      </ul>
    </div>`;
}

function renderSearchResults(data) {
  const results = data.results || [];
  const countEl = document.getElementById('search-count');
  const noteEl = document.getElementById('search-note');
  countEl.textContent = `Results / ${count(results.length)} 条`;
  noteEl.textContent = data.scan?.scanning ? '媒体库正在扫描，结果可能不完整。' : results.length >= 80 ? '只显示前 80 条。' : '';
  if (!results.length) {
    document.getElementById('search-results').innerHTML = `<p class="ef-empty">没有找到与「${esc(state.searchQuery.trim())}」匹配的文件。换一个关键词，或直接在文件夹里翻阅。</p>`;
    return;
  }
  const groups = [
    { key: 'image', title: '图像', items: results.filter((r) => r.kind === 'image') },
    { key: 'audio', title: '音乐', items: results.filter((r) => r.kind === 'audio') },
  ].filter((g) => g.items.length);
  document.getElementById('search-results').innerHTML = groups
    .map(
      (group) => `
      <section class="search-group">
        <h2>${group.title} <span class="ef-field">${count(group.items.length)}</span></h2>
        <ul class="search-rows">
          ${group.items
            .map((item) => {
              const thumb = item.thumb || item.art;
              const href =
                item.kind === 'image'
                  ? `/folder/${encodeURIComponent(item.collectionId)}?image=${encodeURIComponent(item.id)}`
                  : `/folder/${encodeURIComponent(item.collectionId)}?play=${encodeURIComponent(item.id)}`;
              const sub =
                item.kind === 'image'
                  ? `${item.collectionName} │ ${item.width && item.height ? `${item.width} × ${item.height}` : '尺寸未知'}`
                  : `${item.artist || '未标注作者'}${item.duration ? ` │ ${fmtDuration(item.duration)}` : ''} │ ${item.collectionName}`;
              return `
              <li>
                <a class="search-row" href="${href}" data-link>
                  ${thumb ? `<img class="search-thumb" src="${esc(thumb)}" alt="" loading="lazy" />` : '<span class="search-thumb-fallback">NO ART</span>'}
                  <span class="search-main"><span class="search-name">${esc(item.name)}</span><span class="search-sub">${esc(sub)}</span></span>
                  <span class="search-side">${item.kind === 'image' ? fmtDate(item.time) : fmtDuration(item.duration)}</span>
                </a>
              </li>`;
            })
            .join('')}
        </ul>
      </section>`
    )
    .join('');
}

/* ------------------------------------------------------------------ *
 * Connect
 * ------------------------------------------------------------------ */

function uploadWithProgress(url, files, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.message || `上传失败 (${xhr.status})`));
    });
    xhr.addEventListener('error', () => reject(new Error('上传连接中断。')));
    const form = new FormData();
    for (const file of files) form.append('files', file, file.name);
    xhr.send(form);
  });
}

function uploadStatus(percent, text) {
  let box = document.getElementById('upload-status');
  if (!box) {
    box = document.createElement('div');
    box.id = 'upload-status';
    box.className = 'upload-status';
    box.innerHTML = '<div><span data-upload-text>上传中</span><b data-upload-pct>0%</b></div><i><em></em></i>';
    document.body.append(box);
  }
  box.querySelector('[data-upload-text]').textContent = text;
  box.querySelector('[data-upload-pct]').textContent = `${percent}%`;
  box.querySelector('em').style.width = `${percent}%`;
  box.classList.add('visible');
}

function hideUploadStatus() {
  const box = document.getElementById('upload-status');
  if (box) box.classList.remove('visible');
}

async function uploadFilesTo(url, files) {
  uploadStatus(0, `准备上传 ${files.length} 个文件`);
  try {
    const data = await uploadWithProgress(url, files, (percent) => uploadStatus(percent, `上传 ${files.length} 个文件`));
    uploadStatus(100, '上传完成');
    toast(`${data.files?.length || files.length} 个文件已上传。`);
    setTimeout(hideUploadStatus, 700);
    await route({ keepScroll: true });
  } catch (error) {
    hideUploadStatus();
    toast(error.message || '上传失败。');
  }
}

function filesSubnav(active) {
  const items = [
    ['files', '/files', '文件管理', 'Files'],
    ['mid', '/mid', 'MIDI 可视化', 'MID'],
    ['convert', '/convert', '音频转换', 'Convert'],
  ];
  return `<nav class="files-subnav" aria-label="文件工具">${items.map(([key, href, label, sub]) => `
    <a href="${href}" data-link class="${active === key ? 'active' : ''}"><small>${sub}</small>${label}</a>`).join('')}</nav>`;
}

async function uploadManagedFiles(url, files) {
  uploadStatus(0, `准备上传 ${files.length} 个文件`);
  try {
    const data = await uploadWithProgress(url, files, (percent) => uploadStatus(percent, `上传 ${files.length} 个文件`));
    uploadStatus(100, '上传完成');
    const media = data.media?.length || 0;
    const shared = data.shared?.length || 0;
    toast(`${media} 个媒体进入媒体库，${shared} 个文件进入共享区。`);
    setTimeout(hideUploadStatus, 700);
    await route({ keepScroll: true });
  } catch (error) {
    hideUploadStatus();
    toast(error.message || '上传失败。');
  }
}

async function renderFilesPage() {
  const data = await api('/api/manage');
  const packages = data.packages || [];
  const shared = data.shared || [];
  const media = data.media || [];
  const collections = data.collections || [];
  const canWrite = canWriteNow();
  const mediaExt = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|tiff?|mp3|wav|flac|m4a|aac|ogg|opus|wma|lrc)$/i;
  app.innerHTML = `
    <article class="files-page">
      ${filesSubnav('files')}
      <header class="files-head">
        <div>
          <p class="ef-eyebrow slash">Files / Manager</p>
          <h1 class="ef-sheet-head">文件</h1>
          <p class="ef-empty">图片、音频和 LRC 自动进入媒体库；其他文件自动进入共享区。也可以在这里管理、下载和删除。</p>
        </div>
        <div class="files-count"><span class="ef-eyebrow">MEDIA</span><b>${pad2(media.length)}</b></div>
      </header>

      ${canWrite ? '' : '<p class="ef-notice" data-flag="权限">当前账号只读，可以浏览和下载，但不能上传、移动或删除文件。</p>'}
      <section class="upload-zone manager-zone" id="manage-drop">
        <input type="file" id="manage-input" multiple class="file-input-hidden" />
        <div>
          <p class="ef-eyebrow">Smart Upload / 自动分流</p>
          <h2>上传文件</h2>
          <p>图片/音频/LRC → 媒体库；APK、EXE、MID、ZIP 等 → 共享文件。</p>
          <label class="folder-select">目标文件夹
            <select id="manage-folder">
              <option value="">未分组 / 根目录</option>
              ${collections.map((c) => `<option value="${esc(c.id)}">${esc(c.rel || c.name)}</option>`).join('')}
            </select>
          </label>
        </div>
        <button class="ef-btn go" type="button" id="manage-pick">选择文件 <span class="sub">↑</span></button>
      </section>

      <section class="files-section">
        <div class="block-head"><h2>媒体库 <span class="ef-field">Library</span></h2><span class="ef-field">图片 / 音频 / LRC</span></div>
        ${media.length ? `<div class="file-list media-list">${media.slice(0, 60).map((item) => `
          <div class="file-row media-row">
            <span class="media-kind ${item.kind}">${item.kind === 'image' ? 'IMG' : 'AUD'}</span>
            <div class="file-main"><b>${esc(item.fileName || item.name)}</b><span>${esc(item.collectionName || '未分组')} │ ${fmtBytes(item.size)} │ ${fmtDateTime(item.time)}</span></div>
            <a class="ef-btn small" href="${item.downloadUrl}" download>下载 ↓</a>
            <button class="icon-close file-delete" type="button" data-delete-media="${esc(item.id)}" aria-label="删除 ${esc(item.fileName || item.name)}">×</button>
          </div>`).join('')}</div>` : '<p class="ef-empty">媒体库还没有文件。</p>'}
      </section>

      <section class="files-section">
        <div class="block-head"><h2>共享文件 <span class="ef-field">Shared</span></h2><span class="ef-field">${esc(data.sharedDir || 'shared')}/</span></div>
        ${shared.length ? `<div class="file-list">${shared.map((file) => `
          <div class="file-row">
            <span class="file-ext">${esc((file.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase())}</span>
            <div class="file-main"><b>${esc(file.name)}</b><span>${fmtBytes(file.size)} │ ${fmtDateTime(file.mtime)}</span></div>
            ${mediaExt.test(file.name) ? `<button class="ef-btn small" type="button" data-move-file="${esc(file.name)}">移入媒体库 →</button>` : ''}
            <a class="ef-btn small" href="${file.url}" download>下载 ↓</a>
            <button class="icon-close file-delete" type="button" data-delete-file="${esc(file.name)}" aria-label="删除 ${esc(file.name)}">×</button>
          </div>`).join('')}</div>` : '<p class="ef-empty">还没有共享文件。上传 APK、EXE、MIDI 或 ZIP 会出现在这里。</p>'}
      </section>

      <section class="files-section">
        <div class="block-head"><h2>安装包 <span class="ef-field">Packages</span></h2><span class="ef-field">桌面服务提供完整下载</span></div>
        <div class="package-grid">
          ${packages.map((pkg) => `
            <article class="package-card ${pkg.available ? '' : 'unavailable'}">
              <div class="package-icon">${pkg.id === 'setup' ? 'EXE' : 'APK'}</div>
              <div class="package-main">
                <h3>${esc(pkg.label)}</h3>
                <p>${pkg.available ? fmtBytes(pkg.size) : '当前服务不提供这个包'}</p>
              </div>
              ${pkg.available
                ? `<a class="ef-btn go" href="${pkg.url}" download>下载 <span class="sub">↓</span></a>`
                : '<span class="ef-field">仅 Windows 服务</span>'}
            </article>`).join('')}
        </div>
      </section>
    </article>`;

  const input = document.getElementById('manage-input');
  const drop = document.getElementById('manage-drop');
  const pick = () => input?.click();
  document.getElementById('manage-pick')?.addEventListener('click', pick);
  input?.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) {
      const collection = document.getElementById('manage-folder')?.value || '';
      uploadManagedFiles('/api/manage/upload' + (collection ? '?collection=' + encodeURIComponent(collection) : ''), files);
    }
  });
  drop?.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('dragging'); });
  drop?.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop?.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('dragging');
    const files = [...event.dataTransfer.files];
    if (files.length) {
      const collection = document.getElementById('manage-folder')?.value || '';
      uploadManagedFiles('/api/manage/upload' + (collection ? '?collection=' + encodeURIComponent(collection) : ''), files);
    }
  });
  document.querySelectorAll('[data-delete-media]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm('从媒体库删除这个文件？')) return;
      try {
        await api(`/api/manage/library/${encodeURIComponent(button.dataset.deleteMedia)}`, { method: 'DELETE' });
        toast('媒体文件已删除。');
        await renderFilesPage();
      } catch (error) { toast(error.message || '删除失败。'); }
    });
  });
  document.querySelectorAll('[data-delete-file]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirm(`删除共享文件 ${button.dataset.deleteFile}？`)) return;
      try {
        await api(`/api/files/${encodeURIComponent(button.dataset.deleteFile)}`, { method: 'DELETE' });
        toast('文件已删除。');
        await renderFilesPage();
      } catch (error) { toast(error.message || '删除失败。'); }
    });
  });
  document.querySelectorAll('[data-move-file]').forEach((button) => {
    button.addEventListener('click', async () => {
      try {
        await api('/api/manage/move', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: button.dataset.moveFile }) });
        toast('已移入媒体库。');
        await renderFilesPage();
      } catch (error) { toast(error.message || '移动失败。'); }
    });
  });
}

async function renderMidPage() {
  const data = await api('/api/files');
  const files = (data.shared || []).filter((file) => /\.midi?$/i.test(file.name));
  app.innerHTML = `
    <article class="files-page mid-page">
      ${filesSubnav('mid')}
      <header class="files-head">
        <div>
          <p class="ef-eyebrow slash">MIDI / Piano Roll</p>
          <h1 class="ef-sheet-head">MIDI 可视化</h1>
          <p class="ef-empty">上传或选择共享区里的 .mid/.midi 文件，查看钢琴卷帘并用 Web Audio 合成播放。</p>
        </div>
        <div class="files-count"><span class="ef-eyebrow">FILES</span><b>${pad2(files.length)}</b></div>
      </header>

      <section class="upload-zone manager-zone" id="mid-drop">
        <input type="file" id="mid-input" accept=".mid,.midi,audio/midi,audio/x-midi" multiple class="file-input-hidden" />
        <div>
          <p class="ef-eyebrow">Upload / 上传</p>
          <h2>添加 MIDI 文件</h2>
          <p>MIDI 属于共享文件，保存到 ${esc(data.sharedDir || 'shared')}/。</p>
        </div>
        <button class="ef-btn go" type="button" id="mid-pick">选择 MIDI <span class="sub">↑</span></button>
      </section>

      <section class="files-section">
        <div class="block-head"><h2>文件 <span class="ef-field">MIDI</span></h2><span class="ef-field">本地解析，不上传第三方</span></div>
        ${files.length ? `<div class="file-list">${files.map((file) => `
          <div class="file-row">
            <span class="file-ext">MID</span>
            <div class="file-main"><b>${esc(file.name)}</b><span>${fmtBytes(file.size)} │ ${fmtDateTime(file.mtime)}</span></div>
            <button class="ef-btn small mid-load" type="button" data-mid-file="${esc(file.name)}">载入 →</button>
            <a class="ef-btn small" href="${file.url}" download>下载 ↓</a>
          </div>`).join('')}</div>` : '<p class="ef-empty">共享区还没有 MIDI 文件。</p>'}
      </section>

      <section class="mid-player" id="mid-player" hidden>
        <div class="block-head">
          <h2 id="mid-title">—</h2>
          <span class="ef-field" id="mid-meta">—</span>
        </div>
        <canvas id="mid-canvas" aria-label="MIDI 钢琴卷帘"></canvas>
        <div class="mid-controls">
          <button class="ef-btn go" type="button" id="mid-play">播放 <span class="sub">▶</span></button>
          <button class="ef-btn" type="button" id="mid-stop">停止</button>
          <span class="ef-field" id="mid-progress">00:00 / 00:00</span>
        </div>
      </section>
    </article>`;

  const input = document.getElementById('mid-input');
  const drop = document.getElementById('mid-drop');
  document.getElementById('mid-pick')?.addEventListener('click', () => input?.click());
  input?.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) uploadFilesTo('/api/files/upload', files);
  });
  drop?.addEventListener('dragover', (event) => { event.preventDefault(); drop.classList.add('dragging'); });
  drop?.addEventListener('dragleave', () => drop.classList.remove('dragging'));
  drop?.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('dragging');
    const files = [...event.dataTransfer.files];
    if (files.length) uploadFilesTo('/api/files/upload', files);
  });

  let parsed = null;
  let lastProgress = 0;
  const canvas = document.getElementById('mid-canvas');
  const redraw = () => window.EFMD_MIDI?.draw(canvas, parsed, lastProgress);
  const load = async (name) => {
    try {
      window.EFMD_MIDI?.stop();
      const response = await fetch('/api/files/download/' + encodeURIComponent(name));
      if (!response.ok) throw new Error('读取失败');
      parsed = window.EFMD_MIDI.parse(await response.arrayBuffer());
      lastProgress = 0;
      document.getElementById('mid-player').hidden = false;
      document.getElementById('mid-title').textContent = name;
      document.getElementById('mid-meta').textContent = `${parsed.tracks} 轨 │ ${parsed.notes.length} 音符 │ ${fmtDuration(parsed.duration)}`;
      document.getElementById('mid-progress').textContent = `00:00 / ${fmtDuration(parsed.duration)}`;
      redraw();
      document.getElementById('mid-player').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      toast(error.message || 'MIDI 解析失败。');
    }
  };
  document.querySelectorAll('[data-mid-file]').forEach((button) => {
    button.addEventListener('click', () => load(button.dataset.midFile));
  });
  document.getElementById('mid-play')?.addEventListener('click', () => {
    if (!parsed) return;
    try {
      const handle = window.EFMD_MIDI.play(parsed, {
        from: lastProgress >= 0.995 ? 0 : lastProgress * parsed.duration,
        onProgress: (p) => {
          lastProgress = p;
          redraw();
          document.getElementById('mid-progress').textContent = `${fmtDuration(p * parsed.duration)} / ${fmtDuration(parsed.duration)}`;
        },
        onEnd: () => {
          lastProgress = 0;
          redraw();
          state.midiStop = null;
        },
        onError: (error) => toast(error.message || '音频无法启动，请检查媒体音量。'),
      });
      state.midiStop = handle.stop;
    } catch (error) {
      toast(error.message || '无法播放。');
    }
  });
  document.getElementById('mid-stop')?.addEventListener('click', () => {
    state.midiStop?.();
    state.midiStop = null;
    lastProgress = 0;
    redraw();
  });
  window.addEventListener('resize', redraw, { passive: true });
  if (files.length) load(files[0].name);
}

function encodeWav(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const frames = buffer.length;
  const bytes = frames * channels * 2;
  const out = new ArrayBuffer(44 + bytes);
  const view = new DataView(out);
  const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, bytes, true);
  const data = [];
  for (let c = 0; c < channels; c++) data.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}

function encodeMp3(buffer, bitrate = 192) {
  const lame = window.lamejs;
  if (!lame) throw new Error('MP3 编码器未加载。');
  const channels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const left = new Int16Array(buffer.length);
  const right = channels > 1 ? new Int16Array(buffer.length) : null;
  const l = buffer.getChannelData(0);
  const r = channels > 1 ? buffer.getChannelData(1) : null;
  for (let i = 0; i < buffer.length; i++) {
    left[i] = Math.max(-1, Math.min(1, l[i])) < 0 ? Math.max(-1, l[i]) * 0x8000 : Math.min(1, l[i]) * 0x7fff;
    if (right) right[i] = Math.max(-1, Math.min(1, r[i])) < 0 ? Math.max(-1, r[i]) * 0x8000 : Math.min(1, r[i]) * 0x7fff;
  }
  const encoder = new lame.Mp3Encoder(channels, sampleRate, bitrate);
  const chunks = [];
  const block = 1152;
  for (let i = 0; i < left.length; i += block) {
    const lc = left.subarray(i, i + block);
    const rc = right ? right.subarray(i, i + block) : undefined;
    const encoded = channels > 1 ? encoder.encodeBuffer(lc, rc) : encoder.encodeBuffer(lc);
    if (encoded.length) chunks.push(new Int8Array(encoded));
  }
  const tail = encoder.flush();
  if (tail.length) chunks.push(new Int8Array(tail));
  return new Blob(chunks, { type: 'audio/mpeg' });
}

async function renderConvertPage() {
  const data = await api('/api/manage');
  const audioExt = /\.(mp3|wav|flac|m4a|aac|ogg|opus|wma|aiff?|alac)$/i;
  const sources = [
    ...(data.media || []).filter((item) => item.kind === 'audio').map((item) => ({ value: 'lib:' + item.id, label: `${item.fileName || item.name} · ${item.collectionName || '未分组'}`, kind: 'library' })),
    ...(data.shared || []).filter((file) => audioExt.test(file.name)).map((file) => ({ value: 'shared:' + file.name, label: `${file.name} · 共享`, kind: 'shared' })),
  ];
  const hasMp3 = Boolean(window.lamejs);
  app.innerHTML = `
    <article class="files-page convert-page">
      ${filesSubnav('convert')}
      <header class="files-head">
        <div>
          <p class="ef-eyebrow slash">Audio / Convert</p>
          <h1 class="ef-sheet-head">音频转换</h1>
          <p class="ef-empty">在浏览器里解码音频，转成 WAV 或 MP3，再保存回媒体库。原始文件不会被修改。</p>
        </div>
        <div class="files-count"><span class="ef-eyebrow">SOURCE</span><b>${pad2(sources.length)}</b></div>
      </header>

      <section class="convert-panel">
        <label class="field-line">源音频
          <select id="convert-source">
            ${sources.length ? sources.map((source) => `<option value="${esc(source.value)}">${esc(source.label)}</option>`).join('') : '<option value="">没有可转换的音频</option>'}
          </select>
        </label>
        <div class="convert-row">
          <label class="field-line">输出格式
            <select id="convert-format">
              <option value="wav">WAV / 16-bit PCM</option>
              <option value="mp3" ${hasMp3 ? '' : 'disabled'}>MP3 ${hasMp3 ? '192 kbps' : '（编码器未加载）'}</option>
            </select>
          </label>
          <label class="field-line">保存到
            <select id="convert-folder">
              <option value="">媒体库根目录</option>
              ${(data.collections || []).map((c) => `<option value="${esc(c.id)}">${esc(c.rel || c.name)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="ef-actions">
          <button class="ef-btn go" type="button" id="convert-run" ${sources.length ? '' : 'disabled'}>开始转换 <span class="sub">↻</span></button>
          <span class="ef-field" id="convert-status">等待选择</span>
        </div>
      </section>

      <section class="convert-result" id="convert-result" hidden>
        <div class="block-head"><h2>转换结果</h2><span class="ef-field" id="convert-result-meta">—</span></div>
        <div class="ef-actions">
          <a class="ef-btn go" id="convert-download" href="#" download>直接下载 ↓</a>
          <button class="ef-btn" type="button" id="convert-save">保存到媒体库</button>
        </div>
      </section>
    </article>`;

  let resultBlob = null;
  let resultName = '';
  const status = document.getElementById('convert-status');
  document.getElementById('convert-run')?.addEventListener('click', async () => {
    const value = document.getElementById('convert-source')?.value;
    const format = document.getElementById('convert-format')?.value || 'wav';
    if (!value) return;
    status.textContent = '读取音频...';
    try {
      let response;
      if (value.startsWith('lib:')) response = await fetch('/media/' + encodeURIComponent(value.slice(4)));
      else response = await fetch('/api/files/download/' + encodeURIComponent(value.slice(7)));
      if (!response.ok) throw new Error('无法读取源音频。');
      const bytes = await response.arrayBuffer();
      status.textContent = '解码中...';
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      let buffer;
      try { buffer = await ctx.decodeAudioData(bytes.slice(0)); } finally { ctx.close().catch(() => {}); }
      status.textContent = format === 'mp3' ? '编码 MP3...' : '编码 WAV...';
      await new Promise((resolve) => setTimeout(resolve, 30));
      resultBlob = format === 'mp3' ? encodeMp3(buffer) : encodeWav(buffer);
      const base = (value.startsWith('lib:') ? (sources.find((s) => s.value === value)?.label || 'audio').split(' · ')[0] : value.slice(7)).replace(/\.[^.]+$/, '');
      resultName = base + '.' + format;
      const url = URL.createObjectURL(resultBlob);
      const link = document.getElementById('convert-download');
      link.href = url;
      link.download = resultName;
      document.getElementById('convert-result').hidden = false;
      document.getElementById('convert-result-meta').textContent = `${resultName} · ${fmtBytes(resultBlob.size)}`;
      status.textContent = '转换完成';
    } catch (error) {
      status.textContent = error.message || '转换失败';
      toast(error.message || '转换失败。');
    }
  });
  document.getElementById('convert-save')?.addEventListener('click', async () => {
    if (!resultBlob || !resultName) return;
    const collection = document.getElementById('convert-folder')?.value || '';
    const form = new FormData();
    form.append('files', new File([resultBlob], resultName, { type: resultBlob.type }), resultName);
    status.textContent = '保存中...';
    try {
      const response = await fetch('/api/upload' + (collection ? '?collection=' + encodeURIComponent(collection) : ''), { method: 'POST', body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || '保存失败。');
      status.textContent = '已保存到媒体库';
      toast('已保存到媒体库。');
    } catch (error) {
      status.textContent = error.message || '保存失败';
      toast(error.message || '保存失败。');
    }
  });
}

async function renderConnectPage() {
  const [info, lib] = await Promise.all([api('/api/info'), api('/api/library')]);
  state.info = info;
  state.library = lib;
  updateFrame();
  const scan = info.scan || lib.scan || {};
  const scanning = Boolean(scan.scanning);
  const total = Number(scan.total) || 0;
  const done = Number(scan.done) || 0;
  const p = total ? done / total : 0;
  const primaryAddress = info.primaryAddress || '';
  const addresses = [...(info.addresses || [])].sort((a, b) => Number(b.address === primaryAddress) - Number(a.address === primaryAddress));
  const inApp = Boolean(window.EFMD);
  const apk = Boolean(window.EFMD || window.EFMD_NATIVE);
  const monet = nativeMonetPalette();
  const activeAccent = currentAccent();
  const secureContext = location.protocol === 'https:';
  const privateHost = /^(localhost|127\.0\.0\.1|::1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(location.hostname) || location.hostname.endsWith('.local');
  const apkUrl = '/download/EFMD-Archive.apk';

  app.innerHTML = `
    <section class="page">
      <header class="page-head">
        <div>
          <p class="ef-eyebrow slash">Connection / Status</p>
          <h1>连接</h1>
        </div>
        <p class="ef-field">服务 ${esc(info.version || '—')} │ 媒体库 ${esc(info.library || '—')}</p>
      </header>
      ${secureContext
        ? `<p class="ef-notice" data-flag="安全">HTTPS 已加密传输。浏览器会校验证书；如果证书过期、域名不匹配或自签名，安卓客户端会显示证书警告。</p>`
        : `<p class="ef-notice" data-flag="安全">当前是 HTTP 明文连接${privateHost ? '（内网）' : ''}。通过内网穿透或公网访问时，登录、上传和媒体内容可能被监听或篡改；建议使用 HTTPS 域名。</p>`}
      <div class="connect-grid">
        <div>
          <section class="panel">
            <h2>当前地址</h2>
            <div class="server-address">
              <code id="origin-text">${esc(location.origin)}</code>
              <button class="ef-btn small" type="button" id="copy-origin">复制</button>
            </div>
            <ul class="kv-list" style="margin-top:0.9rem">
              <li><span>局域网地址</span><b>${addresses.length ? addresses.map((a) => `${a.address === primaryAddress ? '<span class="ef-state is-alert" style="vertical-align:0">推荐</span> ' : ''}${a.address}:${info.port}`).join('<br />') : '未检测到内网地址'}</b></li>
              <li><span>自动发现</span><b>UDP ${info.discoveryPort} │ EFMD_DISCOVER_V1</b></li>
              <li><span>媒体库目录</span><b>${esc(info.libraryPath || info.library || '—')}</b></li>
              <li><span>文件统计</span><b>${count(info.counts?.collections)} 个文件夹 │ ${count(info.counts?.images)} 张图像 │ ${count(info.counts?.tracks)} 首音乐</b></li>
              <li><span>上次扫描</span><b>${fmtDateTime(info.scannedAt)}</b></li>
            </ul>
            <div class="scan-progress">
              ${scanning
                ? `<p class="ef-eyebrow slash">Scanning / 正在扫描</p>
                   <div class="ef-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(p * 100)}" style="--p:${p}"><span class="ef-eyebrow" data-scan-label>正在读取文件 ${done} / ${total}</span><span class="ef-field">${pad2(Math.round(p * 100))}%</span><i></i></div>`
                : '<p class="ef-field">扫描已完成。新放入的文件可以在下次扫描时读取。</p>'}
            </div>
            <p class="ef-actions"><button class="ef-btn go" type="button" id="connect-rescan">重新扫描媒体库</button></p>
          </section>

          <section class="panel appearance-panel">
            <h2>外观 / 配色</h2>
            <p class="ef-empty" style="margin-top:0">${apk ? 'APK 内可以读取系统莫奈色（Android 12+ Material You）；设备不支持时使用下面的默认或个人配色。' : '网页端使用个人配色；莫奈取色只在 APK 内可用。'}</p>
            <div class="accent-current"><span class="ef-eyebrow">CURRENT</span><i id="accent-chip" style="background:${activeAccent}"></i><code id="accent-value">${activeAccent.toUpperCase()}</code></div>
            <div class="accent-swatches" role="group" aria-label="预设配色">
              ${ACCENTS.map((accent) => `<button class="accent-swatch ${accent.color.toLowerCase() === activeAccent ? 'active' : ''}" type="button" data-accent-color="${accent.color}" title="${accent.name}"><i style="background:${accent.color}"></i><span>${accent.name}</span></button>`).join('')}
            </div>
            <div class="accent-custom">
              <label>自定义颜色 <input type="color" id="accent-custom" value="${activeAccent}" /></label>
              <button class="ef-btn small" type="button" id="accent-reset">恢复默认</button>
            </div>
            <div class="monet-box ${apk && monet ? 'supported' : ''}">
              <div>
                <b>莫奈取色 ${apk ? '' : '<span class="ef-field">APK 专属</span>'}</b>
                <p>${!apk ? '当前是网页端，使用预设或自定义颜色。' : monet ? `设备支持，系统主色 ${monet.accent.toUpperCase()}。` : '设备不支持 Android 12+ 动态取色，已使用默认/个人配色。'}</p>
              </div>
              <button class="ef-btn ${apk && monet ? 'go' : ''}" type="button" id="monet-apply" ${apk && monet ? '' : 'disabled'}>${apk ? (monet ? '跟随系统' : '不支持') : '仅 APK'}</button>
            </div>
          </section>

          <section class="panel">
            <h2>手机与安卓客户端</h2>
            <p class="ef-empty" style="margin-top:0">同一 Wi-Fi 下，安卓客户端会向局域网广播发现请求；服务器应答后，客户端自动打开当前地址，不需要记住 IP。</p>
            <div class="apk-box">
              <h3>EFMD Archive for Android</h3>
              ${inApp
                ? '<p style="margin-bottom:0">当前已经在安卓客户端中运行。需要切换到另一台服务器时，直接重新搜索。</p>'
                : '<p>安装后打开即自动搜索。也可以手动输入上面的局域网地址。APK 只加载你指定的本地服务。</p>'}
              <p class="ef-actions">
                ${inApp ? '<button class="ef-btn go" type="button" id="discover-again">重新搜索服务器</button>' : `<a class="ef-btn go" href="${apkUrl}" download>下载 APK</a>`}
              </p>
            </div>
          </section>
        </div>
        <div>
          <section class="panel">
            <h2>发现协议</h2>
            <p class="ef-empty" style="margin-top:0">客户端向 UDP 端口 ${info.discoveryPort} 广播一句纯文本；服务端从同一端口回复一段 JSON，里面带有实际 HTTP 端口。</p>
            <pre style="margin:0.8rem 0 0;padding:0.75rem;border:1px solid var(--ef-rule);background:var(--ef-paper);overflow:auto;font:0.72rem/1.7 var(--ef-font-mono)">→ EFMD_DISCOVER_V1
← {"service":"efmd","port":${info.port},"addresses":[...]}</pre>
            <p class="ef-field" style="margin-top:0.7rem">服务器 IP 改变后，重启服务即可；客户端每次打开都会重新询问。</p>
          </section>
          <section class="panel">
            <h2>访问说明</h2>
            <ul class="kv-list">
              <li><span>网页</span><b>直接打开当前地址</b></li>
              <li><span>安卓</span><b>自动发现或手动输入地址</b></li>
              <li><span>账号</span><b>无，仅限同一内网</b></li>
              <li><span>传输</span><b>${secureContext ? 'HTTPS' : 'HTTP 明文'}</b></li>
              <li><span>上传</span><b>自动分流：图片/音频进库，其他进共享</b></li>
            </ul>
            <p class="ef-field" style="margin-top:0.8rem">这是内网服务，不要将端口映射到公网。</p>
          </section>
          <section class="panel">
            <h2>账号与权限</h2>
            ${state.auth?.enabled
              ? (state.auth.authenticated
                ? `<ul class="kv-list"><li><span>用户</span><b>${esc(state.auth.user?.username || '—')}</b></li><li><span>角色</span><b>${esc(roleLabel(state.auth.user?.role))}</b></li><li><span>写权限</span><b>${state.auth.user?.role === 'viewer' ? '只读' : '允许'}</b></li></ul><p class="ef-actions"><button class="ef-btn" type="button" id="logout-button">退出登录</button></p>`
                : '<p class="ef-empty">尚未登录。</p>')
              : `<p class="ef-empty" style="margin-top:0">登录未启用。公网或内网穿透前，请先在服务器本机打开 <code>${esc(state.auth?.adminUrl || 'http://127.0.0.1:8788')}</code> 创建管理员并启用登录。</p>`}
          </section>
          ${inApp ? `<section class="panel"><h2>客户端</h2><ul class="kv-list"><li><span>版本</span><b>${esc(window.EFMD.version || '—')}</b></li><li><span>当前服务器</span><b>${esc(location.host)}</b></li></ul><p class="ef-actions"><button class="ef-btn" type="button" id="discover-again-2">切换服务器</button></p></section>` : ''}
        </div>
      </div>
    </section>`;

  setTitle('连接');
  document.getElementById('copy-origin')?.addEventListener('click', async () => {
    const text = location.origin;
    try {
      await navigator.clipboard.writeText(text);
      toast('地址已复制。');
    } catch {
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('origin-text'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      toast('已选中地址，长按复制。');
    }
  });
  const refreshAccentUi = (hex, isMonet = false) => {
    document.getElementById('accent-chip').style.background = hex;
    document.getElementById('accent-value').textContent = hex.toUpperCase();
    document.querySelectorAll('[data-accent-color]').forEach((button) => {
      button.classList.toggle('active', button.dataset.accentColor.toLowerCase() === hex);
      button.setAttribute('aria-pressed', button.dataset.accentColor.toLowerCase() === hex ? 'true' : 'false');
    });
    const custom = document.getElementById('accent-custom');
    if (custom) custom.value = hex;
    const box = document.querySelector('.monet-box');
    if (box) box.classList.toggle('supported', isMonet);
  };
  document.querySelectorAll('[data-accent-color]').forEach((button) => {
    button.addEventListener('click', () => {
      const color = button.dataset.accentColor;
      applyAccent(color, { persist: true, monet: false });
      refreshAccentUi(color, false);
      toast('配色已应用。');
    });
  });
  document.getElementById('accent-custom')?.addEventListener('input', (event) => {
    const color = normalizeHex(event.target.value);
    if (!color) return;
    applyAccent(color, { persist: true, monet: false });
    refreshAccentUi(color, false);
  });
  document.getElementById('accent-reset')?.addEventListener('click', () => {
    applyAccent(DEFAULT_ACCENT, { persist: true, monet: false });
    refreshAccentUi(DEFAULT_ACCENT, false);
    toast('已恢复默认琥珀色。');
  });
  document.getElementById('monet-apply')?.addEventListener('click', () => {
    const palette = nativeMonetPalette();
    if (!palette) { toast('这台设备不支持系统莫奈取色。'); return; }
    applyAccent(palette.accent, { persist: true, monet: true });
    refreshAccentUi(palette.accent, true);
    toast('已跟随系统莫奈取色。');
  });
  document.getElementById('connect-rescan')?.addEventListener('click', rescanLibrary);
  const discover = () => (window.EFMD?.showDiscovery ? window.EFMD.showDiscovery() : toast('在安卓客户端内可以重新搜索服务器。'));
  document.getElementById('discover-again')?.addEventListener('click', discover);
  document.getElementById('discover-again-2')?.addEventListener('click', discover);
  document.getElementById('logout-button')?.addEventListener('click', logout);
  if (scanning) scheduleScanPoll();
}

/* ------------------------------------------------------------------ *
 * Player
 * ------------------------------------------------------------------ */

function playQueue(tracks, index, collection) {
  if (!tracks.length) return;
  state.playing.queue = tracks;
  state.playing.collectionId = collection.id;
  state.playing.collectionName = collection.name;
  state.playing.index = Math.max(0, Math.min(tracks.length - 1, index));
  loadTrack(state.playing.index, true);
}

function loadTrack(index, autoplay = false) {
  const item = state.playing.queue[index];
  if (!item) return;
  state.playing.index = index;
  state.playing.item = item;
  state.playing.lyricIndex = -1;
  state.playing.lyrics = [];
  state.playing.lrcFound = false;
  audio.src = `/media/${encodeURIComponent(item.id)}`;
  audio.load();
  updatePlayer();
  updateNowPlaying();
  loadLyrics(item);
  setMediaSession(item);
  if (autoplay) {
    audio.play().catch(() => {
      toast('浏览器阻止了自动播放，点一下播放键。');
    });
  }
  syncPlayerToRows();
}

function updatePlayer() {
  const p = state.playing;
  if (!p.item) {
    playerEl.hidden = true;
    document.body.classList.remove('player-on');
    return;
  }
  playerEl.hidden = false;
  document.body.classList.add('player-on');
  const art = p.item.art || (p.item.hasArt ? `/api/art/${encodeURIComponent(p.item.id)}` : '');
  const artImg = document.getElementById('player-art');
  const artBtn = document.getElementById('player-art-btn');
  artBtn.classList.toggle('no-art', !art);
  if (art) {
    artImg.src = art;
    artImg.hidden = false;
  } else {
    artImg.removeAttribute('src');
    artImg.hidden = true;
  }
  document.getElementById('player-title').textContent = p.item.name;
  document.getElementById('player-artist').textContent = p.item.artist || '未标注作者';
  const quality = p.item.ext ? p.item.ext.replace('.', '').toUpperCase() : 'LOCAL';
  document.getElementById('p-quality').textContent = quality;
  document.getElementById('p-dur').textContent = fmtDuration(p.item.duration);
  document.getElementById('p-play').setAttribute('aria-label', audio.paused ? '播放' : '暂停');
  playerEl.classList.toggle('is-playing', !audio.paused);
  updateSeek(0);
}

function updateSeek(fraction) {
  const seek = document.getElementById('p-seek');
  if (!seek) return;
  const pct = Math.max(0, Math.min(100, fraction * 100));
  if (!state.playing.seeking) seek.value = String(Math.round(pct * 10));
  seek.style.setProperty('--pct', `${pct}%`);
}

function syncPlayerToRows() {
  const p = state.playing;
  document.querySelectorAll('[data-track-id]').forEach((row) => {
    const on = p.item && row.dataset.trackId === p.item.id;
    row.setAttribute('aria-current', String(Boolean(on)));
    row.dataset.playing = String(Boolean(on && !audio.paused));
    if (on) {
      const nameEl = row.querySelector('.track-name');
      if (nameEl && !row.querySelector('.eq')) {
        const badge = document.createElement('span');
        badge.className = 'eq';
        badge.setAttribute('aria-hidden', 'true');
        badge.innerHTML = '<i></i><i></i><i></i>';
        nameEl.appendChild(badge);
      }
    }
  });
}

function togglePlay() {
  if (!state.playing.item) return;
  if (audio.paused) audio.play().catch(() => toast('无法播放这首音乐。'));
  else audio.pause();
}

function nextTrack(delta) {
  const p = state.playing;
  if (!p.queue.length) return;
  const next = (p.index + delta + p.queue.length) % p.queue.length;
  loadTrack(next, true);
}

function stopPlayer() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  state.playing.queue = [];
  state.playing.item = null;
  state.playing.index = -1;
  state.playing.collectionId = null;
  playerEl.hidden = true;
  document.body.classList.remove('player-on');
  nowEl.open && nowEl.close();
  syncPlayerToRows();
}

function updateNowPlaying() {
  const p = state.playing;
  if (!p.item) return;
  const art = p.item.art || (p.item.hasArt ? `/api/art/${encodeURIComponent(p.item.id)}` : '');
  const artEl = document.getElementById('np-art');
  const cover = artEl.closest('.np-cover');
  cover.classList.toggle('no-art', !art);
  if (art) {
    artEl.src = art;
    artEl.hidden = false;
  } else {
    artEl.removeAttribute('src');
    artEl.hidden = true;
  }
  document.getElementById('np-folder').textContent = p.collectionName || '—';
  document.getElementById('np-index').textContent = `TRACK ${pad2(p.index + 1)} / ${pad2(p.queue.length)}`;
  document.getElementById('np-title').textContent = p.item.name;
  const npDownload = document.getElementById('np-download');
  if (npDownload) {
    npDownload.href = `/api/download/${encodeURIComponent(p.item.id)}`;
    npDownload.setAttribute('download', p.item.fileName || p.item.name);
  }
  document.getElementById('np-artist').textContent = p.item.artist || '未标注作者';
  document.getElementById('np-album').textContent = p.item.album || '未标注专辑';
  document.getElementById('np-year').textContent = p.item.year || '年份未知';
  document.getElementById('np-duration').textContent = fmtDuration(p.item.duration);
}

function loadLyrics(item) {
  const token = ++state.playing.lyricToken;
  const box = document.getElementById('np-lyrics');
  const stateEl = document.getElementById('np-lyrics-state');
  if (stateEl) stateEl.textContent = '读取中';
  if (box) box.innerHTML = '<p class="ef-empty">正在读取同名歌词文件。</p>';
  api(`/api/lyrics/${encodeURIComponent(item.id)}`)
    .then((data) => {
      if (token !== state.playing.lyricToken) return;
      if (!data.found || !String(data.raw || '').trim()) {
        state.playing.lyrics = [];
        state.playing.lrcFound = false;
        renderLyricsMissing(item);
        return;
      }
      const parsed = parseLrc(data.raw);
      state.playing.lyrics = parsed.lines;
      state.playing.lrcFound = parsed.lines.length > 0;
      if (stateEl) stateEl.textContent = `${parsed.lines.length} 行`;
      renderLyrics(parsed);
    })
    .catch(() => {
      if (token !== state.playing.lyricToken) return;
      state.playing.lyrics = [];
      renderLyricsMissing(item);
    });
}

function renderLyricsMissing(item) {
  const box = document.getElementById('np-lyrics');
  const stateEl = document.getElementById('np-lyrics-state');
  if (!box) return;
  if (stateEl) stateEl.textContent = '未找到';
  const base = item.fileName ? item.fileName.replace(/\.[^.]+$/, '') : item.name;
  box.innerHTML = `
    <div class="lyrics-missing">
      <p class="ef-eyebrow" style="margin:0 0 0.4rem">No lyric file</p>
      <p>这首歌旁边没有找到同名歌词。把 <code>${esc(base)}.lrc</code> 放在音乐文件同一目录，下一次打开就会读取。</p>
    </div>`;
}

function renderLyrics(parsed) {
  const box = document.getElementById('np-lyrics');
  if (!box) return;
  state.playing.lyricIndex = -1;
  if (!parsed.lines.length) {
    renderLyricsMissing(state.playing.item);
    return;
  }
  box.innerHTML = parsed.lines
    .map((line, i) => `<button class="lyric-line" type="button" data-line="${i}" data-time="${line.time}">${esc(line.text)}</button>`)
    .join('');
  box.scrollTop = 0;
  syncLyrics(audio.currentTime || 0, true);
}

function parseLrc(raw) {
  const lines = [];
  let offset = 0;
  const meta = {};
  String(raw)
    .split(/\r?\n/)
    .forEach((original) => {
      const line = original.trim();
      if (!line) return;
      const metaMatch = line.match(/^\[(ti|ar|al|by|offset):(.*?)\]$/i);
      if (metaMatch) {
        const key = metaMatch[1].toLowerCase();
        const value = metaMatch[2].trim();
        meta[key] = value;
        if (key === 'offset') {
          const n = Number(value);
          if (Number.isFinite(n)) offset = n / 1000;
        }
        return;
      }
      const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      if (!stamps.length) return;
      const text = line.replace(/\[[^\]]*\]/g, '').trim();
      if (!text) return;
      for (const stamp of stamps) {
        const min = Number(stamp[1]);
        const sec = Number(stamp[2]);
        let frac = 0;
        if (stamp[3]) frac = Number(`0.${stamp[3].padEnd(3, '0').slice(0, 3)}`);
        lines.push({ time: min * 60 + sec + frac + offset, text });
      }
    });
  lines.sort((a, b) => a.time - b.time);
  return { lines, meta, offset };
}

function syncLyrics(time, force = false) {
  const p = state.playing;
  if (!p.lyrics.length) return;
  let idx = -1;
  for (let i = 0; i < p.lyrics.length; i++) {
    if (p.lyrics[i].time <= time + 0.12) idx = i;
    else break;
  }
  if (idx === p.lyricIndex && !force) return;
  p.lyricIndex = idx;
  const box = document.getElementById('np-lyrics');
  if (!box) return;
  const lines = box.querySelectorAll('.lyric-line');
  lines.forEach((line, i) => {
    if (i === idx) line.setAttribute('aria-current', 'true');
    else line.removeAttribute('aria-current');
  });
  if (idx >= 0 && lines[idx]) {
    const line = lines[idx];
    const top = line.offsetTop - box.clientHeight * 0.34;
    box.scrollTo({ top: Math.max(0, top), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

function setMediaSession(item) {
  if (!('mediaSession' in navigator)) return;
  const art = item.art || (item.hasArt ? `/api/art/${encodeURIComponent(item.id)}` : '');
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: item.name || '未知曲目',
      artist: item.artist || '未标注作者',
      album: item.album || '',
      artwork: art ? [{ src: new URL(art, location.origin).href, sizes: '512x512', type: 'image/jpeg' }] : [],
    });
    navigator.mediaSession.setActionHandler('play', () => audio.play().catch(() => {}));
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => nextTrack(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack(1));
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (Number.isFinite(details.seekTime)) audio.currentTime = details.seekTime;
    });
  } catch {}
}

function wirePlayer() {
  audio.addEventListener('play', () => {
    playerEl.classList.add('is-playing');
    document.getElementById('p-play').setAttribute('aria-label', '暂停');
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    syncPlayerToRows();
  });
  audio.addEventListener('pause', () => {
    playerEl.classList.remove('is-playing');
    document.getElementById('p-play').setAttribute('aria-label', '播放');
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    syncPlayerToRows();
  });
  audio.addEventListener('loadedmetadata', () => {
    document.getElementById('p-dur').textContent = fmtDuration(audio.duration);
  });
  audio.addEventListener('timeupdate', () => {
    const d = audio.duration;
    if (Number.isFinite(d) && d > 0) {
      document.getElementById('p-cur').textContent = fmtDuration(audio.currentTime);
      updateSeek(audio.currentTime / d);
      syncLyrics(audio.currentTime);
    }
  });
  audio.addEventListener('ended', () => nextTrack(1));
  audio.addEventListener('error', () => {
    if (!state.playing.item) return;
    toast('这首音乐无法播放。检查文件格式或服务连接。');
  });

  document.getElementById('p-play').addEventListener('click', togglePlay);
  document.getElementById('p-prev').addEventListener('click', () => nextTrack(-1));
  document.getElementById('p-next').addEventListener('click', () => nextTrack(1));
  document.getElementById('p-close').addEventListener('click', stopPlayer);
  let playerSwipeY = null;
  playerEl.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1 || event.target.closest('input')) return;
    playerSwipeY = event.touches[0].clientY;
  }, { passive: true });
  playerEl.addEventListener('touchend', (event) => {
    if (playerSwipeY !== null && event.changedTouches[0].clientY - playerSwipeY > 42) stopPlayer();
    playerSwipeY = null;
  }, { passive: true });
  document.getElementById('player-title').addEventListener('click', openNowPlaying);
  document.getElementById('player-art-btn').addEventListener('click', openNowPlaying);
  document.getElementById('p-lyrics').addEventListener('click', openNowPlaying);
  document.getElementById('p-mute').addEventListener('click', () => {
    audio.muted = !audio.muted;
    document.getElementById('p-mute').setAttribute('aria-label', audio.muted ? '取消静音' : '静音');
    document.getElementById('p-mute').style.opacity = audio.muted ? '0.45' : '1';
  });
  const vol = document.getElementById('p-vol');
  const storedVolume = localStorage.getItem('volume');
  const savedVol = storedVolume === null ? NaN : Number(storedVolume);
  const initialVol = Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1 ? savedVol : 0.8;
  audio.volume = initialVol;
  vol.value = String(Math.round(initialVol * 100));
  vol.style.setProperty('--pct', `${initialVol * 100}%`);
  vol.addEventListener('input', () => {
    const v = Number(vol.value) / 100;
    audio.volume = v;
    audio.muted = false;
    vol.style.setProperty('--pct', `${v * 100}%`);
    localStorage.setItem('volume', String(v));
    document.getElementById('p-mute').style.opacity = '1';
  });

  const seek = document.getElementById('p-seek');
  seek.addEventListener('pointerdown', () => {
    state.playing.seeking = true;
  });
  seek.addEventListener('input', () => {
    const d = audio.duration;
    if (Number.isFinite(d) && d > 0) {
      const t = (Number(seek.value) / 1000) * d;
      document.getElementById('p-cur').textContent = fmtDuration(t);
      seek.style.setProperty('--pct', `${(Number(seek.value) / 10).toFixed(1)}%`);
      audio.currentTime = t;
    }
  });
  seek.addEventListener('change', () => {
    state.playing.seeking = false;
  });
  seek.addEventListener('pointerup', () => {
    state.playing.seeking = false;
  });

  document.getElementById('np-close').addEventListener('click', () => nowEl.close());
  nowEl.addEventListener('click', (event) => {
    if (event.target === nowEl) nowEl.close();
  });
  document.getElementById('np-lyrics').addEventListener('click', (event) => {
    const line = event.target.closest('[data-time]');
    if (!line) return;
    const t = Number(line.dataset.time);
    if (Number.isFinite(t)) {
      audio.currentTime = t;
      if (audio.paused) audio.play().catch(() => {});
    }
  });
  nowEl.addEventListener('close', () => {
    // return focus to the dock without stealing it from a new dialog
    if (!viewerEl.open) document.getElementById('player-title')?.focus({ preventScroll: true });
  });
}

function openNowPlaying() {
  if (!state.playing.item) return;
  updateNowPlaying();
  if (!nowEl.open) nowEl.showModal();
  requestAnimationFrame(() => syncLyrics(audio.currentTime || 0, true));
}

/* ------------------------------------------------------------------ *
 * Boot
 * ------------------------------------------------------------------ */

function canWriteNow() {
  if (!state.auth?.enabled) return true;
  return state.auth.user?.role === 'admin' || state.auth.user?.role === 'editor';
}

function roleLabel(role) {
  return role === 'admin' ? '管理员' : role === 'editor' ? '编辑' : role === 'viewer' ? '只读' : '—';
}

function renderLogin(message = '') {
  setNet('offline', '未登录');
  app.innerHTML = `
    <section class="login-page">
      <p class="ef-eyebrow slash">Access Control / 登录</p>
      <h1 class="ef-sheet-head">需要登录</h1>
      <p class="ef-empty">这个 EFMD 服务已启用访问控制。登录后才能浏览媒体库、上传或下载文件。</p>
      <form id="login-form" class="login-form">
        <label>用户名<input id="login-user" name="username" autocomplete="username" required /></label>
        <label>密码<input id="login-password" name="password" type="password" autocomplete="current-password" required /></label>
        <button class="ef-btn go" type="submit" id="login-submit">登录 <span class="sub">→</span></button>
      </form>
      <p class="ef-notice" data-flag="安全" id="login-error" ${message ? '' : 'hidden'}>${esc(message || '')}</p>
      <p class="ef-field">连续登录失败会被限速。管理员可以在服务器本机打开 <code>http://127.0.0.1:8788</code> 管理账号。</p>
    </section>`;
  setTitle('登录');
  const form = document.getElementById('login-form');
  const error = document.getElementById('login-error');
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const username = document.getElementById('login-user').value.trim();
    const password = document.getElementById('login-password').value;
    const button = document.getElementById('login-submit');
    button.disabled = true;
    button.textContent = '登录中...';
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || '登录失败。');
      state.auth = { enabled: true, authenticated: true, user: data.user, canWrite: data.user.role !== 'viewer' };
      await boot();
    } catch (err) {
      error.hidden = false;
      error.textContent = err.message || '登录失败。';
      button.disabled = false;
      button.textContent = '登录 →';
    }
  });
  document.getElementById('login-user')?.focus();
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  state.auth = { enabled: true, authenticated: false, user: null, canWrite: false };
  renderLogin('已退出登录。');
}


async function boot() {
  updateThemeLabels();
  try {
    setNet('scanning', '读取中');
    const auth = await api('/api/auth/status');
    state.auth = auth;
    if (auth.enabled && !auth.authenticated) { renderLogin(); return; }
    await ensureLibrary(true);
    await route();
  } catch (err) {
    renderError(err);
  }
}

wireTheme(document);
wireViewer();
wirePlayer();
initRouting();
document.querySelectorAll('[data-theme-toggle]').forEach((btn) => btn.addEventListener('click', () => setTimeout(updateThemeLabels, 0)));
function syncNativeBars() {
  const dark = document.documentElement.dataset.theme === 'dark';
  try { window.EFMD?.setDarkMode?.(dark); } catch {}
  try { window.EFMD_NATIVE?.setDarkMode?.(dark); } catch {}
}
new MutationObserver(syncNativeBars).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
syncNativeBars();
updateThemeLabels();
initAccent();
boot();

// expose a tiny diagnostic surface without leaking internals
window.EFMD_back = () => {
  if (nowEl.open) {
    nowEl.close();
    return true;
  }
  if (viewerEl.open) {
    viewerEl.close();
    return true;
  }
  if (playerEl && !playerEl.hidden) {
    stopPlayer();
    return true;
  }
  return false;
};

window.EFMD_WEB = {
  get playing() {
    return state.playing.item ? { ...state.playing.item } : null;
  },
  get library() {
    return state.library ? state.library.counts : null;
  },
  refresh: () => route(),
};
window.addEventListener('efmd:language', () => {
  if (state.auth?.enabled && !state.auth.authenticated) { renderLogin(); return; }
  route({ keepScroll: true });
});
