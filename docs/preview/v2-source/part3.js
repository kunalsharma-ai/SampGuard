"use strict";
/* ═══════════ Icons (line) ═══════════ */
const ICONS = {
  sparkles:'<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/><path d="M19 3v4M17 5h4M5 17v4M3 19h4"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  userplus:'<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  gauge:'<path d="M12 14l4-4"/><path d="M3.3 19a10 10 0 1 1 17.4 0"/>',
  moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>', sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  check:'<path d="M20 6L9 17l-5-5"/>', x:'<path d="M18 6L6 18M6 6l12 12"/>', plus:'<path d="M12 5v14M5 12h14"/>', arrow:'<path d="M5 12h14M13 5l7 7-7 7"/>',
  mail:'<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>', phone:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
  wand:'<path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M12.2 6.2L11 5M3 21l9-9"/>', key:'<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M16 7l3 3M19 4l2 2"/>',
  building:'<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
  users:'<circle cx="9" cy="7" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 3.1a4 4 0 0 1 0 7.8M22 21a7 7 0 0 0-5-6.7"/>', user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  layers:'<path d="M12 2l10 5-10 5L2 7z"/><path d="M2 17l10 5 10-5M2 12l10 5 10-5"/>', form:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  db:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5M3 12c0 1.7 4 3 9 3s9-1.3 9-3"/>', link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  shield:'<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>', crown:'<path d="M2 18l2-11 5 5 3-7 3 7 5-5 2 11z"/><path d="M2 21h20"/>',
  check2:'<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>', palette:'<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A5.7 5.7 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>',
  bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>', flag:'<path d="M4 22V4s1-1 4-1 5 2 8 2 4-1 4-1v11s-1 1-4 1-5-2-8-2-4 1-4 1"/>',
  plug:'<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8z"/>', activity:'<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>', heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  chart:'<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-6"/>', ban:'<circle cx="12" cy="12" r="10"/><path d="M4.9 4.9l14.2 14.2"/>', trash:'<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  archive:'<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>', eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff:'<path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.5 0-10-7-10-7a18 18 0 0 1 4.1-5.1M9.9 4.2A9.6 9.6 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-2.2 3.2M1 1l22 22"/>',
  grip:'<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  edit:'<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', copy:'<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>', search:'<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', settings:'<circle cx="12" cy="12" r="3"/><path d="M12 1v3M12 20v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M1 12h3M20 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  globe:'<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>', alert:'<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', play:'<path d="M6 4l14 8-14 8z"/>', history:'<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l4 2"/>',
  server:'<rect x="2" y="3" width="20" height="8" rx="2"/><rect x="2" y="13" width="20" height="8" rx="2"/><path d="M6 7h.01M6 17h.01"/>', branch:'<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="8" r="3"/><path d="M6 9v6M18 11a6 6 0 0 1-6 6H9"/>',
  inbox:'<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>', refresh:'<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  type:'<path d="M4 7V4h16v3M9 20h6M12 4v16"/>', hash:'<path d="M4 9h16M4 15h16M10 3L8 21M16 3l-2 18"/>', cal:'<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', circle:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>', square:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
  align:'<path d="M17 10H3M21 6H3M21 14H3M17 18H3"/>', regex:'<path d="M17 3v10M12.7 5.5l8.6 5M12.7 10.5l8.6-5"/><rect x="3" y="15" width="6" height="6" rx="1"/>', upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  star:'<path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>', branch2:'<path d="M16 3h5v5M21 3l-7 7M8 21H3v-5M3 21l7-7"/>',
};
const ic = (n, s = '') => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true" ${s ? `style="${s}"` : ''}>${ICONS[n] || ''}</svg>`;

/* ═══════════ Official brand marks for login providers ═══════════ */
const BRAND = {
  google:'<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FBBC05" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#EA4335" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#34A853" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#4285F4" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>',
  microsoft:'<svg viewBox="0 0 23 23" aria-hidden="true"><path fill="#F25022" d="M1 1h10v10H1z"/><path fill="#7FBA00" d="M12 1h10v10H12z"/><path fill="#00A4EF" d="M1 12h10v10H1z"/><path fill="#FFB900" d="M12 12h10v10H12z"/></svg>',
  linkedin:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0A66C2" d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.23 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z"/></svg>',
  apple:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#000" d="M12.15 6.9c-.95 0-2.42-1.08-3.96-1.04-2.04.03-3.91 1.18-4.96 3.01-2.12 3.68-.55 9.1 1.52 12.09 1.01 1.45 2.2 3.09 3.79 3.04 1.52-.07 2.09-.99 3.94-.99 1.83 0 2.35.99 3.96.95 1.64-.03 2.68-1.48 3.68-2.95 1.16-1.69 1.64-3.33 1.66-3.42-.04-.01-3.18-1.22-3.22-4.86-.03-3.04 2.48-4.49 2.6-4.56-1.43-2.09-3.62-2.32-4.39-2.38-2-.16-3.68 1.09-4.61 1.09zm3.38-3.07c.84-1.01 1.4-2.43 1.25-3.83-1.21.05-2.66.8-3.53 1.82-.78.9-1.45 2.34-1.27 3.71 1.34.1 2.72-.69 3.56-1.7"/></svg>',
  facebook:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0866FF" d="M9.1 23.69v-7.98H6.63v-3.67H9.1v-1.58c0-4.09 1.85-5.98 5.86-5.98.4 0 .96.04 1.47.1.39.04.78.1 1.14.2v3.32a8.6 8.6 0 0 0-.65-.03 26.8 26.8 0 0 0-.73-.01c-.71 0-1.26.1-1.68.31-.28.14-.52.35-.68.62-.26.42-.37 1-.37 1.75v1.3h3.92l-.39 2.1-.29 1.57h-3.24v8.24C19.4 23.24 24 18.18 24 12.04c0-6.63-5.37-12-12-12s-12 5.37-12 12c0 5.63 3.87 10.35 9.1 11.65z"/></svg>',
  github:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#181717" d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.82-.26.82-.57v-2.04c-3.34.73-4.04-1.6-4.04-1.6-.55-1.4-1.34-1.77-1.34-1.77-1.08-.74.09-.73.09-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22v3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3"/></svg>',
  x:'<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#000" d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.59-6.64 7.59H.47l8.6-9.83L0 1.15h7.59l5.24 6.93zM17.61 20.64h2.04L6.49 3.24H4.3z"/></svg>',
  email:`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#A16207" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.mail}</svg>`,
  phone:`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#16a34a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.phone}</svg>`,
  magic:`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#7c3aed" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.wand}</svg>`,
  saml:`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#0f766e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.building}</svg>`,
  oidc:`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#ea580c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS.key}</svg>`,
};

/* ═══════════ SampGuard shield (from the approved logo design) ═══════════ */
let sgId = 0;
function shield(sheen = true) {
  const k = ++sgId;
  return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true"><defs>
<linearGradient id="sgG${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFF4C2"/><stop offset=".35" stop-color="#FCD34D"/><stop offset=".7" stop-color="#EAB308"/><stop offset="1" stop-color="#8A5A06"/></linearGradient>
<linearGradient id="sgO${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A2F42"/><stop offset="1" stop-color="#05070F"/></linearGradient>
<clipPath id="sgC${k}"><path d="M50 7 L85 20 V47 C85 71 70 86 50 95 C30 86 15 71 15 47 V20 Z"/></clipPath>
<clipPath id="sgI${k}"><path d="M50 18 L75 27.5 V47 C75 64 65 75.5 50 83 C35 75.5 25 64 25 47 V27.5 Z"/></clipPath></defs>
<path d="M50 7 L85 20 V47 C85 71 70 86 50 95 C30 86 15 71 15 47 V20 Z" fill="#8A5A06" transform="translate(0 3)" opacity=".35"/>
<path d="M50 7 L85 20 V47 C85 71 70 86 50 95 C30 86 15 71 15 47 V20 Z" fill="url(#sgG${k})"/>
${sheen ? `<g clip-path="url(#sgC${k})"><rect class="sg-sheen" x="20" y="0" width="14" height="100" fill="#fff" opacity=".7"/></g>` : ''}
<path d="M50 18 L75 27.5 V47 C75 64 65 75.5 50 83 C35 75.5 25 64 25 47 V27.5 Z" fill="url(#sgO${k})"/>
<g clip-path="url(#sgI${k})"><rect class="sg-scan" x="20" y="20" width="60" height="2" fill="#FDE68A"/></g>
<g class="sg-key"><circle cx="50" cy="45" r="7.5" fill="url(#sgG${k})"/><path d="M46.5 50 H53.5 L56 65 H44 Z" fill="url(#sgG${k})"/></g></svg>`;
}

/* ═══════════ Utilities ═══════════ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const emo = (k, cls = '', alt = '') => `<img class="emo ${cls}" src="${ASSETS.emoji[k] || ''}" alt="${esc(alt)}" loading="lazy">`;
const uid = p => p + Math.random().toString(36).slice(2, 8);
const ago = t => { if (!t) return '—'; const s = Math.floor((now() - t) / 1000); if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago'; };
const badge = (s, tone) => { const m = { active: 'ok', published: 'ok', approved: 'ok', success: 'ok', enabled: 'ok', healthy: 'ok', disabled: 'bad', blocked: 'bad', failure: 'bad', rejected: 'bad', archived: 'mute', hidden: 'mute', draft: 'warn', pending: 'warn', degraded: 'warn', pending_activation: 'warn', maintenance: 'warn', 'read-only': 'info' }; return `<span class="badge b-${tone || m[s] || 'acc'}">${esc(String(s).replace(/_/g, ' '))}</span>`; };
const timeGreeting = () => { const h = new Date().getHours(); return h < 5 ? ['Good night', 'moon'] : h < 12 ? ['Good morning', 'coffee'] : h < 17 ? ['Good afternoon', 'sun'] : h < 21 ? ['Good evening', 'sunset'] : ['Good night', 'moon']; };
const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

/* ═══════════ Theme system: palettes × dark/light ═══════════ */
const PALETTES = {
  gold: { name: 'Obsidian Gold', acc: '#FACC15', acc2: '#EAB308', acc3: '#FDE68A', deep: '#A16207', on: '#1a1405' },
  sapphire: { name: 'Frequent Sapphire', acc: '#60A5FA', acc2: '#2563EB', acc3: '#BFDBFE', deep: '#1D4ED8', on: '#04122e' },
  emerald: { name: 'Connect Emerald', acc: '#34D399', acc2: '#059669', acc3: '#A7F3D0', deep: '#047857', on: '#032016' },
  violet: { name: 'Royal Violet', acc: '#A78BFA', acc2: '#7C3AED', acc3: '#DDD6FE', deep: '#6D28D9', on: '#150833' },
  coral: { name: 'Sunset Coral', acc: '#FB7185', acc2: '#E11D48', acc3: '#FECDD3', deep: '#BE123C', on: '#2a0510' },
  teal: { name: 'Ocean Teal', acc: '#2DD4BF', acc2: '#0D9488', acc3: '#99F6E4', deep: '#0F766E', on: '#032622' },
};
const THEME = { palette: 'gold', mode: 'dark' };
function applyTheme() {
  const p = PALETTES[THEME.palette], r = document.documentElement;
  r.dataset.mode = THEME.mode;
  r.style.setProperty('--acc', p.acc); r.style.setProperty('--acc2', p.acc2); r.style.setProperty('--acc3', p.acc3); r.style.setProperty('--deep', p.deep); r.style.setProperty('--onAcc', p.on);
  r.style.setProperty('--accText', THEME.mode === 'dark' ? p.acc3 : p.deep);
  $('#modeIcon').innerHTML = ic(THEME.mode === 'dark' ? 'moon' : 'sun');
  try { localStorage.setItem('sg-theme', JSON.stringify(THEME)); } catch { /* storage unavailable */ }
}
try { Object.assign(THEME, JSON.parse(localStorage.getItem('sg-theme') || '{}')); } catch { /* ignore */ }
function themePicker(container) {
  container.innerHTML = `<div class="between"><b class="fh" style="font-size:15px">Appearance</b><div class="flex" role="group" aria-label="Mode">
      <button class="btn btn-sm ${THEME.mode === 'dark' ? 'btn-acc' : 'btn-ghost'}" data-tmode="dark">${ic('moon')}Dark</button>
      <button class="btn btn-sm ${THEME.mode === 'light' ? 'btn-acc' : 'btn-ghost'}" data-tmode="light">${ic('sun')}Light</button></div></div>
    <div class="theme-grid mt16" style="grid-template-columns:1fr 1fr">${Object.entries(PALETTES).map(([k, p]) => `<button class="theme-card ${k === THEME.palette ? 'on' : ''}" data-pal="${k}">
      <div class="pv" style="background:${THEME.mode === 'dark' ? `linear-gradient(135deg,#060814,${p.deep}66)` : `linear-gradient(135deg,#FBFAF6,${p.acc3})`}"><i style="background:${p.acc}"></i><i style="background:${p.acc2}"></i><i style="background:${p.deep}"></i></div><b>${p.name}</b></button>`).join('')}</div>`;
  $$('[data-tmode]', container).forEach(b => b.onclick = () => { THEME.mode = b.dataset.tmode; applyTheme(); themePicker(container); });
  $$('[data-pal]', container).forEach(b => b.onclick = () => { THEME.palette = b.dataset.pal; applyTheme(); themePicker(container); });
}

/* ═══════════ Loader ═══════════ */
let miniT;
function mini(text = 'Loading…', ms = 650) {
  $('#miniText').textContent = text; $('#miniLoader').classList.add('on');
  clearTimeout(miniT); miniT = setTimeout(() => $('#miniLoader').classList.remove('on'), Math.min(ms, 350));
  return sleep(Math.min(ms, 150));
}

/* ═══════════ Toasts, confetti, modal ═══════════ */
function toast(title, text = '', e = 'check') {
  const el = document.createElement('div'); el.className = 'toast';
  el.innerHTML = `<img src="${ASSETS.emoji[e] || ASSETS.emoji.check}" alt=""><div><b>${esc(title)}</b><span>${esc(text)}</span></div>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, 4200);
}
const cf = $('#confetti'), cx = cf.getContext('2d'); let bits = [];
function confetti() {
  cf.width = innerWidth; cf.height = innerHeight;
  const cs = [getComputedStyle(document.documentElement).getPropertyValue('--acc'), '#FDE68A', '#ffffff', '#22c55e', '#60a5fa', '#f472b6'];
  const start = !bits.length;
  for (let i = 0; i < 150; i++) bits.push({ x: innerWidth / 2, y: innerHeight / 2.6, vx: (Math.random() - .5) * 17, vy: Math.random() * -15 - 4, r: Math.random() * 6 + 4, c: cs[i % cs.length], a: Math.random() * 6, va: (Math.random() - .5) * .3, l: 0 });
  if (start) tick();
  function tick() {
    cx.clearRect(0, 0, cf.width, cf.height);
    bits.forEach(p => { p.vy += .42; p.x += p.vx; p.y += p.vy; p.a += p.va; p.l++; cx.save(); cx.translate(p.x, p.y); cx.rotate(p.a); cx.fillStyle = p.c; cx.globalAlpha = Math.max(0, 1 - p.l / 140); cx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); cx.restore(); });
    bits = bits.filter(p => p.l < 140); if (bits.length) requestAnimationFrame(tick); else cx.clearRect(0, 0, cf.width, cf.height);
  }
}
function modal(title, body, actions = [], { wide = false, onOpen } = {}) {
  const w = document.createElement('div'); w.className = 'mbg';
  w.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="mh"><h3>${title}</h3><button class="btn btn-plain btn-sm" data-x aria-label="Close">${ic('x')}</button></div><div class="mb">${body}</div>${actions.length ? `<div class="mf">${actions.map((a, i) => `<button class="btn ${a[1]}" data-a="${i}">${a[0]}</button>`).join('')}</div>` : ''}</div>`;
  $('#modalRoot').appendChild(w);
  const close = () => { w.remove(); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  w.addEventListener('mousedown', e => { if (e.target === w) close(); });
  $('[data-x]', w).onclick = close;
  $$('[data-a]', w).forEach(b => b.onclick = () => actions[+b.dataset.a][2](close, w));
  onOpen?.(w, close);
  setTimeout(() => $('input,select,textarea', w)?.focus(), 60);
  return { el: w, close };
}
function tilt(el) {
  el.classList.add('tilt');
  el.addEventListener('mousemove', e => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; el.style.transform = `perspective(800px) rotateX(${(0.5 - y) * 8}deg) rotateY(${(x - 0.5) * 10}deg) translateY(-4px)`; el.style.setProperty('--mx', x * 100 + '%'); el.style.setProperty('--my', y * 100 + '%'); });
  el.addEventListener('mouseleave', () => { el.style.transform = ''; });
}
function countUp(root) {
  $$('[data-count]', root).forEach(el => { const to = +el.dataset.count, t0 = performance.now(); (function f(t) { const p = Math.min(1, (t - t0) / 1100); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))).toLocaleString(); if (p < 1) requestAnimationFrame(f); })(t0); });
}
