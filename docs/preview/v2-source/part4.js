/* ═══════════ Demo data (lives only in this browser tab) ═══════════ */
const COUNTRIES = ['India', 'United States', 'United Kingdom', 'United Arab Emirates', 'Singapore', 'Germany', 'Australia', 'Canada', 'Japan', 'Other'];
const CATEGORIES = ['B2B', 'B2C', 'Healthcare', 'Internal'];

const APPS = [
  { id: 'sampcode', name: 'SampCode', tagline: 'Survey programming, QA & fieldwork', logo: 'sampcode', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://sampcode.sampledge.com', cats: ['B2B', 'Internal'], users: 412 },
  { id: 'sampbidx', name: 'SampBidx', tagline: 'Research bidding & proposals', logo: 'sampbidx', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://sampbidx.sampledge.com', cats: ['B2B', 'Internal'], users: 538 },
  { id: 'samptrek', name: 'SampTrek', tagline: 'Research project management & fieldwork', logo: 'samptrek', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://samptrek.sampledge.com', cats: ['B2B', 'Internal'], users: 467 },
  { id: 'sampaudience', signupForm: 'b2b', name: 'SampAudience', tagline: 'Audience marketplace & supply execution', logo: 'sampaudience', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://sampaudience.sampledge.com', cats: ['B2B', 'Healthcare'], users: 301 },
  { id: 'sampforce', name: 'SampForce', tagline: 'Sell. Close. Grow. — AI-native revenue platform', logo: 'sampforce', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://sampforce.sampledge.com', cats: ['B2B', 'Internal'], users: 624 },
  { id: 'talk2tax', signupForm: 'b2b', name: 'Talk2Tax', tagline: 'AI-native accounting, tax & finance', logo: 'talk2tax', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://talk2tax.sampledge.com', cats: ['B2B', 'B2C'], users: 219 },
  { id: 'sampcrew', name: 'SampCrew', tagline: 'AI-native HR & workforce platform', logo: 'sampcrew', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://sampcrew.sampledge.com', cats: ['B2B', 'Internal'], users: 355 },
  { id: 'sampconnect', name: 'SampConnect', tagline: 'Social connectivity — chat & communication', logo: 'sampconnect', kind: 'Sampledge product', status: 'active', visible: true, url: 'https://sampconnect.sampledge.com', cats: ['B2B', 'B2C', 'Internal'], users: 702 },
  { id: 'madp', signupForm: 'madp', name: 'MADP', tagline: 'Master Admin for Data Panels — all research panels', logo: null, kind: 'Panel administration', status: 'active', visible: true, url: 'https://madp.frequentresearch.com', cats: ['Internal', 'Healthcare', 'B2C'], users: 48 },
];
const appById = id => APPS.find(a => a.id === id);
function appLogo(a, size = '') {
  if (!a) return '';
  if (a.logo && ASSETS.logos[a.logo]) return `<span class="applogo ${size}"><img src="${ASSETS.logos[a.logo]}" alt="${esc(a.name)} logo"></span>`;
  if (a.customLogo) return `<span class="applogo ${size}"><img src="${esc(a.customLogo)}" alt="${esc(a.name)} logo"></span>`;
  return `<span class="applogo madp ${size}" title="Logo not provided yet — upload it in Applications">${esc(a.name.slice(0, 4).toUpperCase())}</span>`;
}

/* Field library = one definition per data point, used by every form and every screen. */
const FIELD_TYPES = [
  ['text', 'Short text', 'type'], ['textarea', 'Long text', 'align'], ['email', 'Email', 'mail'], ['phone', 'Phone', 'phone'], ['url', 'Website / URL', 'link'],
  ['number', 'Number', 'hash'], ['date', 'Date', 'cal'], ['select', 'Dropdown', 'list'], ['radio', 'Single choice', 'circle'], ['checkbox', 'Multiple choice', 'square'],
  ['boolean', 'Yes / No (consent)', 'check2'], ['country', 'Country', 'globe'], ['custom', 'Custom (pattern)', 'regex'],
];
const typeLabel = t => (FIELD_TYPES.find(x => x[0] === t) || [t, t])[1];
const allSurf = { signup: true, profile: true, adminTable: false, filter: false, export: true, api: true, workspace: true };
function F(key, label, type, extra = {}) { return { key, label, type, placeholder: '', help: '', min: null, max: null, pattern: '', patternMsg: '', options: [], def: '', showIf: null, status: 'active', system: false, sensitive: false, surfaces: { ...allSurf }, version: 1, created: now() - 9e9, ...extra, surfaces: { ...allSurf, ...(extra.surfaces || {}) } }; }
const FIELDS = [
  F('first_name', 'First name', 'text', { placeholder: 'Ananya', min: 2, max: 60, system: true, surfaces: { adminTable: true, filter: false } }),
  F('last_name', 'Last name', 'text', { placeholder: 'Gupta', min: 1, max: 60, system: true, surfaces: { adminTable: true } }),
  F('email', 'Work email', 'email', { placeholder: 'ananya@company.com', system: true, help: 'We will send a confirmation link.', surfaces: { adminTable: true, filter: false } }),
  F('phone', 'Phone number', 'phone', { placeholder: '+91 98100 00000', sensitive: true }),
  F('company', 'Company name', 'text', { placeholder: 'Insight Labs Pvt Ltd', min: 2, max: 160, surfaces: { adminTable: true, filter: true } }),
  F('job_title', 'Job title', 'text', { placeholder: 'Research Director', max: 80 }),
  F('department', 'Department', 'select', { options: ['Research', 'Operations', 'Sales', 'Finance', 'HR', 'IT', 'Other'], surfaces: { filter: true } }),
  F('country', 'Country', 'country', { surfaces: { adminTable: true, filter: true } }),
  F('gstin', 'GST number (GSTIN)', 'custom', { placeholder: '07AAACF1234A1Z5', pattern: '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$', patternMsg: 'Enter a valid 15-character GSTIN.', showIf: { key: 'country', op: 'eq', value: 'India' }, help: 'Shown only for companies in India.' }),
  F('industry', 'Industry', 'select', { options: ['Market research', 'Healthcare', 'FMCG', 'Technology', 'Financial services', 'Government', 'Other'], surfaces: { adminTable: true, filter: true } }),
  F('industry_other', 'Which industry?', 'text', { showIf: { key: 'industry', op: 'eq', value: 'Other' }, placeholder: 'Tell us your industry' }),
  F('company_size', 'Company size', 'select', { options: ['1–10', '11–50', '51–200', '201–1,000', '1,000+'], surfaces: { filter: true } }),
  F('company_website', 'Company website', 'url', { placeholder: 'https://company.com' }),
  F('linkedin', 'LinkedIn profile', 'url', { placeholder: 'https://linkedin.com/in/…', pattern: '^https?://(www\\.)?linkedin\\.com/.+', patternMsg: 'Enter a linkedin.com profile URL.' }),
  F('specialty', 'Medical specialty', 'select', { options: ['General practice', 'Cardiology', 'Oncology', 'Dermatology', 'Pharmacy', 'Nursing', 'Other'], surfaces: { filter: true } }),
  F('med_reg_no', 'Medical registration number', 'text', { placeholder: 'MCI / NMC number', sensitive: true, min: 4, max: 30 }),
  F('panel_interest', 'Panels you want to work with', 'checkbox', { options: ['Consumer panels', 'Business panels', 'Healthcare panels'] }),
  F('password', 'Password', 'password', { min: 10, system: true, help: 'At least 10 characters. A short phrase works well.', surfaces: { profile: false, adminTable: false, filter: false, export: false, api: false, workspace: false } }),
  F('marketing', 'Send me product news (optional)', 'boolean', { surfaces: { adminTable: false } }),
  F('terms', 'I agree to the Terms and Privacy Policy', 'boolean', { system: true, surfaces: { profile: false, workspace: false } }),
];
const fieldByKey = k => FIELDS.find(f => f.key === k);
const it = (key, required = false, hidden = false) => ({ key, required, hidden });
const FORMS = [
  { id: 'b2b', name: 'Business client (B2B)', audience: 'B2B', apps: ['sampcode', 'sampbidx', 'samptrek', 'sampaudience', 'sampforce', 'talk2tax', 'sampcrew', 'sampconnect'], approval: 'manual', version: 4, status: 'published', dirty: false,
    items: [it('first_name', true), it('last_name', true), it('email', true), it('phone'), it('company', true), it('job_title'), it('country', true), it('gstin'), it('industry', true), it('industry_other', true), it('company_size'), it('company_website'), it('linkedin', false, true), it('password', true), it('marketing'), it('terms', true)],
    history: [{ v: 4, at: now() - 2e8, by: 'Kunal Sharma', note: 'Added GSTIN (India only)' }, { v: 3, at: now() - 9e8, by: 'Kunal Sharma', note: 'Industry + "Other" follow-up' }, { v: 2, at: now() - 2e9, by: 'Anita Rao', note: 'Company size' }, { v: 1, at: now() - 4e9, by: 'System', note: 'Initial form' }] },
  { id: 'healthcare', name: 'Healthcare client', audience: 'Healthcare', apps: ['sampaudience', 'madp'], approval: 'manual', version: 2, status: 'published', dirty: false,
    items: [it('first_name', true), it('last_name', true), it('email', true), it('phone', true), it('company', true), it('country', true), it('specialty', true), it('med_reg_no', true), it('password', true), it('terms', true)], history: [{ v: 2, at: now() - 5e8, by: 'MADP', note: 'Registration number now required' }, { v: 1, at: now() - 3e9, by: 'System', note: 'Initial form' }] },
  { id: 'b2c', name: 'Individual (B2C)', audience: 'B2C', apps: ['talk2tax', 'sampconnect'], approval: 'auto', version: 1, status: 'published', dirty: false,
    items: [it('first_name', true), it('last_name', true), it('email', true), it('phone'), it('country', true), it('password', true), it('marketing'), it('terms', true)], history: [{ v: 1, at: now() - 3e9, by: 'System', note: 'Initial form' }] },
  { id: 'madp', name: 'MADP panel partner', audience: 'Internal', apps: ['madp'], approval: 'manual', version: 3, status: 'published', dirty: false,
    items: [it('first_name', true), it('last_name', true), it('email', true), it('company', true), it('country', true), it('panel_interest', true), it('password', true), it('terms', true)], history: [{ v: 3, at: now() - 1e8, by: 'MADP', note: 'Panel interest field' }] },
];
const formById = id => FORMS.find(f => f.id === id);

/* Login providers (order = button order). */
const P = (id, name, kind, extra = {}) => ({ id, name, display: name, kind, enabled: true, button: true, signup: true, login: true, apps: 'all', cats: [...CATEGORIES], clientId: '', secretSet: false, ...extra });
const PROVIDERS = [
  P('google', 'Google', 'Social (OIDC)', { clientId: '1093…apps.googleusercontent.com', secretSet: true }),
  P('microsoft', 'Microsoft', 'Social (OIDC)', { clientId: 'a3f1c2d4-…-9b1e', secretSet: true }),
  P('linkedin', 'LinkedIn', 'Social (OAuth 2.0)', { clientId: '77x9k2…', secretSet: true, cats: ['B2B', 'Healthcare', 'Internal'] }),
  P('apple', 'Apple', 'Social (OIDC)', { clientId: 'com.sampledge.signin', secretSet: true, cats: ['B2C', 'B2B'] }),
  P('facebook', 'Facebook', 'Social (OAuth 2.0)', { clientId: '8812…', secretSet: true, cats: ['B2C'], apps: ['talk2tax', 'sampconnect'] }),
  P('email', 'Email & password', 'Built-in'),
  P('phone', 'Phone & OTP', 'Built-in (SMS / WhatsApp)', { cats: ['B2C', 'Healthcare'] }),
  P('magic', 'Magic link', 'Built-in (email link)'),
  P('saml', 'Company SSO (SAML 2.0)', 'Enterprise', { signup: false, cats: ['B2B', 'Internal'] }),
  P('oidc', 'Company SSO (OIDC)', 'Enterprise', { signup: false, enabled: false, cats: ['B2B'] }),
];
const CATALOG = [['github', 'GitHub', 'Social (OAuth 2.0)'], ['x', 'X (Twitter)', 'Social (OAuth 2.0)'], ['oidc', 'Any OIDC provider', 'Generic'], ['saml', 'Any SAML 2.0 IdP', 'Generic']];

const MODULES = [
  ['Overview', [['dashboard', 'Dashboard', 'gauge'], ['analytics', 'Analytics & reports', 'chart'], ['monitoring', 'Login monitoring', 'activity']]],
  ['Ecosystem', [['connect', 'App connections', 'plug'], ['apps', 'Applications', 'layers'], ['workspaces', 'Companies', 'building'], ['madp', 'MADP · panels', 'crown']]],
  ['Identity', [['users', 'Users', 'users'], ['forms', 'Sign-up forms', 'form'], ['fields', 'Field library', 'db'], ['providers', 'Login methods', 'key'], ['sso', 'SSO & OIDC clients', 'link'], ['security', 'Security', 'shield']]],
  ['Administration', [['admins', 'Admins & roles', 'crown'], ['approvals', 'Approvals', 'check2'], ['audit', 'Audit log', 'history']]],
  ['Experience', [['branding', 'Branding & themes', 'palette'], ['greetings', 'Greetings & emails', 'bell'], ['features', 'Feature flags', 'flag']]],
  ['System', [['integrations', 'API & integrations', 'plug'], ['health', 'System health', 'heart']]],
];
const MODULE_IDS = MODULES.flatMap(g => g[1].map(m => m[0]));
const LEVELS = ['none', 'view', 'edit', 'full'];
const allPerms = lvl => Object.fromEntries(MODULE_IDS.map(m => [m, lvl]));
const ROLES = [
  { id: 'fr-super', name: 'Frequent Research Super Admin', emoji: 'crown', system: true, desc: 'Whole ecosystem: apps, login, global settings and other admins.', perms: allPerms('full'), scope: 'All applications' },
  { id: 'madp', name: 'MADP — Panel Administration', emoji: 'people', system: true, desc: 'All research panels: panel users, panel registrations and panel settings.', scope: 'MADP (all panels)',
    perms: { ...allPerms('none'), dashboard: 'view', madp: 'full', workspaces: 'edit', users: 'edit', forms: 'edit', fields: 'view', audit: 'view', analytics: 'view' } },
  { id: 'security', name: 'Security Admin', emoji: 'shield', system: false, desc: 'Login methods, SSO, security policies and IP blocks.', scope: 'All applications',
    perms: { ...allPerms('none'), dashboard: 'view', connect: 'edit', monitoring: 'full', providers: 'full', sso: 'full', security: 'full', audit: 'view', users: 'view', health: 'view' } },
  { id: 'support', name: 'Support Admin', emoji: 'tools', system: false, desc: 'Helps clients: users, approvals of sign-ups, workspaces.', scope: 'All applications',
    perms: { ...allPerms('none'), dashboard: 'view', users: 'edit', workspaces: 'edit', audit: 'view', monitoring: 'view' } },
  { id: 'readonly', name: 'Read-only Auditor', emoji: 'clipboard', system: false, desc: 'Can look at everything except security secrets and admins.', scope: 'All applications', perms: { ...allPerms('view'), admins: 'none', security: 'none', integrations: 'none' } },
];
const roleById = id => ROLES.find(r => r.id === id);
const ADMINS = [
  { id: 'kunal', name: 'Kunal Sharma', email: 'kunal@frequentresearch.com', role: 'fr-super', status: 'active', mfa: true, last: now() - 3e5 },
  { id: 'anita', name: 'Anita Rao', email: 'anita@frequentresearch.com', role: 'fr-super', status: 'active', mfa: true, last: now() - 72e5 },
  { id: 'madp', name: 'MADP', email: 'madp@frequentresearch.com', role: 'madp', status: 'active', mfa: true, last: now() - 18e5 },
  { id: 'vikram', name: 'Vikram Singh', email: 'vikram@frequentresearch.com', role: 'security', status: 'active', mfa: true, last: now() - 864e5 },
  { id: 'rohan', name: 'Rohan Verma', email: 'rohan@frequentresearch.com', role: 'support', status: 'active', mfa: false, last: now() - 36e5 },
];

const U = (id, f, l, email, form, app, status, custom, extra = {}) => ({ id, first: f, last: l, email, form, app, status, custom, created: now() - Math.random() * 6e9, lastLogin: now() - Math.random() * 6e8, provider: 'email', ...extra });
const USERS = [
  U('u1', 'Priya', 'Mehta', 'priya@acme-insights.com', 'b2b', 'sampbidx', 'active', { phone: '+44 7700 900123', company: 'Acme Insights Ltd', job_title: 'Bid Director', department: 'Research', country: 'United Kingdom', industry: 'Market research', company_size: '51–200', company_website: 'https://acme-insights.com', marketing: true }, { provider: 'google', password: 'Priya@Sampledge1', apps: ['sampbidx', 'samptrek', 'sampaudience', 'sampconnect'] }),
  U('u2', 'Lars', 'Nilsson', 'lars@nordicpanels.se', 'b2b', 'sampcrew', 'active', { company: 'Nordic Panels AB', job_title: 'COO', department: 'Operations', country: 'Germany', industry: 'Market research', company_size: '11–50' }, { provider: 'microsoft', password: 'Lars@Sampledge1', apps: ['sampcrew', 'sampbidx'] }),
  U('u3', 'Dr. Meera', 'Iyer', 'meera@apollohealth.in', 'healthcare', 'sampaudience', 'active', { phone: '+91 98111 22334', company: 'Apollo Health Research', country: 'India', specialty: 'Cardiology', med_reg_no: 'NMC-48291' }, { provider: 'linkedin', password: 'Meera@Sampledge1', apps: ['sampaudience'] }),
  U('u4', 'Arjun', 'Nair', 'arjun@insightlabs.in', 'b2b', 'samptrek', 'active', { phone: '+91 98100 00000', company: 'Insight Labs Pvt Ltd', job_title: 'Research Manager', department: 'Research', country: 'India', gstin: '07AAACF1234A1Z5', industry: 'FMCG', company_size: '11–50' }, { password: 'Arjun@Sampledge1', apps: ['samptrek', 'sampforce', 'talk2tax', 'sampconnect'] }),
  U('u5', 'Sofia', 'Rossi', 'sofia@milanodata.it', 'b2b', 'sampbidx', 'pending', { company: 'Milano Data Srl', country: 'Other', industry: 'Market research', company_size: '51–200', job_title: 'Founder' }, { apps: [] }),
  U('u6', 'Ahmed', 'Al-Farsi', 'ahmed@gulfpanels.ae', 'madp', 'madp', 'pending', { company: 'Gulf Panels', country: 'United Arab Emirates', panel_interest: ['Consumer panels', 'Business panels'] }, { apps: [] }),
  U('u7', 'Emily', 'Carter', 'emily@carterbooks.com', 'b2c', 'talk2tax', 'active', { country: 'United States', marketing: false }, { provider: 'apple', password: 'Emily@Sampledge1', apps: ['talk2tax'] }),
  U('u8', 'Kenji', 'Tanaka', 'kenji@tokyoinsight.jp', 'b2b', 'sampforce', 'active', { company: 'Tokyo Insight KK', country: 'Japan', industry: 'Technology', company_size: '1–10', department: 'Sales' }, { provider: 'google', password: 'Kenji@Sampledge1', apps: ['sampforce', 'sampconnect'] }),
  U('u9', 'Nadia', 'Khan', 'nadia@panelpro.co.uk', 'madp', 'madp', 'active', { company: 'PanelPro UK', country: 'United Kingdom', panel_interest: ['Healthcare panels'] }, { password: 'Nadia@Sampledge1', apps: ['madp'] }),
  U('u10', 'David', 'Okafor', 'david@lagosresearch.ng', 'b2b', 'samptrek', 'disabled', { company: 'Lagos Research Hub', country: 'Other', industry: 'Market research' }, { apps: ['samptrek'] }),
];
const userById = id => USERS.find(u => u.id === id);
const fullName = u => `${u.first} ${u.last}`;

const STATE = {
  view: 'home', page: 'dashboard', viewer: 'kunal', session: null, signupForm: 'b2b', signupApp: 'sampbidx', signinApp: 'sampforce', fbForm: 'b2b', fbSel: null,
  linking: 'verified-email', approvalRules: { deleteField: true, disableProvider: true, rolePerms: true, deleteApp: true },
  greetings: {
    loginTitle: '{timeGreeting}, {firstName}!',
    loginBody: 'Welcome back to your Super Workspace. {appCount} apps are ready for you at {company}.',
    firstTitle: 'Welcome to Sampledge, {firstName}!',
    firstBody: 'Your account is active. One secure login now opens every tool your company uses.',
    adminTitle: '{timeGreeting}, {firstName}',
    adminBody: 'You are signed in as {role}. Here is what needs your attention today.',
  },
  approvals: [{ id: 'ap1', what: 'Delete field “Fax number” (data in 37 users)', by: 'Anita Rao', byId: 'anita', at: now() - 54e5, status: 'pending', kind: 'deleteField' }],
  audit: [], features: { passkeys: false, whatsappOtp: true, riskScoring: false, newWorkspaceUI: true, selfServeInvites: true, betaReports: false },
  firstLogin: new Set(),
};
const viewer = () => ADMINS.find(a => a.id === STATE.viewer);
const can = (module, need = 'view') => LEVELS.indexOf(roleById(viewer().role).perms[module] || 'none') >= LEVELS.indexOf(need);
function audit(action, detail = '', result = 'success') {
  STATE.audit.unshift({ id: uid('e'), action, detail, actor: viewer()?.name || 'system', result, at: now(), ip: ['49.36.12.8', '103.21.7.44', '82.13.45.201'][Math.floor(Math.random() * 3)] });
}
[['login.success', 'Priya Mehta → SampBidx (Google)'], ['field.created', 'Industry (select) added to Field library'], ['form.published', 'Business client (B2B) v4'], ['provider.updated', 'LinkedIn: limited to B2B, Healthcare, Internal'], ['login.failure', 'unknown@spam.io → SampForce', 'failure'], ['admin.role_changed', 'Rohan Verma → Support Admin'], ['registration.submitted', 'Sofia Rossi (B2B)']]
  .forEach((a, i) => STATE.audit.push({ id: 's' + i, action: a[0], detail: a[1], actor: i === 1 ? 'Kunal Sharma' : i === 5 ? 'Anita Rao' : 'system', result: a[2] || 'success', at: now() - (i + 1) * 23e5, ip: '49.36.12.' + (10 + i) }));

/* ═══════════ Dynamic field rendering + validation (shared by every screen) ═══════════ */
function visibleNow(f, values) {
  if (!f.showIf) return true;
  const v = values[f.showIf.key];
  if (f.showIf.op === 'eq') return Array.isArray(v) ? v.includes(f.showIf.value) : v === f.showIf.value;
  if (f.showIf.op === 'neq') return v !== f.showIf.value;
  if (f.showIf.op === 'filled') return v != null && v !== '' && !(Array.isArray(v) && !v.length);
  return true;
}
function renderField(f, item, value) {
  const id = 'fld_' + f.key, req = item.required ? '<em>*</em>' : '';
  const v = value ?? f.def ?? '';
  const common = `id="${id}" name="${f.key}" data-key="${f.key}" class="inp" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}`;
  let control;
  switch (f.type) {
    case 'textarea': control = `<textarea ${common} ${f.max ? `maxlength="${f.max}"` : ''}>${esc(v)}</textarea>`; break;
    case 'select': case 'country': { const opts = f.type === 'country' ? COUNTRIES : f.options; control = `<select ${common}><option value="">Select…</option>${opts.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`; break; }
    case 'radio': control = `<div class="opt-row" data-key="${f.key}" role="radiogroup">${f.options.map(o => `<label class="opt"><input type="radio" name="${f.key}" value="${esc(o)}" ${o === v ? 'checked' : ''}>${esc(o)}</label>`).join('')}</div>`; break;
    case 'checkbox': { const arr = Array.isArray(v) ? v : []; control = `<div class="opt-row" data-key="${f.key}">${f.options.map(o => `<label class="opt"><input type="checkbox" name="${f.key}" value="${esc(o)}" ${arr.includes(o) ? 'checked' : ''}>${esc(o)}</label>`).join('')}</div>`; break; }
    case 'boolean': return `<div class="field full" data-wrap="${f.key}"><label class="opt" style="border:0;background:none;padding:4px 0;font-weight:600"><input type="checkbox" id="${id}" name="${f.key}" data-key="${f.key}" ${v === true ? 'checked' : ''}> ${esc(f.label)} ${req}</label><div class="err-msg" data-err="${f.key}"></div></div>`;
    default: { const t = { email: 'email', phone: 'tel', url: 'url', number: 'number', date: 'date', password: 'password' }[f.type] || 'text'; control = `<input type="${t}" ${common} value="${esc(v)}" ${f.max && t !== 'number' ? `maxlength="${f.max}"` : ''} autocomplete="${{ email: 'email', phone: 'tel', password: 'new-password', first_name: 'given-name', last_name: 'family-name' }[f.type === 'text' ? f.key : f.type] || 'off'}">`; }
  }
  const wide = ['textarea', 'checkbox', 'radio'].includes(f.type) ? 'full' : '';
  return `<div class="field ${wide}" data-wrap="${f.key}"><label for="${id}">${esc(f.label)} ${req}</label>${control}${f.help ? `<div class="help">${esc(f.help)}</div>` : ''}<div class="err-msg" data-err="${f.key}"></div></div>`;
}
function readValues(root, form) {
  const vals = {};
  form.items.forEach(({ key }) => {
    const f = fieldByKey(key); if (!f) return;
    if (f.type === 'checkbox') vals[key] = $$(`input[name="${key}"]:checked`, root).map(i => i.value);
    else if (f.type === 'radio') vals[key] = $(`input[name="${key}"]:checked`, root)?.value || '';
    else if (f.type === 'boolean') vals[key] = !!$(`input[name="${key}"]`, root)?.checked;
    else vals[key] = ($(`[name="${key}"]`, root)?.value ?? '').trim();
  });
  return vals;
}
function validate(form, vals) {
  const errs = {};
  form.items.forEach(item => {
    const f = fieldByKey(item.key); if (!f || f.status !== 'active' || item.hidden || !visibleNow(f, vals)) return;
    const v = vals[item.key], empty = v === '' || v == null || v === false || (Array.isArray(v) && !v.length);
    if (item.required && empty) return (errs[item.key] = `${f.label} is required.`);
    if (empty) return;
    if (f.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) errs[item.key] = 'Enter a valid email address.';
    else if (f.type === 'phone' && !/^\+?[0-9 ()-]{7,20}$/.test(v)) errs[item.key] = 'Enter a valid phone number.';
    else if (f.type === 'url' && !/^https?:\/\/[^\s.]+\.[^\s]+/.test(v)) errs[item.key] = 'Enter a full URL starting with https://';
    else if (f.type === 'number' && ((f.min != null && +v < f.min) || (f.max != null && +v > f.max))) errs[item.key] = `Must be between ${f.min ?? '−∞'} and ${f.max ?? '∞'}.`;
    else if (typeof v === 'string' && f.min && f.type !== 'number' && v.length < f.min) errs[item.key] = `Use at least ${f.min} characters.`;
    else if (typeof v === 'string' && f.max && f.type !== 'number' && v.length > f.max) errs[item.key] = `Use at most ${f.max} characters.`;
    if (!errs[item.key] && f.pattern && typeof v === 'string') { try { if (!new RegExp(f.pattern).test(v)) errs[item.key] = f.patternMsg || 'Invalid format.'; } catch { /* bad pattern ignored */ } }
  });
  return errs;
}
function renderFormFields(form, values = {}, { skip = [] } = {}) {
  return form.items.filter(i => !i.hidden && !skip.includes(i.key)).map(item => { const f = fieldByKey(item.key); if (!f || f.status !== 'active') return ''; return renderField(f, item, values[item.key]); }).join('');
}
function wireConditional(root, form) {
  const sync = () => { const vals = readValues(root, form); form.items.forEach(item => { const f = fieldByKey(item.key); const w = $(`[data-wrap="${item.key}"]`, root); if (f && w) { const show = visibleNow(f, vals); if (show && w.classList.contains('hidden')) { w.classList.remove('hidden'); w.classList.add('cond'); } else if (!show) w.classList.add('hidden'); } }); };
  const clr = e => { const k = e.target.dataset?.key || e.target.name; if (!k) return; const em = $(`[data-err="${k}"]`, root); if (em) em.textContent = ''; e.target.classList?.remove('err'); };
  root.addEventListener('input', e => { clr(e); sync(); }); root.addEventListener('change', e => { clr(e); sync(); }); sync();
}
function showErrors(root, errs) {
  $$('[data-err]', root).forEach(e => { e.textContent = errs[e.dataset.err] || ''; });
  $$('.inp', root).forEach(i => i.classList.toggle('err', !!errs[i.dataset.key]));
  const first = Object.keys(errs)[0]; if (first) $(`[data-key="${first}"]`, root)?.focus?.();
}
const providersFor = (appId, cat, mode) => PROVIDERS.filter(p => p.enabled && p.button && p[mode] && (p.apps === 'all' || p.apps.includes(appId)) && p.cats.includes(cat));
const provBtn = p => `<button type="button" class="sbtn" data-prov="${p.id}">${BRAND[p.id] || BRAND.oidc}<span>${esc(p.display)}</span></button>`;

/* ═══════════ HOME ═══════════ */
function renderHome() {
  const v = $('#v-home');
  const live = APPS.filter(a => a.status === 'active' && a.visible);
  v.innerHTML = `
  <div class="hero"><canvas id="stars"></canvas>
    <div class="hero-in">
      <div>
        <div class="flex"><span class="eyebrow">SAMPLEDGE SUITE · FREQUENT RESEARCH</span><span class="chip" style="color:var(--accText)">NEW</span></div>
        <h1>One login.<br><span class="shim">Every tool.</span></h1>
        <p class="lead">SampGuard is the gold key to the whole ecosystem — ${live.length} applications, one secure sign-on, and an Admin Console where every sign-up field, login method and admin role can be changed without code.</p>
        <div class="cta"><button class="btn btn-acc" data-go="signup">${ic('userplus')}Try the dynamic sign-up</button><button class="btn btn-ghost" data-go="console">${ic('gauge')}Open Admin Console</button><button class="btn btn-ghost" data-go="signin">${ic('lock')}Sign in</button></div>
        <div class="flex mt32" style="gap:28px">${[[live.length, 'applications'], [FIELDS.filter(f => f.status === 'active').length, 'sign-up fields'], [PROVIDERS.filter(p => p.enabled).length, 'ways to sign in'], [ROLES.length, 'admin roles']].map(s => `<div><b class="fh" style="font-size:34px" data-count="${s[0]}">0</b><div class="muted" style="font-size:13px;font-weight:600">${s[1]}</div></div>`).join('')}</div>
      </div>
      <div class="stage" id="stage">
        <div class="ring" style="inset:0"></div><div class="comet"></div><div class="ring" style="inset:14%;border-style:dashed"></div><div class="ring" style="inset:28%"></div>
        <div class="orbit" id="orbit"></div>
        <div class="core-halo"></div><div class="core">${shield()}</div>
        <div class="fcard" style="left:-4%;top:6%">${emo('check')}<span><b>Priya</b> signed in to SampBidx<br><span class="muted">via Google · 2 s ago</span></span></div>
        <div class="fcard" style="right:-6%;top:44%;animation-delay:-2s">${emo('memo')}<span>New field <b>“Industry”</b><br><span class="muted">live on 3 forms</span></span></div>
        <div class="fcard" style="left:2%;bottom:2%;animation-delay:-3.5s">${emo('crown')}<span><b>MADP</b> approved 4 panel partners</span></div>
      </div>
    </div>
  </div>
  <div class="marq"><div class="marq-t" id="marq"></div></div>
  <div class="sec">
    <div class="reveal"><span class="eyebrow">BUILT FOR CHANGE</span><h2 class="h2">Add anything later. <span class="shim">No code.</span></h2><p class="lead">Every field, login method, role and colour is data — not code. Change it in the console and it appears everywhere at once.</p></div>
    <div class="grid g3 mt32">${[
      ['memo', 'Sign-up form builder', 'Add, rename, hide, reorder (drag & drop), make required or optional, add rules and conditions — per app and per audience.'],
      ['link', 'Fields that travel', 'A new field shows up in sign-up, profile, Super Workspace, user tables, filters, exports and the API — automatically.'],
      ['key', 'Any way to sign in', 'Google, Microsoft, LinkedIn, Apple, Facebook, email, phone OTP, magic link, SAML and OIDC — switch, rename, reorder, scope.'],
      ['crown', 'Many super admins', 'Frequent Research Super Admin, MADP for all panels, and custom roles with exact permissions and approvals.'],
      ['palette', 'Your look, your colours', 'Dark, light and six colour themes. Greetings and welcome messages editable in the console.'],
      ['shield', 'Secure by default', 'OIDC + PKCE, encrypted secrets, IP blocking, audit log, and approvals for critical changes.'],
    ].map((f, i) => `<div class="feat reveal" style="transition-delay:${i * 30}ms">${emo(f[0], 'float')}<h3>${f[1]}</h3><p>${f[2]}</p></div>`).join('')}</div>
  </div>
  <div class="sec" style="padding-top:0">
    <div class="reveal" style="text-align:center"><span class="eyebrow">THE ECOSYSTEM</span><h2 class="h2">Every app, original logo, one key</h2></div>
    <div class="tiles mt24" id="homeApps"></div>
  </div>
  <div class="foot">Interactive preview of <b>SampGuard</b> for Frequent Research Fieldwork Solutions Pvt. Ltd. · demo data only · application logos are the originals from the Frequent Research website</div>`;
  // orbit with real logos
  const orbit = $('#orbit', v);
  live.forEach((a, i) => { const ang = (i / live.length) * Math.PI * 2 - Math.PI / 2; const p = document.createElement('div'); p.className = 'planet'; p.style.left = 50 + 50 * Math.cos(ang) + '%'; p.style.top = 50 + 50 * Math.sin(ang) + '%'; p.innerHTML = appLogo(a) + `<span>${esc(a.name)}</span>`; orbit.appendChild(p); });
  const m = live.map(a => `<span>${appLogo(a, 'sm')}${esc(a.name)}</span>`).join('') + ['OpenID Connect', 'PKCE', 'SAML 2.0', 'Phone OTP', 'Magic link', 'Passkeys (soon)'].map(t => `<span>${ic('shield', 'color:var(--accText)')}${t}</span>`).join('');
  $('#marq', v).innerHTML = m + m;
  $('#homeApps', v).innerHTML = live.map((a, i) => `<div class="tile" style="animation-delay:${i * 25}ms">${appLogo(a, 'lg')}<h3>${esc(a.name)}</h3><p>${esc(a.tagline)}</p><span class="go">${ic('arrow')}</span></div>`).join('');
  $$('#homeApps .tile', v).forEach(tilt);
  countUp(v); stars(); revealAll(v);
}
function revealAll(root) { const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 }); $$('.reveal', root).forEach(r => io.observe(r)); }
let starLoop;
function stars() {
  const c = $('#stars'); if (!c) return; const g = c.getContext('2d'); let W, H, S = [];
  const size = () => { W = c.width = c.offsetWidth; H = c.height = c.offsetHeight; S = [...Array(Math.min(150, Math.floor(W * H / 9000)))].map(() => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.5 + .3, v: Math.random() * .22 + .04, t: Math.random() * 6 })); };
  size(); cancelAnimationFrame(starLoop);
  (function loop() { if (!document.body.contains(c)) return; const col = getComputedStyle(document.documentElement).getPropertyValue('--acc3'); g.clearRect(0, 0, W, H); S.forEach(s => { s.y -= s.v; s.t += .03; if (s.y < 0) { s.y = H; s.x = Math.random() * W; } g.globalAlpha = .35 + Math.sin(s.t) * .3; g.fillStyle = col; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 7); g.fill(); }); starLoop = requestAnimationFrame(loop); })();
}

/* ═══════════ SIGN UP (rendered from the published form schema) ═══════════ */
function renderSignup(prefill = {}, socialFrom = null) {
  const v = $('#v-signup');
  const usable = FORMS.filter(f => f.status === 'published');
  const signApps = APPS.filter(a => a.status === 'active' && usable.some(f => f.apps.includes(a.id)));
  if (!signApps.find(a => a.id === STATE.signupApp)) STATE.signupApp = signApps[0]?.id;
  const app = appById(STATE.signupApp);
  const form = usable.find(f => f.id === app.signupForm && f.apps.includes(app.id)) || usable.find(f => f.apps.includes(app.id)); STATE.signupForm = form.id;
  const provs = providersFor(app.id, form.audience, 'signup').filter(p => p.id !== 'email');
  v.innerHTML = `<div class="auth"><div class="auth-art">
      ${emo('rocket', 'float', '')}<span class="eyebrow mt16">CLIENT ONBOARDING</span>
      <h2>Join <span class="shim">${esc(app.name)}</span><br>and every tool<br>with one account.</h2>
      <p class="muted" style="max-width:440px;line-height:1.6">This form is built live from the <b>${esc(form.name)}</b> schema (v${form.version}). Change it in Admin Console → Sign-up forms and this page updates instantly.</p>
      <div class="flex mt24">${APPS.filter(a => a.status === 'active' && a.visible).slice(0, 9).map(a => appLogo(a, 'sm')).join('')}</div>
    </div>
    <div class="auth-side"><div class="auth-card wide">
      <div class="brand"><span class="tile">${shield(false)}</span><span><b>Samp<span class="shim">Guard</span></b><small>Create your account</small></span></div>
      <h1>Create your account</h1>
      <div class="muted mt4">for <b style="color:var(--text)">${esc(app.name)}</b> · ${esc(form.audience)} · ${form.approval === 'auto' ? 'instant access' : 'reviewed by our team'}</div>
      <div class="field"><label for="suApp">Signing up for</label><select id="suApp" class="inp">${signApps.map(a => `<option value="${a.id}" ${a.id === app.id ? 'selected' : ''}>${esc(a.name)} — ${esc(a.tagline)}</option>`).join('')}</select></div>
      ${socialFrom ? `<div class="alert ok">${ic('check')}<div>Details from <b>${esc(socialFrom)}</b> filled in and email verified. Complete the rest below.</div></div>` : provs.length ? `<div class="soc mt16">${provs.map(provBtn).join('')}</div><div class="or">or sign up with email</div>` : ''}
      <form id="suForm" novalidate><div class="fgrid">${renderFormFields(form, prefill)}</div>
        <div class="between mt24"><span class="muted" style="font-size:12.5px">${ic('shield', 'width:14px;vertical-align:-2px')} Passwords are hashed with Argon2id. Never emailed.</span><button class="btn btn-acc" id="suBtn">Create account ${ic('arrow')}</button></div>
      </form>
    </div></div></div>`;
  $('#suApp', v).onchange = e => { STATE.signupApp = e.target.value; renderSignup(readValues($('#suForm'), form)); };
  $$('[data-prov]', v).forEach(b => b.onclick = () => socialConsent(b.dataset.prov, 'signup', prof => renderSignup({ ...readValues($('#suForm'), form), ...prof }, PROVIDERS.find(p => p.id === b.dataset.prov).display)));
  const root = $('#suForm', v); wireConditional(root, form);
  root.onsubmit = async e => {
    e.preventDefault();
    const vals = readValues(root, form), errs = validate(form, vals);
    if (USERS.some(u => u.email === vals.email)) errs.email = 'An account with this email already exists — sign in instead.';
    showErrors(root, errs); if (Object.keys(errs).length) return toast('Please check the form', `${Object.keys(errs).length} field(s) need attention.`, 'hourglass');
    $('#suBtn').innerHTML = 'Creating…'; await mini('Creating your account…', 900);
    const custom = {}; Object.entries(vals).forEach(([k, val]) => { if (!['first_name', 'last_name', 'email', 'password', 'terms'].includes(k)) custom[k] = val; });
    const u = U(uid('u'), vals.first_name, vals.last_name, vals.email, form.id, app.id, form.approval === 'auto' ? 'active' : 'pending', custom, { password: vals.password, apps: form.approval === 'auto' ? [app.id] : [], created: now(), lastLogin: null, provider: socialFrom ? socialFrom.toLowerCase() : 'email' });
    USERS.unshift(u); STATE.firstLogin.add(u.id); audit('registration.submitted', `${fullName(u)} (${form.name})`);
    updateNavDot(); confetti();
    modal(`${form.approval === 'auto' ? 'You are in!' : 'Request received'}`, `<div class="welcome">${emo(form.approval === 'auto' ? 'party' : 'envelope', 'float')}<h2>${form.approval === 'auto' ? `Welcome, ${esc(u.first)}!` : `Thanks, ${esc(u.first)}!`}</h2>
      <p class="muted mt8">${form.approval === 'auto' ? `Your ${esc(app.name)} account is active. Sign in to open your Super Workspace.` : `Our team will review your request for <b>${esc(app.name)}</b> and email you within one business day.<br><br>In this demo, <b>you</b> are the team: approve it in Admin Console → Users.`}</p>
      <div class="alert info" style="text-align:left">${ic('info')}<div>Saved with <b>${Object.keys(custom).length}</b> profile fields from form v${form.version} — they now appear in the user table, filters, exports, the profile and the API.</div></div></div>`,
      [[form.approval === 'auto' ? 'Sign in now' : 'Open Admin Console', 'btn-acc', c => { c(); if (form.approval === 'auto') { STATE.signinApp = app.id; go('signin', u.email); } else { STATE.page = 'users'; STATE.usersTab = 'pending'; go('console'); } }]]);
  };
}
function socialConsent(pid, mode, done) {
  const p = PROVIDERS.find(x => x.id === pid);
  if (['phone', 'magic', 'saml', 'oidc'].includes(pid)) return altLogin(pid, done);
  const persona = { google: ['Ananya', 'Gupta', 'ananya.gupta@gmail.com'], microsoft: ['Rahul', 'Kapoor', 'rahul@contoso-research.com'], linkedin: ['Neha', 'Sharma', 'neha.sharma@insightco.in'], apple: ['Alex', 'Morgan', 'alex.m@icloud.com'], facebook: ['Sam', 'Wilson', 'sam.wilson@outlook.com'], github: ['Dev', 'Patel', 'dev@patel.dev'], x: ['Riya', 'Sen', 'riya@sen.in'] }[pid] || ['New', 'User', 'new.user@example.com'];
  modal(`Continue with ${esc(p.display)}`, `<div style="text-align:center"><div class="prov" style="justify-content:center;border:0;background:none"><span class="pl" style="width:64px;height:64px;border-radius:18px">${BRAND[pid] || BRAND.oidc}</span></div>
    <p class="muted">Demo of the ${esc(p.display)} consent screen. SampGuard receives:</p>
    <div class="glass mt16" style="padding:14px;text-align:left"><b>${persona[0]} ${persona[1]}</b><br><span class="muted">${persona[2]} · email verified</span></div>
    <p class="help mt12">Account linking rule: <b>${STATE.linking === 'verified-email' ? 'link to an existing account with the same verified email' : STATE.linking === 'ask' ? 'ask the user before linking' : 'always create a separate account'}</b> (Login methods → settings).</p></div>`,
    [['Cancel', 'btn-plain', c => c()], [`Continue as ${persona[0]}`, 'btn-acc', c => { c(); done({ first_name: persona[0], last_name: persona[1], email: persona[2] }, persona); }]]);
}
function altLogin(pid, done) {
  if (pid === 'phone') return modal('Sign in with phone', `<div class="field" style="margin-top:0"><label>Mobile number</label><input class="inp" id="ph" value="+91 98100 00000"></div><div id="otpBox" class="hidden"><div class="field"><label>6-digit code</label><input class="inp" id="otp" maxlength="6" placeholder="Demo code: 123456" inputmode="numeric"></div></div><p class="help mt8">Sent by SMS or WhatsApp (configurable). Codes expire after 5 minutes; 5 attempts max.</p>`,
    [['Send code', 'btn-acc', (c, w) => { if ($('#otpBox', w).classList.contains('hidden')) { $('#otpBox', w).classList.remove('hidden'); $('[data-a="0"]', w).textContent = 'Verify'; toast('Code sent', 'Demo code: 123456', 'phone'); return; } if ($('#otp', w).value !== '123456') return toast('Wrong code', 'Try 123456', 'prohibited'); c(); done({ phone: $('#ph', w).value }, ['Arjun', 'Nair', 'arjun@insightlabs.in']); }]]);
  if (pid === 'magic') return modal('Email me a magic link', `<div class="field" style="margin-top:0"><label>Email</label><input class="inp" id="ml" value="priya@acme-insights.com"></div><p class="help mt8">A single-use link valid for 15 minutes.</p>`,
    [['Send link', 'btn-acc', (c, w) => { const em = $('#ml', w).value; c(); modal('Check your inbox', `<div class="welcome">${emo('envelope', 'float')}<p class="mt8">We sent a sign-in link to <b>${esc(em)}</b>.</p></div>`, [['Open the link (demo)', 'btn-acc', c2 => { c2(); const u = USERS.find(x => x.email === em); done({ email: em }, u ? [u.first, u.last, u.email] : ['Guest', 'User', em]); }]]); }]]);
  return modal('Company single sign-on', `<div class="field" style="margin-top:0"><label>Work email</label><input class="inp" id="sso" value="lars@nordicpanels.se"></div><p class="help mt8">We find your company by email domain and send you to your company login (${pid === 'saml' ? 'SAML 2.0' : 'OIDC'}).</p>`,
    [['Continue', 'btn-acc', async (c, w) => { const em = $('#sso', w).value; c(); await mini('Redirecting to your company login…', 1000); const u = USERS.find(x => x.email === em); done({ email: em }, u ? [u.first, u.last, u.email] : ['Corp', 'User', em]); }]]);
}

/* ═══════════ SIGN IN ═══════════ */
function renderSignin(prefillEmail = '') {
  const v = $('#v-signin');
  const app = appById(STATE.signinApp);
  const cat = 'B2B';
  const provs = providersFor(app.id, cat, 'login').filter(p => p.id !== 'email');
  const emailOn = PROVIDERS.find(p => p.id === 'email').enabled;
  const [tg, te] = timeGreeting();
  v.innerHTML = `<div class="auth"><div class="auth-art">
      ${emo(te, 'float')}<span class="eyebrow mt16">${tg.toUpperCase()}</span>
      <h2>One login.<br><span class="shim">Every tool.</span></h2>
      <p class="muted" style="max-width:440px;line-height:1.6">${esc(app.name)} sent you here. SampGuard checks who you are and whether your company has access — then sends you straight back, signed in.</p>
      <div class="glass mt24" style="padding:16px;max-width:420px">${appLogo(app, 'lg')}<div class="mt8"><b>${esc(app.name)}</b><div class="muted" style="font-size:13px">${esc(app.tagline)}</div></div></div>
    </div>
    <div class="auth-side"><div class="auth-card">
      <div class="between"><div class="brand"><span class="tile">${shield(false)}</span><span><b>Samp<span class="shim">Guard</span></b><small>Secure sign-in</small></span></div>
        <select id="siApp" class="inp" style="width:auto;padding:6px 10px;font-size:12.5px" aria-label="Demo: app asking">${APPS.filter(a => a.status === 'active').map(a => `<option value="${a.id}" ${a.id === app.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      <h1>Sign in</h1><div class="muted mt4">to continue to <b style="color:var(--text)">${esc(app.name)}</b></div>
      ${provs.length ? `<div class="soc mt16">${provs.map(provBtn).join('')}</div>${emailOn ? '<div class="or">or use your email</div>' : ''}` : ''}
      ${emailOn ? `<form id="siForm" novalidate><div class="field"><label for="siEm">Work email</label><input class="inp" id="siEm" type="email" autocomplete="username" value="${esc(prefillEmail)}" placeholder="you@company.com"></div>
        <div class="field"><label for="siPw">Password</label><input class="inp" id="siPw" type="password" autocomplete="current-password" placeholder="••••••••••"></div><div id="siErr"></div>
        <button class="btn btn-acc mt16" style="width:100%">Sign in ${ic('arrow')}</button></form>` : '<div class="alert info">Email & password sign-in is switched off by an administrator.</div>'}
      <div class="between mt16"><button class="btn-plain" style="font-size:13px;font-weight:700" data-go="signup">New here? Create an account</button><span class="muted" style="font-size:12px">Forgot password?</span></div>
      <div class="glass mt16" style="padding:12px;font-size:12.5px"><b>Demo accounts</b> (click):<br>${USERS.filter(u => u.status === 'active' && u.password).slice(0, 4).map(u => `<button class="btn-plain" style="font-weight:700;color:var(--accText)" data-fill="${u.id}">${esc(u.email)}</button>`).join('<br>')}</div>
    </div></div></div>`;
  $('#siApp', v).onchange = e => { STATE.signinApp = e.target.value; renderSignin($('#siEm')?.value || ''); };
  $$('[data-fill]', v).forEach(b => b.onclick = () => { const u = userById(b.dataset.fill); $('#siEm').value = u.email; $('#siPw').value = u.password; });
  $$('[data-prov]', v).forEach(b => b.onclick = () => socialConsent(b.dataset.prov, 'login', (prof, persona) => {
    const u = USERS.find(x => x.email === persona[2]) || USERS.find(x => x.status === 'active' && x.provider === b.dataset.prov) || USERS[0];
    signedIn(u, PROVIDERS.find(p => p.id === b.dataset.prov).display);
  }));
  const f = $('#siForm', v); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault(); const em = $('#siEm').value.trim().toLowerCase(), pw = $('#siPw').value; await mini('Checking…', 700);
    const u = USERS.find(x => x.email === em);
    if (!u || u.password !== pw) { $('#siErr').innerHTML = `<div class="alert err">${ic('alert')}Incorrect email or password.</div>`; $('#siPw').classList.add('err'); if (u) recordLogin(u, app.id, 'Email & password', 'failure', 'Wrong password'); audit('login.failure', `${em || 'unknown'} → ${app.name}`, 'failure'); return; }
    if (u.status === 'pending') return ($('#siErr').innerHTML = `<div class="alert info">${ic('history')}Your account is waiting for approval. We'll email you when it's ready.</div>`);
    if (u.status !== 'active') return ($('#siErr').innerHTML = `<div class="alert err">${ic('ban')}This account is disabled. Contact your administrator.</div>`);
    signedIn(u, 'Email');
  };
}
async function signedIn(u, method) {
  STATE.session = { userId: u.id }; u.lastLogin = now(); recordLogin(u, STATE.signinApp, method, 'success'); audit('login.success', `${fullName(u)} → ${appById(STATE.signinApp)?.name} (${method})`);
  await mini('Signing you in…', 800); go('workspace'); setTimeout(() => welcome(u), 150);
}
function welcome(u) {
  const first = STATE.firstLogin.has(u.id); STATE.firstLogin.delete(u.id);
  const [tg, te] = timeGreeting();
  const vars = { timeGreeting: tg, firstName: u.first, company: u.custom.company || 'Sampledge', appCount: (u.apps || []).length, role: 'Client' };
  modal(' ', `<div class="welcome">${emo(first ? 'party' : 'wave', first ? 'float' : 'wave')}
    <h2>${esc(fill(first ? STATE.greetings.firstTitle : STATE.greetings.loginTitle, vars))}</h2>
    <p class="muted mt8" style="font-size:15.5px;line-height:1.6">${esc(fill(first ? STATE.greetings.firstBody : STATE.greetings.loginBody, vars))}</p>
    <div class="wstats"><div>${emo(te, '', '').replace('class="emo', 'style="width:34px;height:34px" class="emo')}<b>${tg.split(' ')[1]}</b><span>${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div><div><b data-count="${(u.apps || []).length}">0</b><span>apps ready</span></div><div><b>${u.lastLogin ? 'Secure' : 'New'}</b><span>session · 10-min tokens</span></div></div></div>`,
    [['Let’s go', 'btn-acc', c => c()]], { onOpen: w => countUp(w) });
  confetti();
}

/* ═══════════ SUPER WORKSPACE ═══════════ */
function renderWorkspace() {
  const v = $('#v-workspace'); const u = STATE.session && userById(STATE.session.userId);
  if (!u) {
    v.innerHTML = `<div class="ws-hero" style="padding-bottom:90px"><div class="ws-in" style="text-align:center;padding:50px 0">${emo('lock', 'float')}<h1 style="justify-content:center">Your Super Workspace</h1><p class="muted mt8">Sign in to see every Sampledge tool your company has access to.</p>
      <div class="cta" style="justify-content:center"><button class="btn btn-acc" id="wsQuick">${ic('play')}Quick demo: sign in as Priya</button><button class="btn btn-ghost" data-go="signin">${ic('lock')}Go to sign-in</button></div></div></div>`;
    $('#wsQuick').onclick = () => { STATE.signinApp = 'sampbidx'; signedIn(userById('u1'), 'Google'); };
    return;
  }
  const [tg, te] = timeGreeting();
  const form = formById(u.form);
  const mine = APPS.filter(a => a.status === 'active' && a.visible);
  const ok = mine.filter(a => (u.apps || []).includes(a.id)), locked = mine.filter(a => !(u.apps || []).includes(a.id));
  const profFields = FIELDS.filter(f => f.status === 'active' && f.surfaces.workspace && !['first_name', 'last_name', 'password', 'terms'].includes(f.key) && (u.custom[f.key] != null && u.custom[f.key] !== '' || form.items.some(i => i.key === f.key)));
  v.innerHTML = `<div class="ws-hero"><div class="ws-in">
      <div class="between"><div class="brand"><span class="tile">${shield()}</span><span><b>Super <span class="shim">Workspace</span></b><small>${esc(u.custom.company || 'Personal account')}</small></span></div>
        <div class="flex"><button class="btn btn-ghost btn-sm" id="profBtn">${ic('user')}My profile</button><button class="btn btn-ghost btn-sm" id="outBtn">${ic('logout')}Sign out</button><span class="applogo" style="background:linear-gradient(135deg,var(--acc),var(--deep));color:var(--onAcc);font-weight:800;font-family:var(--fh)">${esc(u.first[0] + u.last[0])}</span></div></div>
      <h1>${emo(te, 'float')} ${esc(tg)}, ${esc(u.first)} ${emo('wave', 'wave')}</h1>
      <p class="muted mt8" style="font-size:16px">${esc(fill(STATE.greetings.loginBody, { firstName: u.first, company: u.custom.company || 'Sampledge', appCount: ok.length, timeGreeting: tg }))}</p>
    </div></div>
    <div class="ws-body">
      <div class="grid g4" style="margin-bottom:18px">${[['rocket', ok.length, 'Apps you can open'], ['shield', 1, 'Active session'], ['chart', 26, 'Sign-ins this month'], ['star', profFields.filter(f => u.custom[f.key] != null && u.custom[f.key] !== '').length, 'Profile details']].map(k => `<div class="kpi">${emo(k[0], 'float')}<div class="v" data-count="${k[1]}">0</div><div class="l">${k[2]}</div></div>`).join('')}</div>
      <div class="tiles">${ok.map((a, i) => `<div class="tile" data-launch="${a.id}" style="animation-delay:${i * 25}ms" tabindex="0" role="button" aria-label="Open ${esc(a.name)}">${appLogo(a, 'lg')}<h3>${esc(a.name)}</h3><p>${esc(a.tagline)}</p><div class="flex mt12"><span class="badge b-ok">ready</span><span class="badge b-acc">SSO</span></div><span class="go">${ic('arrow')}</span></div>`).join('')}
        ${locked.map((a, i) => `<div class="tile locked" style="animation-delay:${(ok.length + i) * 25}ms">${appLogo(a, 'lg')}<h3>${esc(a.name)}</h3><p>${esc(a.tagline)}</p><div class="flex mt12"><span class="badge b-mute">not in your plan</span></div><button class="go" data-req="${a.id}" aria-label="Request access to ${esc(a.name)}">${ic('plus')}</button></div>`).join('')}</div>
      <div class="grid g2 mt24">
        <div class="card"><div class="between"><h3>${ic('user', 'vertical-align:-3px')} Profile</h3><span class="muted" style="font-size:12px">from form “${esc(form.name)}” v${form.version}</span></div>
          <div class="grid g2 mt16" style="gap:10px">${profFields.map(f => { const val = f.key === 'email' ? u.email : u.custom[f.key]; return `<div class="glass" style="padding:10px 12px"><div class="muted" style="font-size:11.5px;font-weight:700">${esc(f.label)}</div><div style="font-weight:700;margin-top:2px">${val == null || val === '' || (Array.isArray(val) && !val.length) ? '<span class="muted">—</span>' : esc(Array.isArray(val) ? val.join(', ') : val === true ? 'Yes' : val === false ? 'No' : val)}</div></div>`; }).join('')}</div>
          <button class="btn btn-ghost btn-sm mt16" id="profBtn2">${ic('edit')}Edit profile</button></div>
        <div class="card"><h3>${ic('shield', 'vertical-align:-3px')} Account & security</h3>
          <div class="grid mt16" style="gap:10px;font-size:14px">${[['key', 'Signed in with', u.provider === 'email' ? 'Email & password' : (PROVIDERS.find(p => p.id === u.provider)?.display || u.provider)], ['lock', 'Password', u.password ? 'Set · Argon2id' : '—'], ['shield', '2-step verification', 'Optional · recommended'], ['bell', 'Last sign-in', ago(u.lastLogin)]].map(r => `<div class="between glass" style="padding:10px 12px"><span class="flex">${ic(r[0])}${r[1]}</span><b>${esc(r[2])}</b></div>`).join('')}</div></div>
      </div>
    </div>`;
  $$('.tile', v).forEach(t => !t.classList.contains('locked') && tilt(t));
  countUp(v);
  $$('[data-launch]', v).forEach(t => t.onclick = async () => { const a = appById(t.dataset.launch); recordLogin(u, a.id, 'SSO (existing session)', 'success'); audit('login.success', `${fullName(u)} → ${a.name} (SSO)`); await mini(`Opening ${a.name} — no password needed (SSO)…`, 1100); toast(`${a.name} opened`, 'Signed in automatically with your SampGuard session.', 'rocket'); });
  $$('[data-req]', v).forEach(b => b.onclick = () => toast('Access requested', `Your administrator will be asked to add ${appById(b.dataset.req).name}.`, 'envelope'));
  $('#outBtn').onclick = () => { STATE.session = null; audit('session.ended', fullName(u)); renderWorkspace(); toast('Signed out everywhere', 'See you soon!', 'wave'); };
  const edit = () => {
    const pf = { ...form, items: form.items.filter(i => { const f = fieldByKey(i.key); return f && f.surfaces.profile && !['email', 'password', 'terms'].includes(i.key); }) };
    modal('Edit profile', `<form id="pfForm" class="fgrid" novalidate>${renderFormFields(pf, { first_name: u.first, last_name: u.last, ...u.custom })}</form><p class="help mt12">Fields come from the Field library — add one there and it appears here.</p>`,
      [['Cancel', 'btn-plain', c => c()], ['Save', 'btn-acc', (c, w) => { const root = $('#pfForm', w); const vals = readValues(root, pf); const errs = validate(pf, vals); showErrors(root, errs); if (Object.keys(errs).length) return; u.first = vals.first_name || u.first; u.last = vals.last_name || u.last; Object.entries(vals).forEach(([k, val]) => { if (!['first_name', 'last_name'].includes(k)) u.custom[k] = val; }); audit('profile.updated', fullName(u)); c(); renderWorkspace(); toast('Profile saved', 'Updated everywhere — console, exports and API.', 'check'); }]],
      { wide: true, onOpen: w => wireConditional($('#pfForm', w), pf) });
  };
  $('#profBtn').onclick = edit; $('#profBtn2').onclick = edit;
}
