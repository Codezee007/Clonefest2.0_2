/* BugIntel dashboard — vanilla JS SPA, no build step. */

const API = localStorage.getItem('bugintel_api') || 'http://localhost:8000';

const ICONS = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  issues: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 8v5l3 2"/></svg>',
  errors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  analytics: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10M12 20V4M20 20v-7"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.8 5.6L19 9.5l-5.2 1.9L12 17l-1.8-5.6L5 9.5l5.2-1.9z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l9 5-9 5-9-5z"/><path d="M3 12l9 5 9-5M3 17l9 5 9-5"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>',
};

const state = {
  theme: localStorage.getItem('bugintel_theme') || 'dark',
  projects: [],
  currentProjectId: localStorage.getItem('bugintel_project') || null,
  issues: [],
  errorGroups: [],
  analytics: null,
  route: parseHash(),
  filters: { status: 'all', severity: 'all', q: '' },
  paletteOpen: false,
};

function parseHash() {
  const h = location.hash.replace('#/', '') || 'dashboard';
  const [name, id] = h.split('/');
  return { name: name || 'dashboard', id };
}
window.addEventListener('hashchange', () => { state.route = parseHash(); render(); });

document.documentElement.setAttribute('data-theme', state.theme);

// ---------- API helpers ----------

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { const j = await res.json(); msg = j.detail || msg; } catch (_) {}
    throw new Error(msg);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function loadProjects() {
  try {
    state.projects = await api('/projects');
  } catch (e) {
    state.projects = [];
    toast(`Can't reach the API at ${API}. Is the backend running?`, 'error');
    return;
  }
  if (!state.currentProjectId || !state.projects.find(p => p.id === state.currentProjectId)) {
    state.currentProjectId = state.projects[0]?.id || null;
  }
  if (state.currentProjectId) localStorage.setItem('bugintel_project', state.currentProjectId);
}

async function loadProjectData() {
  if (!state.currentProjectId) { state.issues = []; state.errorGroups = []; state.analytics = null; return; }
  try {
    const [issues, groups, analytics] = await Promise.all([
      api(`/issues?project_id=${state.currentProjectId}`),
      api(`/projects/${state.currentProjectId}/error-groups`),
      api(`/projects/${state.currentProjectId}/analytics`),
    ]);
    state.issues = issues;
    state.errorGroups = groups;
    state.analytics = analytics;
  } catch (e) {
    toast(e.message, 'error');
  }
}

// ---------- Toasts ----------

function toast(msg, kind = 'ok') {
  const stack = document.getElementById('toastStack');
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="toast-dot" style="background:${kind === 'error' ? 'var(--sev-critical)' : 'var(--signal)'}"></span><span>${escapeHtml(msg)}</span>`;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function timeAgo(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso + (iso.endsWith('Z') ? '' : 'Z'))) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff/60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff/3600)}h ago`;
  return `${Math.floor(diff/86400)}d ago`;
}

function initials(s) {
  return (s || '?').trim().split(/\s+/).map(w => w[0]).slice(0,2).join('').toUpperCase();
}

// ---------- Shell ----------

function renderShell() {
  document.getElementById('app').innerHTML = `
    <div class="shell">
      <aside class="sidebar" id="sidebar">
        <div class="brand">
          <div class="brand-mark">${ICONS.bolt}</div>
          <div>
            <div class="brand-name">BugIntel</div>
            <div class="brand-sub">Signal engine</div>
          </div>
        </div>

        <div class="project-switch">
          ${ICONS.layers}
          <select id="projectSelect"></select>
        </div>

        <nav class="nav-group">
          <div class="nav-label">Workspace</div>
          ${navItem('dashboard', 'Dashboard', ICONS.dashboard, 'G D')}
          ${navItem('issues', 'Issues', ICONS.issues, 'G I')}
          ${navItem('errors', 'Error Explorer', ICONS.errors, 'G E')}
          ${navItem('analytics', 'Analytics', ICONS.analytics, 'G A')}
        </nav>

        <div class="sidebar-foot">
          <button class="btn btn-ghost btn-sm" id="newProjectBtn" style="justify-content:flex-start;width:100%">${ICONS.plus} New project</button>
        </div>
      </aside>

      <div class="main">
        <div class="topbar">
          <button class="menu-toggle icon-btn" id="menuToggle">${ICONS.menu}</button>
          <div class="search-trigger" id="paletteTrigger">
            ${ICONS.search}
            <span>Search issues, jump to a page…</span>
            <span class="kbd-row"><span class="kbd">⌘</span><span class="kbd">K</span></span>
          </div>
          <div class="topbar-spacer"></div>
          <button class="btn btn-primary btn-sm" id="newIssueBtn">${ICONS.plus} Report bug</button>
          <button class="icon-btn" id="themeToggle" title="Toggle theme"></button>
        </div>
        <div id="viewRoot"></div>
      </div>
    </div>
    <div class="toast-stack" id="toastStack"></div>
    <div id="overlayRoot"></div>
  `;

  document.getElementById('themeToggle').innerHTML = state.theme === 'dark' ? ICONS.sun : ICONS.moon;
  document.getElementById('themeToggle').onclick = toggleTheme;
  document.getElementById('paletteTrigger').onclick = openPalette;
  document.getElementById('newIssueBtn').onclick = openNewIssueModal;
  document.getElementById('newProjectBtn').onclick = openNewProjectModal;
  document.getElementById('menuToggle').onclick = () => document.getElementById('sidebar').classList.toggle('open');

  const sel = document.getElementById('projectSelect');
  sel.innerHTML = state.projects.length
    ? state.projects.map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${p.key})</option>`).join('')
    : `<option>No projects yet</option>`;
  sel.value = state.currentProjectId || '';
  sel.onchange = async () => {
    state.currentProjectId = sel.value;
    localStorage.setItem('bugintel_project', sel.value);
    await loadProjectData();
    renderView();
  };
}

function navItem(name, label, icon, kbd) {
  const active = state.route.name === name ? 'active' : '';
  return `<a class="nav-item ${active}" href="#/${name}">${icon}<span>${label}</span><span class="kbd nav-kbd">${kbd}</span></a>`;
}

function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('bugintel_theme', state.theme);
  document.getElementById('themeToggle').innerHTML = state.theme === 'dark' ? ICONS.sun : ICONS.moon;
}

// ---------- Views ----------

function renderView() {
  // refresh nav active state without full shell rebuild
  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const active = document.querySelector(`.nav-item[href="#/${state.route.name}"]`);
  if (active) active.classList.add('active');

  const root = document.getElementById('viewRoot');
  if (!state.currentProjectId) {
    root.innerHTML = emptyProjectState();
    return;
  }
  if (state.route.name === 'issues') return renderIssuesView(root);
  if (state.route.name === 'errors') return renderErrorsView(root);
  if (state.route.name === 'analytics') return renderAnalyticsView(root);
  if (state.route.name === 'issue-detail') return renderIssueDetail(state.route.id);
  return renderDashboardView(root);
}

function emptyProjectState() {
  return `<div class="view">
    <div class="empty-state" style="margin-top:80px">
      ${ICONS.layers}
      <div class="title">Start with a project</div>
      <div class="sub">Projects group issues, error events, and API keys. Create one to get going.</div>
      <button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="openNewProjectModal()">${ICONS.plus} New project</button>
    </div>
  </div>`;
}

function convergenceSVG(width = 420, height = 120) {
  const startX = 10, midX = width * 0.42, endX = width - 10;
  const ys = [18, 38, 58, 78, 98];
  let lines = '';
  ys.forEach((y, i) => {
    lines += `<path class="converge-line" d="M${startX} ${y} C ${midX-40} ${y}, ${midX-20} ${height/2}, ${midX} ${height/2}" fill="none" stroke-width="1.4"/>`;
    lines += `<circle class="converge-dot anim-dot" r="2.6" opacity="0.9">
      <animateMotion dur="${2.4 + i*0.3}s" repeatCount="indefinite" path="M${startX} ${y} C ${midX-40} ${y}, ${midX-20} ${height/2}, ${midX} ${height/2}"/>
    </circle>`;
  });
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" preserveAspectRatio="none">
    ${lines}
    <path class="converge-main" d="M${midX} ${height/2} L ${endX} ${height/2}" fill="none" stroke-width="2.5" stroke-linecap="round"/>
    <circle class="converge-dot" cx="${endX}" cy="${height/2}" r="4"/>
  </svg>`;
}

function renderDashboardView(root) {
  const a = state.analytics || { total_issues: 0, open: 0, resolved: 0, by_severity: {}, by_component: {} };
  const recentIssues = state.issues.slice(0, 6);
  const topGroups = [...state.errorGroups].sort((x,y) => y.occurrences - x.occurrences).slice(0, 5);
  const totalEvents = state.errorGroups.reduce((s,g) => s + g.occurrences, 0);

  root.innerHTML = `
    <div class="view">
      <div class="hero">
        <div class="hero-grid">
          <div>
            <span class="eyebrow">Live signal</span>
            <h1 class="hero-title">${totalEvents.toLocaleString()} raw events, ${state.errorGroups.length} understood signals.</h1>
            <p class="hero-sub">Every crash gets fingerprinted and grouped before it becomes an issue — nobody triages the same bug twice.</p>
          </div>
          <div>${convergenceSVG()}</div>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:18px">
        ${statCard(a.total_issues, 'Total issues')}
        ${statCard(a.open, 'Open')}
        ${statCard(a.resolved, 'Resolved')}
        ${statCard(state.errorGroups.length, 'Error groups')}
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="section-head">
            <span class="section-title">Recent issues</span>
            <a href="#/issues" class="btn btn-ghost btn-sm">View all ${ICONS.arrow}</a>
          </div>
          <div class="section-body">
            ${recentIssues.length ? recentIssues.map(issueRow).join('') : emptyInline('No issues yet', 'File the first one, or wait for the SDK to catch something.')}
          </div>
        </div>

        <div class="card">
          <div class="section-head">
            <span class="section-title">Top error groups</span>
            <a href="#/errors" class="btn btn-ghost btn-sm">View all ${ICONS.arrow}</a>
          </div>
          <div class="section-body">
            ${topGroups.length ? topGroups.map(errorGroupRow).join('') : emptyInline('No errors ingested', 'Run sdk/demo_app.py to simulate production traffic.')}
          </div>
        </div>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-issue]').forEach(el => el.onclick = () => navigateToIssue(el.dataset.issue));
  root.querySelectorAll('[data-group-issue]').forEach(el => el.onclick = () => navigateToIssue(el.dataset.groupIssue));
}

function statCard(value, label) {
  return `<div class="card stat-card"><div class="stat-value">${value}</div><div class="stat-label">${label}</div></div>`;
}

function emptyInline(title, sub) {
  return `<div class="empty-state">${ICONS.sparkle}<div class="title">${title}</div><div class="sub">${sub}</div></div>`;
}

function issueRow(i) {
  return `<div class="issue-row" data-issue="${i.id}">
    <span class="issue-key mono">${i.display_key || '—'}</span>
    <span class="issue-title">${escapeHtml(i.title)}</span>
    <div class="issue-meta">
      ${i.ai_confidence != null ? `<span class="pill pill-ai">${ICONS.sparkle} AI</span>` : ''}
      <span class="badge badge-${i.severity}"><span class="badge-dot"></span>${i.severity}</span>
    </div>
  </div>`;
}

function errorGroupRow(g) {
  return `<div class="issue-row" ${g.issue_id ? `data-group-issue="${g.issue_id}"` : ''}>
    <span class="issue-title">${escapeHtml(g.title)}</span>
    <div class="issue-meta">
      <span class="issue-source">${g.affected_users} users</span>
      <span class="pill">${g.occurrences.toLocaleString()}×</span>
    </div>
  </div>`;
}

// ---- Issues list ----

function renderIssuesView(root) {
  const f = state.filters;
  let list = state.issues.filter(i => {
    if (f.status !== 'all' && i.status !== f.status) return false;
    if (f.severity !== 'all' && i.severity !== f.severity) return false;
    if (f.q && !(`${i.title} ${i.display_key}`.toLowerCase().includes(f.q.toLowerCase()))) return false;
    return true;
  });

  root.innerHTML = `
    <div class="view">
      <div class="view-header">
        <div>
          <div class="view-title">Issues</div>
          <div class="view-desc">${state.issues.length} total in this project</div>
        </div>
        <button class="btn btn-primary btn-sm" onclick="openNewIssueModal()">${ICONS.plus} Report bug</button>
      </div>

      <div class="filter-bar">
        <input type="text" id="issueSearch" placeholder="Filter by title or key…" value="${escapeHtml(f.q)}" />
        <div class="chip-select" id="statusChips">
          ${['all','open','in_progress','resolved','closed'].map(s => `<div class="chip ${f.status===s?'active':''}" data-status="${s}">${s.replace('_',' ')}</div>`).join('')}
        </div>
        <div class="chip-select" id="sevChips">
          ${['all','LOW','MEDIUM','HIGH','CRITICAL'].map(s => `<div class="chip ${f.severity===s?'active':''}" data-sev="${s}">${s}</div>`).join('')}
        </div>
      </div>

      <div class="card">
        <div class="section-body">
          ${list.length ? list.map(issueRow).join('') : emptyInline('No matching issues', 'Try clearing filters, or file a new bug.')}
        </div>
      </div>
    </div>
  `;

  document.getElementById('issueSearch').oninput = (e) => { state.filters.q = e.target.value; renderIssuesView(root); };
  root.querySelectorAll('[data-status]').forEach(el => el.onclick = () => { state.filters.status = el.dataset.status; renderIssuesView(root); });
  root.querySelectorAll('[data-sev]').forEach(el => el.onclick = () => { state.filters.severity = el.dataset.sev; renderIssuesView(root); });
  root.querySelectorAll('[data-issue]').forEach(el => el.onclick = () => navigateToIssue(el.dataset.issue));
}

function navigateToIssue(id) { location.hash = `#/issue-detail/${id}`; }

// ---- Issue detail ----

async function renderIssueDetail(id) {
  const root = document.getElementById('viewRoot');
  root.innerHTML = `<div class="view"><div class="empty-state">${ICONS.sparkle}<div class="title">Loading issue…</div></div></div>`;
  let issue, dups, activity;
  try {
    [issue, dups, activity] = await Promise.all([
      api(`/issues/${id}`),
      api(`/issues/${id}/duplicates`),
      api(`/issues/${id}/activity`),
    ]);
  } catch (e) {
    root.innerHTML = `<div class="view">${emptyInline('Could not load issue', e.message)}</div>`;
    return;
  }

  root.innerHTML = `
    <div class="view" style="max-width:920px">
      <a href="#/issues" class="btn btn-ghost btn-sm" style="margin-bottom:14px">← Back to issues</a>

      <div class="view-header">
        <div>
          <span class="mono faint" style="font-size:12px">${issue.display_key}</span>
          <div class="view-title" style="margin-top:2px">${escapeHtml(issue.title)}</div>
        </div>
        <select id="statusSelect" class="select-inline">
          ${['open','in_progress','resolved','closed','reopened'].map(s => `<option value="${s}" ${issue.status===s?'selected':''}>${s.replace('_',' ')}</option>`).join('')}
        </select>
      </div>

      <div class="grid-2">
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-pad">
            <div class="eyebrow">Description</div>
            <p style="white-space:pre-wrap;font-size:13.5px">${escapeHtml(issue.description) || '<span class="faint">No description provided.</span>'}</p>
          </div>

          ${issue.ai_reasoning ? `
          <div class="ai-card">
            <div class="ai-card-head">${ICONS.sparkle}<span>AI triage · ${Math.round((issue.ai_confidence||0)*100)}% confidence</span></div>
            <div class="confidence-bar"><div class="confidence-fill" style="width:${Math.round((issue.ai_confidence||0)*100)}%"></div></div>
            <p style="font-size:12.5px;margin:0 0 8px">${escapeHtml(issue.ai_reasoning)}</p>
            ${issue.ai_root_cause ? `<p style="font-size:12.5px;margin:0;color:var(--text-dim)"><b style="color:var(--text)">Likely root cause —</b> ${escapeHtml(issue.ai_root_cause)}</p>` : ''}
          </div>` : ''}

          ${dups.length ? `
          <div class="dup-card">
            <div style="font-weight:700;font-size:12.5px;margin-bottom:6px;color:var(--sev-medium)">Possible duplicates</div>
            ${dups.map(d => `<div style="font-size:12.5px;padding:4px 0;cursor:pointer" data-dup="${d.issue_id}">
              <span class="mono faint">${d.display_key || d.issue_id.slice(0,8)}</span> — ${escapeHtml(d.title)}
              <span class="pill" style="margin-left:6px">${Math.round(d.similarity*100)}% similar</span>
            </div>`).join('')}
          </div>` : ''}

          <div class="card card-pad">
            <div class="eyebrow">Discussion</div>
            <div id="commentList">${activity.filter(a=>a.action==='commented').length === 0 ? '<div class="faint" style="font-size:12.5px">No comments yet.</div>' : ''}</div>
            <div style="display:flex;gap:8px;margin-top:12px">
              <input type="text" id="commentInput" placeholder="Add a comment…" style="flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:6px;padding:8px 10px;outline:none" />
              <button class="btn btn-sm" id="commentBtn">Post</button>
            </div>
          </div>

          <div class="card card-pad">
            <div class="eyebrow">Activity</div>
            <div class="timeline">
              ${activity.map(a => `<div class="timeline-item ${a.actor==='ai'?'ai':''}">
                <span class="t-actor">${escapeHtml(a.actor)}</span> ${escapeHtml(a.action.replace('_',' '))}
                <span class="t-time">${timeAgo(a.at)}</span>
              </div>`).join('') || '<div class="faint" style="font-size:12.5px">No activity recorded.</div>'}
            </div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="card card-pad">
            <div class="eyebrow">Fields</div>
            ${fieldRow('Severity', badgeHtml(issue.severity))}
            ${fieldRow('Priority', `<span class="pill">${issue.priority}</span>`)}
            ${fieldRow('Component', `<span class="pill">${escapeHtml(issue.component) || 'Unassigned'}</span>`)}
            ${fieldRow('Source', `<span class="pill mono">${issue.source}</span>`)}
            ${issue.labels && issue.labels.length ? fieldRow('Labels', issue.labels.map(l=>`<span class="pill">${escapeHtml(l)}</span>`).join(' ')) : ''}
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('statusSelect').onchange = async (e) => {
    try {
      await api(`/issues/${id}`, { method: 'PATCH', body: JSON.stringify({ status: e.target.value }) });
      toast(`Marked ${issue.display_key} as ${e.target.value.replace('_',' ')}`);
      await loadProjectData();
    } catch (err) { toast(err.message, 'error'); }
  };
  document.getElementById('commentBtn').onclick = async () => {
    const input = document.getElementById('commentInput');
    if (!input.value.trim()) return;
    try {
      await api(`/issues/${id}/comments`, { method: 'POST', body: JSON.stringify({ body: input.value.trim() }) });
      input.value = '';
      toast('Comment posted');
      renderIssueDetail(id);
    } catch (err) { toast(err.message, 'error'); }
  };
  root.querySelectorAll('[data-dup]').forEach(el => el.onclick = () => navigateToIssue(el.dataset.dup));
}

function fieldRow(label, valueHtml) {
  return `<div style="display:flex;align-items:center;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border);font-size:12.5px">
    <span class="dim">${label}</span><span>${valueHtml}</span>
  </div>`;
}

function badgeHtml(sev) {
  return `<span class="badge badge-${sev}"><span class="badge-dot"></span>${sev}</span>`;
}

// ---- Error explorer ----

function renderErrorsView(root) {
  const groups = [...state.errorGroups].sort((a,b) => b.occurrences - a.occurrences);
  root.innerHTML = `
    <div class="view">
      <div class="view-header">
        <div>
          <div class="view-title">Error Explorer</div>
          <div class="view-desc">Every unique fingerprint, grouped — not every raw event.</div>
        </div>
      </div>
      <div class="card">
        <div class="section-body">
          ${groups.length ? groups.map(g => `
            <div class="issue-row">
              <span class="issue-title">${escapeHtml(g.title)}</span>
              <div class="issue-meta">
                <span class="issue-source">first ${timeAgo(g.first_seen)} · last ${timeAgo(g.last_seen)}</span>
                <span class="pill">${g.affected_users} users</span>
                <span class="pill" style="color:var(--signal)">${g.occurrences.toLocaleString()} events</span>
                ${g.issue_id ? `<button class="btn btn-sm" data-view="${g.issue_id}">Open issue</button>` : `<span class="faint" style="font-size:11px">no issue linked</span>`}
              </div>
            </div>
          `).join('') : emptyInline('No production errors yet', 'Point the SDK at this project\u2019s API key and trigger an exception — run sdk/demo_app.py for a quick simulation.')}
        </div>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-view]').forEach(el => el.onclick = () => navigateToIssue(el.dataset.view));
}

// ---- Analytics ----

function renderAnalyticsView(root) {
  const a = state.analytics || { by_severity:{}, by_component:{}, total_issues:0, open:0, resolved:0 };
  const sevOrder = ['CRITICAL','HIGH','MEDIUM','LOW'];
  const sevColors = { CRITICAL:'var(--sev-critical)', HIGH:'var(--sev-high)', MEDIUM:'var(--sev-medium)', LOW:'var(--sev-low)' };
  const maxSev = Math.max(1, ...Object.values(a.by_severity));
  const compEntries = Object.entries(a.by_component).sort((x,y)=>y[1]-x[1]);
  const maxComp = Math.max(1, ...compEntries.map(e=>e[1]));

  const resolvedPct = a.total_issues ? Math.round((a.resolved / a.total_issues) * 100) : 0;

  root.innerHTML = `
    <div class="view">
      <div class="view-header">
        <div>
          <div class="view-title">Analytics</div>
          <div class="view-desc">Enough signal to make a real triage or staffing decision.</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card card-pad">
          <div class="eyebrow">By severity</div>
          ${sevOrder.map(s => `
            <div class="hbar-row">
              <span class="hbar-label">${s}</span>
              <div class="hbar-track"><div class="hbar-fill" style="width:${((a.by_severity[s]||0)/maxSev)*100}%;background:${sevColors[s]}"></div></div>
              <span class="hbar-value">${a.by_severity[s]||0}</span>
            </div>
          `).join('')}
        </div>

        <div class="card card-pad">
          <div class="eyebrow">Resolution</div>
          <div style="display:flex;align-items:center;gap:18px">
            ${donutSVG(resolvedPct)}
            <div>
              <div style="font-family:var(--font-display);font-size:24px;font-weight:700">${resolvedPct}%</div>
              <div class="dim" style="font-size:12px">${a.resolved} of ${a.total_issues} resolved</div>
            </div>
          </div>
        </div>
      </div>

      <div class="card card-pad" style="margin-top:16px">
        <div class="eyebrow">By component</div>
        ${compEntries.length ? compEntries.map(([name, count]) => `
          <div class="hbar-row">
            <span class="hbar-label">${escapeHtml(name)}</span>
            <div class="hbar-track"><div class="hbar-fill" style="width:${(count/maxComp)*100}%;background:var(--signal)"></div></div>
            <span class="hbar-value">${count}</span>
          </div>
        `).join('') : '<div class="faint" style="font-size:12.5px">No component data yet.</div>'}
      </div>
    </div>
  `;
}

function donutSVG(pct) {
  const r = 30, c = 2 * Math.PI * r;
  const offset = c - (pct/100) * c;
  return `<svg width="80" height="80" viewBox="0 0 80 80">
    <circle cx="40" cy="40" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="9"/>
    <circle cx="40" cy="40" r="${r}" fill="none" stroke="var(--signal)" stroke-width="9"
      stroke-dasharray="${c}" stroke-dashoffset="${offset}" stroke-linecap="round" transform="rotate(-90 40 40)"/>
  </svg>`;
}

// ---------- Modals ----------

function openModal(html) {
  const root = document.getElementById('overlayRoot');
  root.innerHTML = `<div class="overlay" id="modalOverlay">${html}</div>`;
  document.getElementById('modalOverlay').onclick = (e) => { if (e.target.id === 'modalOverlay') closeModal(); };
}
function closeModal() { document.getElementById('overlayRoot').innerHTML = ''; }

function openNewProjectModal() {
  openModal(`
    <div class="modal">
      <div class="modal-head"><span class="modal-title">New project</span><button class="icon-btn" onclick="closeModal()">${ICONS.x}</button></div>
      <div class="modal-body">
        <div class="field"><label>Name</label><input id="npName" placeholder="e.g. Checkout Service" /></div>
        <div class="field"><label>Key</label><input id="npKey" placeholder="e.g. BUG" style="text-transform:uppercase" />
          <span class="field-hint">Used as the issue prefix — BUG-1042.</span>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-sm" onclick="closeModal()">Cancel</button>
        <button class="btn btn-primary btn-sm" id="npSubmit">Create project</button>
      </div>
    </div>
  `);
  document.getElementById('npSubmit').onclick = async () => {
    const name = document.getElementById('npName').value.trim();
    const key = document.getElementById('npKey').value.trim();
    if (!name || !key) return toast('Name and key are both required', 'error');
    try {
      const project = await api('/projects', { method: 'POST', body: JSON.stringify({ name, key }) });
      closeModal();
      await loadProjects();
      state.currentProjectId = project.id;
      localStorage.setItem('bugintel_project', project.id);
      await loadProjectData();
      renderShell();
      renderView();
      toast(`Created ${project.name}`);
    } catch (e) { toast(e.message, 'error'); }
  };
}

function openNewIssueModal() {
  if (!state.currentProjectId) return toast('Create a project first', 'error');
  openModal(`
    <div class="modal">
      <div class="modal-head"><span class="modal-title">Report a bug</span><button class="icon-btn" onclick="closeModal()">${ICONS.x}</button></div>
      <div class="modal-body">
        <div class="field"><label>Title</label><input id="niTitle" placeholder="Short, specific summary" /></div>
        <div class="field"><label>What happened?</label>
          <textarea id="niDesc" rows="4" placeholder="e.g. The checkout button crashes when I select UPI."></textarea>
        </div>
        <div class="checkbox-row"><input type="checkbox" id="niAI" checked /> Use AI to suggest severity, priority, and component</div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-sm" onclick="closeModal()">Cancel</button>
        <button class="btn btn-primary btn-sm" id="niSubmit">${ICONS.sparkle} Submit</button>
      </div>
    </div>
  `);
  document.getElementById('niSubmit').onclick = async () => {
    const title = document.getElementById('niTitle').value.trim();
    const description = document.getElementById('niDesc').value.trim();
    const use_ai_suggestions = document.getElementById('niAI').checked;
    if (!title) return toast('Title is required', 'error');
    const btn = document.getElementById('niSubmit');
    btn.textContent = 'Triaging…'; btn.disabled = true;
    try {
      const issue = await api('/issues', { method: 'POST', body: JSON.stringify({ project_id: state.currentProjectId, title, description, use_ai_suggestions }) });
      closeModal();
      await loadProjectData();
      renderView();
      toast(`Filed ${issue.display_key}`);
    } catch (e) { toast(e.message, 'error'); btn.textContent = 'Submit'; btn.disabled = false; }
  };
}

// ---------- Command palette ----------

function openPalette() {
  state.paletteOpen = true;
  const root = document.getElementById('overlayRoot');
  root.innerHTML = `
    <div class="palette-overlay" id="paletteOverlay">
      <div class="palette">
        <div class="palette-input-row">${ICONS.search}<input id="paletteInput" placeholder="Search issues or jump to a page…" autofocus /></div>
        <div class="palette-results" id="paletteResults"></div>
      </div>
    </div>
  `;
  document.getElementById('paletteOverlay').onclick = (e) => { if (e.target.id === 'paletteOverlay') closePalette(); };
  const input = document.getElementById('paletteInput');
  input.oninput = () => renderPaletteResults(input.value);
  input.focus();
  renderPaletteResults('');
  document.addEventListener('keydown', paletteKeyHandler);
}
function closePalette() {
  state.paletteOpen = false;
  document.getElementById('overlayRoot').innerHTML = '';
  document.removeEventListener('keydown', paletteKeyHandler);
}
function paletteKeyHandler(e) { if (e.key === 'Escape') closePalette(); }

function renderPaletteResults(q) {
  const results = document.getElementById('paletteResults');
  const query = q.trim().toLowerCase();
  const pages = [
    { label: 'Dashboard', icon: ICONS.dashboard, go: '#/dashboard' },
    { label: 'Issues', icon: ICONS.issues, go: '#/issues' },
    { label: 'Error Explorer', icon: ICONS.errors, go: '#/errors' },
    { label: 'Analytics', icon: ICONS.analytics, go: '#/analytics' },
  ].filter(p => !query || p.label.toLowerCase().includes(query));

  const matchedIssues = query
    ? state.issues.filter(i => `${i.title} ${i.display_key}`.toLowerCase().includes(query)).slice(0, 6)
    : state.issues.slice(0, 5);

  results.innerHTML = `
    ${pages.length ? `<div class="palette-group-label">Go to</div>${pages.map(p => `
      <div class="palette-item" data-go="${p.go}">${p.icon}<span>${p.label}</span></div>
    `).join('')}` : ''}
    ${matchedIssues.length ? `<div class="palette-group-label">Issues</div>${matchedIssues.map(i => `
      <div class="palette-item" data-issue="${i.id}">${ICONS.issues}<span>${escapeHtml(i.title)}</span><span class="pk mono faint">${i.display_key||''}</span></div>
    `).join('')}` : ''}
    ${!pages.length && !matchedIssues.length ? `<div class="faint" style="padding:14px;font-size:12.5px">No matches.</div>` : ''}
  `;
  results.querySelectorAll('[data-go]').forEach(el => el.onclick = () => { location.hash = el.dataset.go; closePalette(); });
  results.querySelectorAll('[data-issue]').forEach(el => el.onclick = () => { navigateToIssue(el.dataset.issue); closePalette(); });
}

// ---------- Global keyboard shortcuts ----------

let gPressed = false;
document.addEventListener('keydown', (e) => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea';

  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    state.paletteOpen ? closePalette() : openPalette();
    return;
  }
  if (typing || state.paletteOpen) return;

  if (e.key === 'c') { openNewIssueModal(); return; }
  if (e.key === 'g') { gPressed = true; setTimeout(() => gPressed = false, 600); return; }
  if (gPressed) {
    const map = { d: 'dashboard', i: 'issues', e: 'errors', a: 'analytics' };
    if (map[e.key]) { location.hash = `#/${map[e.key]}`; gPressed = false; }
  }
});

// ---------- Boot ----------

async function render() {
  renderShell();
  renderView();
}

async function boot() {
  await loadProjects();
  await loadProjectData();
  await render();
  // light polling so SDK-ingested events show up without a manual refresh
  setInterval(async () => {
    if (state.paletteOpen) return;
    await loadProjectData();
    if (['dashboard','issues','errors','analytics'].includes(state.route.name)) renderView();
  }, 5000);
}

boot();
