// --- BOXING BETTING LEDGER (สมุดบัญชีเล่นมวย) CORE LOGIC ---

// Small settings live beside the ledger; losing one must never break the app.
function readSetting(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function writeSetting(key, value) {
  try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
}

// --- 1. Sound Generator (Subtle, Clean UI Chimes via Web Audio API) ---
class CleanSoundManager {
  constructor() {
    this.ctx = null;
    this.enabled = readSetting('SOUND_ENABLED') !== 'false';
  }

  init() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
  }

  toggle() {
    this.init();
    this.enabled = !this.enabled;
    writeSetting('SOUND_ENABLED', String(this.enabled));
    return this.enabled;
  }

  playClick() {
    if (!this.enabled) return;
    this.init();
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1000, this.ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(300, this.ctx.currentTime + 0.05);
    
    gain.gain.setValueAtTime(0.04, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.05);
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    osc.stop(this.ctx.currentTime + 0.05);
  }

  playSaveChime() {
    if (!this.enabled) return;
    this.init();
    const now = this.ctx.currentTime;
    
    // Smooth double bell chime
    const freqs = [880, 1109.73]; // A5 and C#6 (Clean Major third)
    freqs.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      
      gain.gain.setValueAtTime(0.08, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.3);
      
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.4);
    });
  }

  playDeleteSwoosh() {
    if (!this.enabled) return;
    this.init();
    const now = this.ctx.currentTime;
    
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(250, now);
    osc.frequency.linearRampToValueAtTime(80, now + 0.12);
    
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    
    osc.start();
    osc.stop(now + 0.15);
  }
}

const sounds = new CleanSoundManager();

// --- 2. State Management & Seed Data ---
let ledgerState = {
  activeTab: 'dashboard',
  channels: [],       // 13 channels [{id: 1..13, name: "..."}]
  transactions: [],   // [{id, date, channelId, gross, commType, commVal, net, isTransferred, u}]
  deleted: {},        // { recordKey: when } so a deletion also reaches the other devices
  summaryRange: 'daily' // daily, weekly, monthly
};

let ledgerDisplayLimit = 30; // Max transactions visible initially in Daily Ledger (Pagination limit)

// Seed initial channels & entries
function seedInitialBettingData() {
  // 13 default channels
  ledgerState.channels = [];
  const defaultNames = [
    'ช่องทางมวย 1 (สายด่วน)',
    'ช่องทางมวย 2 (สายเฮียเล้ง)',
    'ช่องทางมวย 3 (เว็บมวยไทย A)',
    'ช่องทางมวย 4 (ตู้น้ำมวยสด)',
    'ช่องทางมวย 5 (สายเสี่ยดำ)',
    'ช่องทางมวย 6 (เว็บแทงมวย B)',
    'ช่องทางมวย 7 (โต๊ะมวยเขากิเลน)',
    'ช่องทางมวย 8 (สายพี่รุ่ง)',
    'ช่องทางมวย 9 (เว็บมวยไทย C)',
    'ช่องทางมวย 10 (สายเฮียแดง)',
    'ช่องทางมวย 11 (สายเพชรยินดี)',
    'ช่องทางมวย 12 (สายลุมพินี)',
    'ช่องทางมวย 13 (สายราชดำเนิน)'
  ];
  
  for (let i = 1; i <= 13; i++) {
    ledgerState.channels.push({
      id: i,
      name: defaultNames[i - 1] || `ช่องทางมวย ${i}`,
      defaultComm: 5
    });
  }

  // A new ledger starts empty: sample amounts would be mistaken for real money.
  ledgerState.transactions = [];
  savedRecords = indexRecords(ledgerState); // defaults are not the person's changes
}

// Storage Helpers
const STORAGE_KEY = 'BOXING_BET_LEDGER_STATE';
const PREVIOUS_KEY = 'BOXING_BET_LEDGER_PREV';       // copy taken before import / clear, for "กู้คืน"
const UNREADABLE_KEY = 'BOXING_BET_LEDGER_UNREADABLE'; // raw text kept when saved data cannot be parsed

// Backup text: the ledger itself, without the sync bookkeeping
function ledgerBackup() {
  const plain = ({ u, ...record }) => record;
  return JSON.stringify({ channels: ledgerState.channels.map(plain), transactions: ledgerState.transactions.map(plain) });
}

// Writes the ledger to this phone as it is.
function writeLedger() {
  const { channels, transactions, deleted } = ledgerState;
  const ok = writeSetting(STORAGE_KEY, JSON.stringify({ channels, transactions, deleted }));
  if (!ok) alert('⚠️ บันทึกลงเครื่องไม่สำเร็จ พื้นที่เก็บข้อมูลอาจเต็ม\nกรุณากดสำรองข้อมูลทันที ก่อนปิดแอป');
  return ok;
}

// Saves whatever the person just changed, and marks exactly those records as newer.
function saveToStorage() {
  savedRecords = stampChanges(ledgerState, savedRecords, Date.now());
  const ok = writeLedger();
  if (cloud) cloud.changed();
  return ok;
}

// --- Change tracking for cloud sync ---
// Each channel ("c:3") and entry ("t:t-1700…") is one record with `u` = when it last changed.
let savedRecords = new Map(); // key -> { content, u } at the last save
let cloud = null;             // cloud.js once loaded

function eachRecord(state, visit) {
  state.channels.forEach(ch => visit(`c:${ch.id}`, ch));
  state.transactions.forEach(t => visit(`t:${t.id}`, t));
}

function recordContent(record) {
  return JSON.stringify(record, Object.keys(record).filter(k => k !== 'u').sort());
}

function indexRecords(state) {
  const index = new Map();
  eachRecord(state, (key, r) => index.set(key, { content: recordContent(r), u: r.u || 0 }));
  return index;
}

// Compares with the last save instead of trusting every button to report its own change.
function stampChanges(state, previous, now) {
  const index = new Map();
  eachRecord(state, (key, r) => {
    const content = recordContent(r), before = previous.get(key);
    if (!before || before.content !== content) {
      r.u = Math.max(now, (r.u || 0) + 1, ((before && before.u) || 0) + 1, (state.deleted[key] || 0) + 1);
      delete state.deleted[key];
    }
    index.set(key, { content, u: r.u || 0 });
  });
  for (const [key, before] of previous) {
    if (!index.has(key)) state.deleted[key] = Math.max(now, before.u + 1);
  }
  return index;
}

// Everything this device knows: key -> { u, v: record } or { u, x: 1 } when deleted
function localRecords(state = ledgerState) {
  const records = new Map();
  for (const [key, u] of Object.entries(state.deleted)) records.set(key, { u, x: 1 });
  const untouched = !state.transactions.length; // a new device's default channel names must not reach the cloud
  eachRecord(state, (key, { u, ...v }) => { if (u || !untouched) records.set(key, { u: u || 0, v }); });
  return records;
}

// Newer wins on each record. Records from before sync existed have u 0, so the cloud's copy wins over them.
function reconcile(local, remote) {
  const pull = [], push = [];
  for (const [key, r] of remote) {
    const l = local.get(key);
    if (!l || r.u > l.u || (r.u === l.u && recordContent(r.v || {}) !== recordContent(l.v || {}))) {
      if (l || !r.x) pull.push([key, r]); // a deletion of something never seen here needs nothing
    }
  }
  for (const [key, l] of local) {
    const r = remote.get(key);
    if (r ? l.u > r.u : !l.x) push.push([key, { ...l, u: Math.max(l.u, 1) }]);
  }
  return { pull, push };
}

// Puts records from the cloud into the ledger, keeping their own time stamps.
function applyRecords(state, pulls) {
  const channels = new Map(state.channels.map(c => [`c:${c.id}`, c]));
  const entries = new Map(state.transactions.map(t => [`t:${t.id}`, t]));
  for (const [key, r] of pulls) {
    const list = key.startsWith('c:') ? channels : entries;
    if (r.x) { list.delete(key); state.deleted[key] = r.u; }
    else { list.set(key, { ...r.v, u: r.u }); delete state.deleted[key]; }
  }
  state.channels = [...channels.values()].sort((a, b) => a.id - b.id);
  state.transactions = [...entries.values()];
}

function normalizeTransactions(transactions) {
  return transactions.map(t => {
    if (t.commType === undefined) {
      t.commType = 'pct';
      t.commVal = t.commPct !== undefined ? t.commPct : 5;
    }
    return t;
  });
}

// Returns false when saved data exists but cannot be read (the raw text is kept, not overwritten).
function loadFromStorage() {
  const data = readSetting(STORAGE_KEY);
  if (!data) {
    seedInitialBettingData();
    return true;
  }
  try {
    const parsed = JSON.parse(data);
    ledgerState.channels = parsed.channels || [];
    ledgerState.transactions = normalizeTransactions(parsed.transactions || []);
    ledgerState.deleted = parsed.deleted || {};

    // Safety check: Ensure we have exactly 13 channels
    while (ledgerState.channels.length < 13) {
      const nextId = ledgerState.channels.length + 1;
      ledgerState.channels.push({ id: nextId, name: `ช่องทางมวย ${nextId}`, defaultComm: 5 });
    }
    ledgerState.channels.forEach(ch => {
      if (ch.defaultComm === undefined) ch.defaultComm = 5;
    });
    savedRecords = indexRecords(ledgerState);
    return true;
  } catch (e) {
    console.error('Saved ledger could not be read; keeping the raw copy.', e);
    writeSetting(UNREADABLE_KEY, data);
    ledgerState.deleted = {};
    seedInitialBettingData();
    return false;
  }
}

// Keep the ledger as it is now, so an import or a clear can be reversed later.
function keepPreviousCopy(reason) {
  return writeSetting(PREVIOUS_KEY, JSON.stringify({
    at: Date.now(), reason, channels: ledgerState.channels, transactions: ledgerState.transactions
  }));
}

function readPreviousCopy() {
  try {
    const copy = JSON.parse(readSetting(PREVIOUS_KEY));
    return copy && Array.isArray(copy.channels) && Array.isArray(copy.transactions) ? copy : null;
  } catch (e) { return null; }
}

// Swap the ledger with the kept copy (restoring twice returns to where you were).
function restorePreviousCopy() {
  const copy = readPreviousCopy();
  if (!copy) return null;
  keepPreviousCopy('ก่อนกู้คืน');
  ledgerState.channels = copy.channels;
  ledgerState.transactions = normalizeTransactions(copy.transactions);
  saveToStorage();
  return copy;
}

// --- Backup reminder: the ledger exists only on this phone ---
const BACKUP_REMIND_DAYS = 7;
const DAY_MS = 86400000;

// null = nothing to remind; otherwise { days } since the last backup (days: null = never)
function backupReminder(now = Date.now()) {
  if (ledgerState.transactions.length < 5 || readSetting('CLOUD_ON')) return null;
  if (now < Number(readSetting('BACKUP_SNOOZE_UNTIL') || 0)) return null;
  const last = Number(readSetting('LAST_BACKUP_AT') || 0);
  if (!last) return { days: null };
  const days = Math.floor((now - last) / DAY_MS);
  return days >= BACKUP_REMIND_DAYS ? { days } : null;
}

// --- 3. UI Helpers ---
function formatBaht(value) {
  const isNeg = value < 0;
  const absVal = Math.floor(Math.abs(value));
  return `${isNeg ? '-' : ''}฿${absVal.toLocaleString('th-TH')}`;
}

// Plain amount with separators, at most satang precision, never "-0".
function formatNum(value) {
  const rounded = Math.round(value * 100) / 100 || 0;
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function signedNum(value) {
  return (value > 0 ? '+' : '') + formatNum(value);
}

function thaiDate(dateStr, options = { weekday: 'short', day: 'numeric', month: 'short', year: '2-digit' }) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('th-TH', options);
}

let toastTimer = null;
// action (optional): { label, run } shows a button, e.g. undo, and keeps the toast longer.
function showToast(message, action) {
  const toast = document.getElementById('toast-banner');
  const button = document.getElementById('toast-action');
  document.getElementById('toast-banner-text').textContent = message;
  button.style.display = action ? 'inline-block' : 'none';
  button.textContent = action ? action.label : '';
  button.onclick = action ? () => { toast.classList.remove('show'); action.run(); } : null;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), action ? 7000 : 2200);
}

// --- 4. Main Calculations & Aggregators ---

// The only commission formula in the app: every screen and form goes through it.
// Commission applies to winnings only; a flat amount never exceeds the winnings.
function calcCommission(gross, commType, commVal) {
  if (!(gross > 0)) return 0;
  const raw = commType === 'flat' ? Math.min(commVal, gross) : gross * (commVal / 100);
  return Math.round(raw * 100) / 100;
}

// Falls back for legacy records that only ever had commPct.
function getTxCommission(t) {
  return calcCommission(t.gross, t.commType || 'pct', t.commVal !== undefined ? t.commVal : (t.commPct || 0));
}

// Money still to come in and money still to go out are different debts:
// netting them would show 0 while both transfers are outstanding.
function splitPending(transactions) {
  let receivable = 0, payable = 0, count = 0;
  for (const t of transactions) {
    if (t.isTransferred) continue;
    count++;
    if (t.net >= 0) receivable += t.net; else payable -= t.net;
  }
  return { receivable, payable, count };
}

function pendingText(split) {
  const parts = [];
  if (split.receivable > 0) parts.push(`รอรับ ${formatNum(split.receivable)}`);
  if (split.payable > 0) parts.push(`ต้องจ่าย ${formatNum(split.payable)}`);
  return parts.join(' · ');
}

// Net result of today, this Mon-Sun week and this month.
function currentPeriodTotals(today = localDateString()) {
  const week = getWeekInfo(today).key, month = today.slice(0, 7);
  const totals = { today: 0, week: 0, month: 0, todayCount: 0, weekCount: 0, monthCount: 0 };
  for (const t of ledgerState.transactions) {
    if (t.date === today) { totals.today += t.net; totals.todayCount++; }
    if (getWeekInfo(t.date).key === week) { totals.week += t.net; totals.weekCount++; }
    if (t.date.slice(0, 7) === month) { totals.month += t.net; totals.monthCount++; }
  }
  return totals;
}

// "12,500" / "฿500" / "-3000" -> number, NaN when it is not an amount
function parseAmount(text) {
  const clean = String(text).replace(/[,\s฿]/g, '').replace(/^[−–]/, '-');
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(clean) ? Number(clean) : NaN;
}

function calculateBetFinancials() {
  let totalNet = 0;       // Net Win/Loss (after commission on profits)
  let totalComm = 0;      // Total commission deducted
  let totalSettled = 0;   // Net amount already transferred (IsTransferred = true)
  let totalPending = 0;   // Net amount not yet transferred (IsTransferred = false)
  let countSettled = 0;   // Number of settled entries
  let countPending = 0;   // Number of pending entries

  ledgerState.transactions.forEach(t => {
    totalNet += t.net;
    totalComm += getTxCommission(t);

    if (t.isTransferred) {
      totalSettled += t.net;
      countSettled++;
    } else {
      totalPending += t.net;
      countPending++;
    }
  });

  return {
    totalNet,
    totalComm,
    totalSettled,
    totalPending,
    countSettled,
    countPending
  };
}

// Zero-pad helper for building ISO-style sort keys
function pad2(n) { return String(n).padStart(2, '0'); }

function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// --- Overdue transfer alerts (ค้างโอนเกิน 48 ชม.) ---
const PENDING_ALERT_HOURS = 48;          // change this number to adjust the alert threshold
const NOTIFY_COOLDOWN_MS = 12 * 3600000; // re-notify at most every 12h unless a new overdue item appears

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

// An entry only stores a date (no time), so its "pending clock" starts at 00:00 local time of that date.
function pendingSinceMs(t) {
  const [y, m, d] = String(t.date).split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

// Not-yet-transferred entries that have waited >= PENDING_ALERT_HOURS, oldest first.
function getOverduePending(now = Date.now()) {
  const limitMs = PENDING_ALERT_HOURS * 3600000;
  return ledgerState.transactions
    .filter(t => !t.isTransferred && now - pendingSinceMs(t) >= limitMs)
    .map(t => {
      const ch = ledgerState.channels.find(c => c.id === t.channelId);
      return {
        tx: t,
        channelName: ch ? ch.name : `ช่องทาง ${t.channelId}`,
        ageHours: Math.floor((now - pendingSinceMs(t)) / 3600000)
      };
    })
    .sort((a, b) => b.ageHours - a.ageHours);
}

function formatAge(hours) {
  return hours >= 48 ? `${Math.floor(hours / 24)} วัน` : `${hours} ชม.`;
}

// Returns { key, label } for the Mon-Sun calendar week containing dateStr.
// `key` is a stable "YYYY-MM-DD" (the Monday, in the underlying Gregorian
// calendar) so weeks always sort correctly even across month/year boundaries.
// `label` is the Thai-formatted display range.
function getWeekInfo(dateStr) {
  const base = new Date(dateStr);
  const day = base.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;

  const monday = new Date(base);
  monday.setDate(base.getDate() + mondayOffset);

  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const key = `${monday.getFullYear()}-${pad2(monday.getMonth() + 1)}-${pad2(monday.getDate())}`;
  const label = `${monday.toLocaleDateString('th-TH', {day:'numeric', month:'short'})} - ${sunday.toLocaleDateString('th-TH', {day:'numeric', month:'short', year:'numeric'})}`;

  return { key, label };
}

// Returns { key, label } for the calendar month containing dateStr.
// `key` is "YYYY-MM" (Gregorian) for correct chronological sorting.
function getMonthInfo(dateStr) {
  const d = new Date(dateStr);
  const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  const label = d.toLocaleDateString('th-TH', {month: 'long', year: 'numeric'});
  return { key, label };
}

// Validate a backup completely before replacing any saved records.
function validateBackup(data) {
  if (!data || !Array.isArray(data.channels) || !Array.isArray(data.transactions)) {
    throw new Error('Invalid backup structure');
  }
  const ids = new Set();
  for (const channel of data.channels) {
    if (!channel || !Number.isInteger(channel.id) || channel.id < 1 ||
        typeof channel.name !== 'string' || ids.has(channel.id)) {
      throw new Error('Invalid channel');
    }
    ids.add(channel.id);
  }
  if (ids.size !== 13 || [...ids].some(id => id > 13)) throw new Error('Expected 13 channels');
  const txIds = new Set();
  for (const tx of data.transactions) {
    if (!tx || typeof tx.id !== 'string' || !tx.id || txIds.has(tx.id) ||
        !ids.has(tx.channelId) || !Number.isFinite(tx.gross) ||
        !Number.isFinite(tx.net) || typeof tx.isTransferred !== 'boolean' ||
        typeof tx.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
      throw new Error('Invalid transaction');
    }
    const date = new Date(tx.date + 'T12:00:00');
    if (Number.isNaN(date.getTime()) || localDateString(date) !== tx.date) throw new Error('Invalid date');
    const type = tx.commType ?? 'pct';
    const value = tx.commVal ?? tx.commPct ?? 5;
    if (!['pct', 'flat'].includes(type) || !Number.isFinite(value) || value < 0 ||
        (type === 'pct' && value > 100)) throw new Error('Invalid commission');
    txIds.add(tx.id);
  }
  return data;
}

// --- 5. DOM Renderers ---

// A. Render Dashboard Widgets & Visual Column Chart
function renderDashboard() {
  const stats = calculateBetFinancials();
  
  document.getElementById('total-net-balance').innerText = formatBaht(stats.totalNet);
  document.getElementById('total-comm-deducted').innerText = formatBaht(stats.totalComm);
  document.getElementById('total-settled-balance').innerText = formatBaht(stats.totalSettled);
  
  const pending = splitPending(ledgerState.transactions);
  document.getElementById('total-receivable').textContent = formatNum(pending.receivable);
  document.getElementById('total-payable').textContent = formatNum(pending.payable);

  // Update dynamic description texts with item counts
  document.getElementById('balance-desc').textContent = `จากทั้งหมด ${ledgerState.transactions.length} รายการ`;
  document.getElementById('settled-desc').textContent = `โอนแล้ว ${stats.countSettled} รายการ`;
  document.getElementById('pending-desc').textContent = pending.count ? `ค้างอยู่ ${pending.count} รายการ` : 'ไม่มียอดค้าง';

  const totals = currentPeriodTotals();
  for (const key of ['today', 'week', 'month']) {
    const el = document.getElementById(`period-${key}`);
    const count = totals[`${key}Count`];
    el.textContent = count ? signedNum(totals[key]) : '—';
    el.className = `period-val ${!count || totals[key] === 0 ? '' : totals[key] > 0 ? 'text-profit' : 'text-loss'}`;
    document.getElementById(`period-${key}-count`).textContent = `${count} รายการ`;
  }

  renderBackupReminder();

  // Render recent 8 active days column bars
  renderDailyChart();

  // Refresh overdue-transfer alerts (header badge, dashboard banner, panel, app icon badge)
  renderOverdueAlerts();
}

function renderBackupReminder() {
  const last = Number(readSetting('LAST_BACKUP_AT') || 0);
  const note = document.getElementById('last-backup-note');
  if (note) {
    note.textContent = last
      ? `สำรองล่าสุด ${new Date(last).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}`
      : 'ยังไม่เคยสำรองข้อมูล';
  }
  const restoreBtn = document.getElementById('btn-restore-previous');
  const previous = readPreviousCopy();
  if (restoreBtn) {
    restoreBtn.style.display = previous ? 'flex' : 'none';
    if (previous) restoreBtn.textContent = `↩️ กู้คืนข้อมูลชุดก่อนหน้า (${previous.transactions.length} รายการ)`;
  }
  const banner = document.getElementById('backup-banner');
  const reminder = backupReminder();
  banner.style.display = reminder ? 'flex' : 'none';
  if (reminder) {
    document.getElementById('backup-banner-title').textContent =
      reminder.days === null ? 'ยังไม่เคยสำรองข้อมูล' : `ไม่ได้สำรองข้อมูลมา ${reminder.days} วัน`;
  }
}

// Everything that shows money, redrawn together so no tab is left with old numbers.
function refreshAll() {
  renderDashboard();
  renderLedgerTable();
  renderChannels();
  renderPeriodSummaries();
}

// --- Overdue alert UI ---
function renderOverdueAlerts() {
  const overdue = getOverduePending();
  const count = overdue.length;

  const badge = document.getElementById('alert-badge');
  const btn = document.getElementById('btn-alerts');
  if (badge) {
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.style.display = count > 0 ? 'flex' : 'none';
  }
  if (btn) btn.classList.toggle('has-alerts', count > 0);

  const banner = document.getElementById('overdue-banner');
  if (banner) {
    if (count > 0) {
      banner.innerHTML = `
        <span class="overdue-banner-icon">⏰</span>
        <div class="overdue-banner-text">
          <strong>ค้างโอนเกิน ${PENDING_ALERT_HOURS} ชม. ${count} รายการ</strong>
          <span>${pendingText(splitPending(overdue.map(o => o.tx)))} · เก่าสุด ${formatAge(overdue[0].ageHours)}</span>
        </div>
        <span class="overdue-banner-cta">ดูรายการ ›</span>`;
      banner.style.display = 'flex';
    } else {
      banner.style.display = 'none';
    }
  }

  renderAlertPanel(overdue);

  // Home-screen icon badge (iOS 16.4+ installed PWA / desktop Chrome)
  try {
    if (typeof navigator !== 'undefined' && 'setAppBadge' in navigator) {
      if (count > 0) navigator.setAppBadge(count).catch(() => {});
      else navigator.clearAppBadge().catch(() => {});
    }
  } catch (e) { /* badge is a nice-to-have */ }

  return overdue;
}

function renderAlertPanel(overdue) {
  const list = document.getElementById('alert-panel-list');
  if (!list) return;

  if (overdue.length === 0) {
    list.innerHTML = `<div class="alert-empty">✅ ไม่มียอดค้างโอนเกิน ${PENDING_ALERT_HOURS} ชม.<br>เคลียร์ครบแล้ว</div>`;
  } else {
    list.innerHTML = overdue.map(({ tx, channelName, ageHours }) => {
      const [y, m, d] = String(tx.date).split('-').map(Number);
      const dateLabel = new Date(y, m - 1, d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
      const amtClass = tx.net >= 0 ? 'text-profit' : 'text-loss';
      return `
        <div class="alert-row">
          <div class="alert-row-main">
            <div class="alert-row-title">${escapeHtml(channelName)}</div>
            <div class="alert-row-meta">${tx.net >= 0 ? 'รอรับ' : 'ต้องจ่าย'} · ${dateLabel} · ค้าง ${formatAge(ageHours)}</div>
          </div>
          <div class="alert-row-amt ${amtClass}">${signedNum(tx.net)}</div>
          <button class="alert-row-done" data-id="${escapeHtml(tx.id)}">โอนแล้ว</button>
        </div>`;
    }).join('');
  }

  const status = document.getElementById('alert-notify-status');
  const enableBtn = document.getElementById('btn-enable-notify');
  if (!status || !enableBtn) return;

  enableBtn.style.display = 'none';
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) {
    status.textContent = 'เบราว์เซอร์นี้ไม่รองรับแจ้งเตือนระบบ (บน iPhone ต้องเพิ่มแอปไปหน้าจอโฮมก่อน)';
  } else if (Notification.permission === 'granted') {
    status.textContent = '🔔 แจ้งเตือนระบบเปิดอยู่ — จะเตือนเมื่อเปิดแอป และระหว่างที่แอปเปิดอยู่';
  } else if (Notification.permission === 'denied') {
    status.textContent = '🔕 แจ้งเตือนถูกบล็อก — ไปที่ ตั้งค่า › การแจ้งเตือน › บัญชีมวย เพื่อเปิด';
  } else {
    status.textContent = 'เปิดแจ้งเตือนระบบเพื่อให้เด้งเตือนบนหน้าจอ';
    enableBtn.style.display = 'inline-flex';
  }
}

function openAlertPanel() {
  const overlay = document.getElementById('alert-panel-overlay');
  if (!overlay) return;
  renderAlertPanel(getOverduePending());
  overlay.style.display = 'flex';
}

function closeAlertPanel() {
  const overlay = document.getElementById('alert-panel-overlay');
  if (overlay) overlay.style.display = 'none';
}

// System notification (lock-screen / notification centre). Only fires while the app is open
// or being opened — there is no server in this app to push while it is closed.
async function checkOverdueNotifications() {
  const overdue = getOverduePending();
  if (overdue.length === 0) return;
  if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) return;
  if (Notification.permission !== 'granted') return;

  let seen = [], last = 0;
  try {
    seen = JSON.parse(localStorage.getItem('OVERDUE_NOTIFIED_IDS') || '[]');
    last = Number(localStorage.getItem('OVERDUE_NOTIFIED_AT') || 0);
  } catch (e) { /* ignore corrupt values */ }

  const hasNew = overdue.some(o => !seen.includes(o.tx.id));
  if (!hasNew && Date.now() - last < NOTIFY_COOLDOWN_MS) return;

  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(`⏰ ค้างโอนเกิน ${PENDING_ALERT_HOURS} ชม.`, {
      body: `${overdue.length} รายการ · เก่าสุดค้าง ${formatAge(overdue[0].ageHours)} · แตะเพื่อเปิดดู`,
      tag: 'overdue-pending',
      renotify: true,
      icon: 'assets/icon-192.png',
      badge: 'assets/icon-192.png'
    });
    localStorage.setItem('OVERDUE_NOTIFIED_IDS', JSON.stringify(overdue.map(o => o.tx.id)));
    localStorage.setItem('OVERDUE_NOTIFIED_AT', String(Date.now()));
  } catch (e) {
    console.log('Overdue notification failed', e);
  }
}

// B. Render simple dynamic columns chart
function renderDailyChart() {
  const chartContainer = document.getElementById('dashboard-bars-chart');
  chartContainer.innerHTML = '';

  // Group transactions by date
  const dayTotals = {};
  ledgerState.transactions.forEach(t => {
    if (!dayTotals[t.date]) dayTotals[t.date] = 0;
    dayTotals[t.date] += t.net;
  });

  // Sort dates ascending, take latest 8
  const sortedDates = Object.keys(dayTotals).sort((a,b) => new Date(a) - new Date(b)).slice(-8);

  if (sortedDates.length === 0) {
    chartContainer.innerHTML = `<p style="color:var(--muted); text-align:center; padding: 40px; width: 100%;">ไม่มีข้อมูลรายการธุรกรรมเพื่อสร้างกราฟ</p>`;
    return;
  }

  const maxVal = Math.max(...sortedDates.map(d => Math.abs(dayTotals[d])), 1000);

  sortedDates.forEach(dateStr => {
    const net = dayTotals[dateStr];
    const isProfit = net >= 0;
    const absVal = Math.abs(net);
    const heightPercent = Math.min((absVal / maxVal) * 85, 85);

    // Format date string for label (e.g. 14 มิ.ย.)
    const dateObj = new Date(dateStr);
    const label = dateObj.toLocaleDateString('th-TH', {day: 'numeric', month: 'short'});

    const col = document.createElement('div');
    col.className = 'column-col';
    col.innerHTML = `
      <div class="column-fill ${isProfit ? 'profit' : 'loss'}" style="height: ${heightPercent}%">
        <span class="column-val">${signedNum(net)}</span>
      </div>
      <span class="column-label">${label}</span>
    `;
    chartContainer.appendChild(col);
  });
}

// When an entry was recorded, from its id ("t-<ms>"); 0 for ids from elsewhere
function entryTime(id) {
  const stamp = /^t-(\d{13})$/.exec(id);
  return stamp ? Number(stamp[1]) : 0;
}

// C. Render Daily Ledger Table (Optimized with DocumentFragment and Pagination)
function renderLedgerTable() {
  const tbody = document.getElementById('ledger-table-rows');
  tbody.innerHTML = '';
  
  const mobileContainer = document.getElementById('ledger-mobile-cards');
  if (mobileContainer) mobileContainer.innerHTML = '';

  const filterChannel = document.getElementById('filter-ledger-channel').value;
  const filterStatus = document.getElementById('filter-ledger-status').value;
  const filterDate = document.getElementById('filter-ledger-date').value;

  // Filter list
  const filtered = ledgerState.transactions.filter(t => {
    const matchesChannel = filterChannel === 'all' || t.channelId === parseInt(filterChannel);
    const matchesStatus = filterStatus === 'all' || 
      (filterStatus === 'transferred' && t.isTransferred) || 
      (filterStatus === 'pending' && !t.isTransferred);
    const matchesDate = !filterDate || t.date === filterDate;
    
    return matchesChannel && matchesStatus && matchesDate;
  });

  // Newest day first; within a day, the latest recorded first
  const order = new Map(ledgerState.transactions.map((t, i) => [t.id, i]));
  filtered.sort((a, b) => b.date.localeCompare(a.date) || entryTime(b.id) - entryTime(a.id) || order.get(b.id) - order.get(a.id));

  renderLedgerTotals(filtered, filterChannel !== 'all' || filterStatus !== 'all' || !!filterDate);

  const totalFiltered = filtered.length;
  const loadMoreContainer = document.getElementById('ledger-load-more-container');

  const emptyText = ledgerState.transactions.length ? 'ไม่มีรายการตรงกับตัวกรองนี้' : 'ยังไม่มีรายการ เริ่มบันทึกยอดแรกที่หน้าภาพรวม';
  if (totalFiltered === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--muted); padding:32px;">${emptyText}</td></tr>`;
    if (mobileContainer) {
      mobileContainer.innerHTML = `<p style="text-align:center; color:var(--muted); padding:24px;">${emptyText}</p>`;
    }
    if (loadMoreContainer) loadMoreContainer.style.display = 'none';
    return;
  }

  // Slicing based on display limit
  const itemsToRender = filtered.slice(0, ledgerDisplayLimit);

  // Use DocumentFragments to optimize DOM appends (prevents layout thrashing/reflow lag)
  const tbodyFragment = document.createDocumentFragment();
  const mobileFragment = document.createDocumentFragment();

  // Day totals cover every matching entry, not only the ones on screen
  const dayNet = new Map(), dayCount = new Map();
  filtered.forEach(t => {
    dayNet.set(t.date, (dayNet.get(t.date) || 0) + t.net);
    dayCount.set(t.date, (dayCount.get(t.date) || 0) + 1);
  });
  let currentDay = null;

  itemsToRender.forEach(t => {
    const channel = ledgerState.channels.find(c => c.id === t.channelId);
    const channelName = escapeHtml(channel ? channel.name : `ช่องทางมวย ${t.channelId}`);
    const id = escapeHtml(t.id);
    const netClass = t.net >= 0 ? 'text-profit' : 'text-loss';
    const grossClass = t.gross >= 0 ? 'text-profit' : 'text-loss';
    const commission = getTxCommission(t);
    const commRate = t.commType === 'flat' ? 'เหมา' : `${formatNum(t.commVal)}%`;

    // 1. Desktop Table Row
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="font-weight:500; white-space:nowrap">${thaiDate(t.date)}</td>
      <td style="font-weight: 500">${channelName}</td>
      <td style="text-align: right;" class="${grossClass}">${signedNum(t.gross)}</td>
      <td style="text-align: right; color:var(--primary-light)">${commission > 0 ? `${formatNum(commission)} (${commRate})` : '-'}</td>
      <td style="text-align: right;" class="${netClass}">${signedNum(t.net)}</td>
      <td style="text-align: center">
        <button type="button" class="table-checkbox-label status-toggle ${t.isTransferred ? 'transferred' : 'pending'}" data-id="${id}">${t.isTransferred ? '✔️ โอนแล้ว' : '❌ ยังไม่โอน'}</button>
      </td>
      <td style="text-align: center; white-space:nowrap">
        <button type="button" class="btn-delete-row btn-edit-bet" data-id="${id}" title="แก้ไขรายการ">✏️</button>
        <button type="button" class="btn-delete-row btn-delete-bet" data-id="${id}" title="ลบรายการ">🗑️</button>
      </td>
    `;
    tbodyFragment.appendChild(tr);

    // 2. Mobile: one header per day, then compact rows
    if (mobileContainer) {
      if (t.date !== currentDay) {
        currentDay = t.date;
        const net = dayNet.get(t.date);
        const head = document.createElement('div');
        head.className = 'ledger-day-head';
        head.innerHTML = `
          <span>${thaiDate(t.date)} <small>${dayCount.get(t.date)} รายการ</small></span>
          <span class="${net >= 0 ? 'text-profit' : 'text-loss'}">${signedNum(net)}</span>`;
        mobileFragment.appendChild(head);
      }
      const row = document.createElement('div');
      row.className = `ledger-row ${t.net >= 0 ? 'win' : 'lose'}`;
      row.innerHTML = `
        <button type="button" class="ledger-row-main btn-edit-bet" data-id="${id}" aria-label="แก้ไขรายการ ${channelName}">
          <span class="ledger-row-name">${channelName}</span>
          <span class="ledger-row-meta">${commission > 0 ? `ได้ ${formatNum(t.gross)} หักคอม ${formatNum(commission)}` : 'แก้ไข'}</span>
        </button>
        <span class="ledger-row-net ${netClass}">${signedNum(t.net)}</span>
        <button type="button" class="mobile-status-btn status-toggle ${t.isTransferred ? 'transferred' : 'pending'}" data-id="${id}">${t.isTransferred ? 'โอนแล้ว' : 'ยังไม่โอน'}</button>`;
      mobileFragment.appendChild(row);
    }
  });

  // Batch insert into DOM
  tbody.appendChild(tbodyFragment);
  if (mobileContainer) {
    mobileContainer.appendChild(mobileFragment);
  }

  // Handle pagination button display
  if (loadMoreContainer) {
    if (totalFiltered > ledgerDisplayLimit) {
      loadMoreContainer.style.display = 'block';
      const remainingCount = totalFiltered - ledgerDisplayLimit;
      document.getElementById('btn-ledger-load-more').innerText = `ดูเพิ่มอีก ${Math.min(30, remainingCount)} รายการ (เหลือ ${remainingCount})`;
    } else {
      loadMoreContainer.style.display = 'none';
    }
  }

}

// Totals of whatever the filters currently show, plus "settle all of these"
function renderLedgerTotals(filtered, isFiltered) {
  const box = document.getElementById('ledger-totals');
  const pending = splitPending(filtered);
  const net = filtered.reduce((sum, t) => sum + t.net, 0);
  box.style.display = filtered.length ? 'flex' : 'none';
  document.getElementById('ledger-totals-net').innerHTML =
    `${filtered.length} รายการ · สุทธิ <b class="${net >= 0 ? 'text-profit' : 'text-loss'}">${signedNum(net)}</b>`;
  document.getElementById('ledger-totals-pending').textContent = pending.count ? `ค้างโอน ${pendingText(pending)}` : 'โอนครบแล้ว';
  const settleBtn = document.getElementById('btn-settle-filtered');
  settleBtn.style.display = pending.count ? 'inline-flex' : 'none';
  settleBtn.textContent = `✓ ติ๊กโอนแล้วทั้งหมด (${pending.count})`;
  settleBtn.dataset.ids = JSON.stringify(filtered.filter(t => !t.isTransferred).map(t => t.id));
  document.getElementById('btn-clear-filters').style.display = isFiltered ? 'inline-flex' : 'none';
}

// --- Ledger actions: each one can be undone from the toast ---
function setTransferred(ids, value) {
  const changed = ledgerState.transactions.filter(t => ids.includes(t.id) && t.isTransferred !== value);
  if (!changed.length) return;
  const changedIds = changed.map(t => t.id);
  changed.forEach(t => { t.isTransferred = value; });
  saveToStorage();
  refreshAll();
  const label = value ? 'โอนแล้ว' : 'ยังไม่โอน';
  showToast(changedIds.length > 1 ? `เปลี่ยนเป็น${label} ${changedIds.length} รายการ` : `เปลี่ยนเป็น${label}แล้ว`, {
    label: 'เลิกทำ',
    run: () => {
      ledgerState.transactions.forEach(t => { if (changedIds.includes(t.id)) t.isTransferred = !value; });
      saveToStorage();
      refreshAll();
    }
  });
}

function deleteTransaction(id) {
  const index = ledgerState.transactions.findIndex(t => t.id === id);
  if (index < 0) return;
  const [removed] = ledgerState.transactions.splice(index, 1);
  saveToStorage();
  refreshAll();
  showToast(`ลบรายการ ${signedNum(removed.net)} แล้ว`, {
    label: 'เลิกทำ',
    run: () => {
      ledgerState.transactions.splice(Math.min(index, ledgerState.transactions.length), 0, removed);
      saveToStorage();
      refreshAll();
    }
  });
}

// D. Render 13 Channel Cards & inline name editor
function renderChannels() {
  const container = document.getElementById('channels-cards-container');
  container.innerHTML = '';

  const fragment = document.createDocumentFragment();

  ledgerState.channels.forEach(ch => {
    const own = ledgerState.transactions.filter(t => t.channelId === ch.id);
    const totalNet = own.reduce((sum, t) => sum + t.net, 0);
    const totalComm = own.reduce((sum, t) => sum + getTxCommission(t), 0);
    const pending = splitPending(own);
    const rates = [...new Set([0, 1, 2, 3, 5, 7, 10, 15, 20, ch.defaultComm])].sort((a, b) => a - b);

    const card = document.createElement('div');
    card.className = 'channel-card';
    card.innerHTML = `
      <div class="channel-card-header">
        <div class="channel-num-badge">${ch.id}</div>
        <div class="channel-card-name" contenteditable="true" data-id="${ch.id}" title="แตะเพื่อแก้ไขชื่อช่องทาง">${escapeHtml(ch.name)}</div>
        <span style="font-size:0.75rem;">✏️</span>
      </div>
      <div class="channel-net ${totalNet > 0 ? 'text-profit' : totalNet < 0 ? 'text-loss' : ''}">${signedNum(totalNet)}</div>
      <div class="channel-stats-row">
        <span>${own.length} รายการ</span>
        <span>คอม ${formatNum(totalComm)}</span>
      </div>
      <button type="button" class="channel-pending ${pending.count ? '' : 'clear'}" data-id="${ch.id}" ${pending.count ? '' : 'disabled'}>
        ${pending.count
          ? `${pending.receivable > 0 ? `<span>รอรับ <b>${formatNum(pending.receivable)}</b></span>` : ''}${pending.payable > 0 ? `<span>ต้องจ่าย <b>${formatNum(pending.payable)}</b></span>` : ''}<span class="channel-pending-more">ดู ${pending.count} รายการค้าง ›</span>`
          : '<span>ไม่มียอดค้าง</span>'}
      </button>
      <label class="channel-stats-row channel-comm-row">
        <span>ค่าคอมปกติ</span>
        <select class="select-channel-comm" data-id="${ch.id}">
          ${rates.map(r => `<option value="${r}" ${r === ch.defaultComm ? 'selected' : ''}>${formatNum(r)}%</option>`).join('')}
        </select>
      </label>
    `;
    fragment.appendChild(card);
  });

  container.appendChild(fragment);

  // Attach inline name editor listener
  document.querySelectorAll('.channel-card-name').forEach(el => {
    el.addEventListener('blur', (e) => {
      const id = parseInt(e.target.dataset.id);
      const newName = e.target.textContent.trim();
      const ch = ledgerState.channels.find(c => c.id === id);
      if (!ch) return;
      if (!newName || newName === ch.name) {
        e.target.textContent = ch.name;
        return;
      }
      ch.name = newName;
      saveToStorage();
      updateChannelDropdown(); // Keep selects updated
      showToast(`เปลี่ยนชื่อช่องทาง ${id} แล้ว`);
    });

    // Handle enter key to blur
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
      }
    });
  });

  // Attach channel default commission select listener
  document.querySelectorAll('.select-channel-comm').forEach(el => {
    el.addEventListener('change', (e) => {
      sounds.playClick();
      const id = parseInt(e.target.dataset.id);
      const newComm = parseFloat(e.target.value);
      
      const ch = ledgerState.channels.find(c => c.id === id);
      if (ch) {
        ch.defaultComm = newComm;
        saveToStorage();
        showToast(`ค่าคอมปกติของ ${ch.name} เป็น ${newComm}% แล้ว`);
      }
    });
  });
}

// E. Update dropdown menus with custom channel names
function updateChannelDropdown() {
  const fill = (selectId, first) => {
    const select = document.getElementById(selectId);
    const saved = select.value;
    select.innerHTML = first;
    ledgerState.channels.forEach(ch => {
      const opt = document.createElement('option');
      opt.value = ch.id;
      opt.textContent = `${ch.id}. ${ch.name}`;
      select.appendChild(opt);
    });
    if (saved) select.value = saved;
  };
  fill('bet-channel', '<option value="" disabled selected>เลือกช่องทาง</option>');
  fill('edit-channel', '');
  fill('filter-ledger-channel', '<option value="all">ทุกช่องทาง</option>');
}

// Combine all channels per calendar day before counting positive/negative days.
function periodWinStats(transactions) {
  const days = new Map();
  for (const tx of transactions) {
    days.set(tx.date, (days.get(tx.date) || 0) + tx.net);
  }
  // Classify at satang precision to avoid floating-point zero artifacts.
  const totals = [...days.values()].map(total => Math.round(total * 100));
  const wins = totals.filter(total => total > 0).length;
  const losses = totals.filter(total => total < 0).length;
  const neutral = totals.length - wins - losses;
  return { wins, losses, neutral, rate: wins + losses ? wins / (wins + losses) * 100 : null };
}

// F. Render Periodic summaries (Daily, Weekly, Monthly)
function renderPeriodSummaries() {
  const container = document.getElementById('summary-cards-container');
  container.innerHTML = '';

  const range = ledgerState.summaryRange; // daily, weekly, monthly
  const groups = {};

  ledgerState.transactions.forEach(t => {
    let key = '';
    let label = '';
    
    if (range === 'daily') {
      key = t.date;
      const dObj = new Date(t.date);
      label = dObj.toLocaleDateString('th-TH', {day: 'numeric', month: 'long', year: 'numeric'});
    } else if (range === 'weekly') {
      const info = getWeekInfo(t.date);
      key = info.key;
      label = info.label;
    } else { // monthly
      const info = getMonthInfo(t.date);
      key = info.key;
      label = info.label;
    }

    if (!groups[key]) {
      groups[key] = {
        label: label,
        grossProfit: 0,
        grossLoss: 0,
        comm: 0,
        net: 0,
        entriesCount: 0,
        outcomes: []
      };
    }

    groups[key].outcomes.push(t);
    groups[key].entriesCount++;
    groups[key].net += t.net;
    groups[key].comm += getTxCommission(t);
    
    if (t.gross > 0) groups[key].grossProfit += t.gross;
    else groups[key].grossLoss += t.gross;

  });

  // All keys (daily "YYYY-MM-DD", weekly "YYYY-MM-DD" of Monday, monthly "YYYY-MM")
  // are zero-padded ISO-style strings, so a plain string sort is chronologically
  // correct — newest period first.
  const sortedKeys = Object.keys(groups).sort((a, b) => b.localeCompare(a));

  if (sortedKeys.length === 0) {
    container.innerHTML = `<p style="grid-column: span 3; text-align:center; color:var(--muted); padding:40px;">ไม่มีข้อมูลบัญชีมวยในการสรุปผล</p>`;
    return;
  }

  const fragment = document.createDocumentFragment();

  sortedKeys.forEach(key => {
    const g = groups[key];
    const card = document.createElement('div');
    card.className = 'summary-period-card';

    const netClass = g.net >= 0 ? 'text-profit' : 'text-loss';
    const netText = signedNum(g.net);

    // Flow composition: how the gross activity splits into ได้ / เสีย / ค่าคอม
    const lossAbs = Math.abs(g.grossLoss);
    const flowTotal = g.grossProfit + lossAbs + g.comm;
    const pctProfit = flowTotal > 0 ? (g.grossProfit / flowTotal) * 100 : 0;
    const pctLoss = flowTotal > 0 ? (lossAbs / flowTotal) * 100 : 0;
    const pctComm = flowTotal > 0 ? (g.comm / flowTotal) * 100 : 0;

    // Settlement progress by number of entries; money in and money out stay separate
    const pending = splitPending(g.outcomes);
    const doneCount = g.entriesCount - pending.count;
    const pctSettled = (doneCount / g.entriesCount) * 100;

    const win = periodWinStats(g.outcomes);
    const rateLabel = win.rate === null ? '—' : `${win.rate.toLocaleString('th-TH', {maximumFractionDigits: 1})}%`;
    const infographic = range === 'weekly' || range === 'monthly' ? `
      <section class="period-infographic" aria-label="สถิติผลรายวัน">
        <div class="win-ring" style="--win-angle:${(win.rate || 0) * 3.6}deg;--ring-rest:${win.rate === null ? '#e2e8f0' : '#dc2626'}" role="img" aria-label="วินเรต ${rateLabel}">
          <div><strong>${rateLabel}</strong><span>วินเรต</span></div>
        </div>
        <div class="win-details">
          <strong>ผลรายวันใน${range === 'weekly' ? 'รายอาทิตย์' : 'รายเดือน'}</strong>
          <div class="win-counts"><span>🟢 วันบวก <b>${win.wins}</b></span><span>🔴 วันลบ <b>${win.losses}</b></span><span>⚪ วันยอดศูนย์ <b>${win.neutral}</b></span></div>
          <p>${win.rate === null ? 'ยังไม่มีวันที่ยอดบวกหรือลบ' : 'วินเรต = วันบวก ÷ (วันบวก + วันลบ) × 100'}</p>
          <small>รวมยอดสุทธิหลังหักคอมทุกช่องทางต่อวัน • ไม่นับวันยอดศูนย์และวันที่ไม่มีรายการ</small>
        </div>
      </section>` : '';
    card.innerHTML = `
      <div class="summary-period-header">
        <span>${g.label}</span>
        <span style="font-size:0.7rem; font-weight:normal; color:var(--muted)">(${g.entriesCount} รายการ)</span>
      </div>

      <div class="summary-net-headline">
        <span class="summary-net-label">ยอดได้เสียสุทธิ</span>
        <span class="summary-net-value ${netClass}">${netText}<span class="summary-net-unit">THB</span></span>
      </div>

      ${infographic}
      <div class="summary-flow-block">
        <div class="summary-flow-bar">
          <div class="summary-flow-seg profit" style="width:${pctProfit}%"></div>
          <div class="summary-flow-seg loss" style="width:${pctLoss}%"></div>
          <div class="summary-flow-seg comm" style="width:${pctComm}%"></div>
        </div>
        <div class="summary-flow-legend">
          <span class="legend-item"><i class="dot profit"></i>ได้ ${formatNum(g.grossProfit)}</span>
          <span class="legend-item"><i class="dot loss"></i>เสีย ${formatNum(lossAbs)}</span>
          <span class="legend-item"><i class="dot comm"></i>ค่าคอม ${formatNum(g.comm)}</span>
        </div>
      </div>

      <div class="summary-settle-block">
        <div class="summary-settle-labels">
          <span class="settle-done">โอนแล้ว ${doneCount}/${g.entriesCount}</span>
          <span class="settle-pending">${pending.count ? pendingText(pending) : 'ครบแล้ว'}</span>
        </div>
        <div class="summary-settle-track">
          <div class="summary-settle-fill" style="width:${pctSettled}%"></div>
        </div>
      </div>
    `;
    fragment.appendChild(card);
  });

  container.appendChild(fragment);
}

// Function to sync sound buttons state (Desktop & Mobile)
function updateSoundButtonsUI(isSound) {
  const soundBtn = document.getElementById('btn-audio-toggle');
  const soundBtnMobile = document.getElementById('btn-audio-toggle-mobile');
  
  if (soundBtn) {
    if (isSound) {
      soundBtn.classList.add('active');
      soundBtn.innerHTML = '<span>🔊 เสียงกด: เปิด</span>';
    } else {
      soundBtn.classList.remove('active');
      soundBtn.innerHTML = '<span>🔇 เสียงกด: ปิด</span>';
    }
  }
  
  if (soundBtnMobile) {
    if (isSound) {
      soundBtnMobile.classList.remove('muted');
      soundBtnMobile.innerHTML = '🔊';
    } else {
      soundBtnMobile.classList.add('muted');
      soundBtnMobile.innerHTML = '🔇';
    }
  }
}

// --- Entry form controller: the add form ("bet") and the edit sheet ("edit") share it ---
function setupEntryForm(prefix) {
  const el = name => document.getElementById(`${prefix}-${name}`);
  let result = 'win';

  function setResult(value) {
    result = value;
    el('result').querySelectorAll('.result-btn').forEach(b => {
      const on = b.dataset.result === value;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    el('comm-fields').style.display = value === 'win' ? '' : 'none'; // losses carry no commission
    updatePreview();
  }

  // Returns the entry's fields, or { error } naming what to fix.
  function read() {
    const typed = parseAmount(el('amount').value);
    const channelId = parseInt(el('channel').value, 10);
    const commType = el('comm-type').value;
    const commVal = parseAmount(el('comm-val').value);
    if (!el('date').value) return { error: 'กรุณาเลือกวันที่' };
    if (!Number.isInteger(channelId)) return { error: 'กรุณาเลือกช่องทาง' };
    if (!Number.isFinite(typed)) return { error: 'กรุณากรอกจำนวนเงินเป็นตัวเลข' };
    if (result === 'win' && (!Number.isFinite(commVal) || commVal < 0 || (commType === 'pct' && commVal > 100))) {
      return { error: 'กรุณากรอกค่าคอมให้ถูกต้อง' };
    }
    const amount = Math.abs(typed);
    const gross = result === 'lose' && amount > 0 ? -amount : amount;
    const safeComm = Number.isFinite(commVal) && commVal >= 0 ? commVal : 0;
    return {
      date: el('date').value,
      channelId,
      gross,
      commType,
      commVal: safeComm,
      net: Math.round((gross - calcCommission(gross, commType, safeComm)) * 100) / 100,
      isTransferred: el('is-transferred').checked
    };
  }

  function updatePreview() {
    // Typing "-3000" still works: it simply means a loss
    if (result === 'win' && /^\s*[-−–]/.test(el('amount').value)) return setResult('lose');
    const amount = Math.abs(parseAmount(el('amount').value));
    const box = el('preview');
    if (!Number.isFinite(amount) || amount === 0) { box.textContent = ''; return; }
    if (result === 'lose') {
      box.innerHTML = `สุทธิ <b class="text-loss">${signedNum(-amount)}</b> ต้องจ่าย`;
      return;
    }
    const commission = calcCommission(amount, el('comm-type').value, parseAmount(el('comm-val').value) || 0);
    box.innerHTML = `สุทธิ <b class="text-profit">${signedNum(amount - commission)}</b> ${commission > 0 ? `หักคอม ${formatNum(commission)}` : 'ไม่หักคอม'}`;
  }

  function setTransferredBox(value) {
    el('is-transferred').checked = value;
    el('status-toggle').classList.toggle('done', value);
    el('status-text').textContent = value ? 'โอนแล้ว' : 'ติ๊กตรงนี้ถ้าโอนแล้ว';
  }

  function fill(tx) {
    el('date').value = tx.date;
    el('channel').value = String(tx.channelId);
    el('amount').value = String(Math.abs(tx.gross));
    el('comm-type').value = tx.commType || 'pct';
    el('comm-val').value = String(tx.commVal);
    setTransferredBox(tx.isTransferred);
    setResult(tx.gross < 0 ? 'lose' : 'win');
  }

  el('result').addEventListener('click', e => {
    const btn = e.target.closest('.result-btn');
    if (btn) { sounds.playClick(); el('amount').value = el('amount').value.replace(/^\s*[-−–]/, ''); setResult(btn.dataset.result); }
  });
  for (const name of ['amount', 'comm-val']) el(name).addEventListener('input', updatePreview);
  el('comm-type').addEventListener('change', updatePreview);
  el('is-transferred').addEventListener('change', e => { sounds.playClick(); setTransferredBox(e.target.checked); });

  return { el, read, fill, setResult, setTransferredBox, updatePreview };
}

// --- Cloud account panel ---
const cloudUi = { user: null, state: 'off', detail: '', mode: 'signin', choice: null };

const CLOUD_STATES = {
  off: 'ยังไม่ได้เปิด', connecting: 'กำลังเชื่อมต่อ…', sending: 'กำลังซิงก์…',
  synced: 'ซิงก์แล้ว', offline: 'ไม่มีเน็ต จะซิงก์ให้เองเมื่อต่อได้', error: 'ซิงก์ไม่สำเร็จ'
};

function renderCloudPanel() {
  const el = id => document.getElementById(id);
  const state = cloudUi.choice ? 'connecting' : cloudUi.state;
  el('btn-cloud').dataset.state = state;
  el('btn-cloud').title = `คลาวด์: ${CLOUD_STATES[state]}`;
  el('cloud-choice').style.display = cloudUi.choice ? 'block' : 'none';
  el('cloud-account').style.display = !cloudUi.choice && cloudUi.user ? 'block' : 'none';
  el('form-cloud').style.display = !cloudUi.choice && !cloudUi.user ? 'block' : 'none';
  if (cloudUi.user) {
    el('cloud-email-shown').textContent = cloudUi.user.email;
    el('cloud-state').textContent = CLOUD_STATES[state];
    el('cloud-state').dataset.state = state;
    el('cloud-detail').textContent = state === 'error' ? cloudUi.detail : `${ledgerState.transactions.length} รายการในเครื่องนี้`;
  }
  const signup = cloudUi.mode === 'signup';
  el('cloud-title').textContent = cloudUi.choice ? 'เครื่องนี้มีข้อมูลของตัวเอง' : cloudUi.user ? 'คลาวด์' : signup ? 'สร้างบัญชีคลาวด์' : 'เข้าสู่ระบบคลาวด์';
  el('btn-cloud-submit').textContent = signup ? 'สร้างบัญชีและเริ่มซิงก์' : 'เข้าสู่ระบบ';
  el('btn-cloud-mode').textContent = signup ? 'มีบัญชีแล้ว เข้าสู่ระบบ' : 'ยังไม่มีบัญชี สร้างใหม่';
  el('btn-cloud-forgot').style.display = signup ? 'none' : 'inline-block';
  el('cloud-password').autocomplete = signup ? 'new-password' : 'current-password';
  el('cloud-password-hint').style.display = signup ? 'block' : 'none';
}

function openCloudPanel() {
  // A ledger that was never on the cloud needs an account first; an empty device is usually the second one
  cloudUi.mode = !readSetting('CLOUD_LINKED_UID') && ledgerState.transactions.length ? 'signup' : 'signin';
  cloudMessage('');
  document.getElementById('toast-banner').classList.remove('show');
  document.getElementById('cloud-overlay').style.display = 'flex';
  renderCloudPanel();
}

function cloudMessage(text, ok = false) {
  const box = document.getElementById('cloud-message');
  box.textContent = text;
  box.classList.toggle('ok', ok);
}

let cloudLoading = null;
function loadCloud() {
  if (!cloudLoading) {
    cloudLoading = import('./cloud.js').then(module => {
      cloud = module;
      module.start({
        local: () => localRecords(),
        reconcile,
        link: linkDevice,
        apply: applyFromCloud,
        user(user) {
          cloudUi.user = user;
          if (user) writeSetting('CLOUD_ON', '1');
          else { cloudUi.state = 'off'; cloudUi.choice = null; try { localStorage.removeItem('CLOUD_ON'); } catch (e) { /* ignore */ } }
          renderCloudPanel();
          renderBackupReminder();
        },
        status(state, detail = '') {
          if (cloudUi.state === state && cloudUi.detail === detail) return;
          cloudUi.state = state;
          cloudUi.detail = detail;
          renderCloudPanel();
        }
      });
      return module;
    }).catch(e => { cloudLoading = null; throw e; });
  }
  return cloudLoading;
}

function applyFromCloud(pulls) {
  applyRecords(ledgerState, pulls);
  savedRecords = indexRecords(ledgerState);
  writeLedger();
  const namesChanged = pulls.some(([key]) => key.startsWith('c:'));
  if (namesChanged) updateChannelDropdown();
  // Redrawing would throw away a channel name that is being typed right now
  const typing = document.activeElement && document.activeElement.classList.contains('channel-card-name');
  renderDashboard();
  renderLedgerTable();
  if (!typing) renderChannels();
  renderPeriodSummaries();
}

// First time this device meets this account: never mix two ledgers without asking.
// Resolves false when the person backs out (they are then signed out).
async function linkDevice(uid, remote) {
  const linkedTo = readSetting('CLOUD_LINKED_UID');
  if (linkedTo === uid) return true;
  const own = ledgerState.transactions.length;
  const extra = ledgerState.transactions.filter(t => !remote.has(`t:${t.id}`)).length;
  const inCloud = [...remote].filter(([key, r]) => key.startsWith('t:') && !r.x).length;
  if (extra && (inCloud || linkedTo)) {
    document.getElementById('cloud-choice-text').textContent = inCloud
      ? `คลาวด์มี ${inCloud} รายการ ส่วนเครื่องนี้มี ${own} รายการ โดย ${extra} รายการยังไม่มีบนคลาวด์`
      : `เครื่องนี้เคยซิงก์กับบัญชีอื่น และมี ${own} รายการ บัญชีนี้ยังว่างอยู่`;
    const pick = await new Promise(resolve => {
      cloudUi.choice = resolve;
      document.getElementById('cloud-overlay').style.display = 'flex';
      renderCloudPanel();
    });
    cloudUi.choice = null;
    renderCloudPanel();
    if (pick === 'cancel') return false;
    keepPreviousCopy('ก่อนเปิดคลาวด์');
    if (pick === 'cloud') {
      ledgerState.deleted = {};
      seedInitialBettingData();
    } else if (own > inCloud) {
      // The fuller ledger is the one in daily use: its channel names win
      ledgerState.channels.forEach(ch => { ch.u = Date.now(); });
      savedRecords = indexRecords(ledgerState);
    }
  } else if (own) {
    keepPreviousCopy('ก่อนเปิดคลาวด์');
  }
  writeSetting('CLOUD_LINKED_UID', uid);
  return true;
}

function setupCloudPanel() {
  const el = id => document.getElementById(id);
  const close = () => { if (!cloudUi.choice) el('cloud-overlay').style.display = 'none'; };
  el('btn-cloud').addEventListener('click', () => { sounds.playClick(); openCloudPanel(); });
  el('btn-cloud-close').addEventListener('click', () => { if (cloudUi.choice) cloudUi.choice('cancel'); else close(); });
  el('cloud-overlay').addEventListener('click', e => { if (e.target === el('cloud-overlay')) close(); });
  el('btn-cloud-mode').addEventListener('click', () => { cloudUi.mode = cloudUi.mode === 'signup' ? 'signin' : 'signup'; cloudMessage(''); renderCloudPanel(); });
  el('cloud-choice').addEventListener('click', e => {
    const pick = e.target.dataset.pick;
    if (pick && cloudUi.choice) { sounds.playClick(); cloudUi.choice(pick); }
  });

  // Runs one account action with the form locked, and shows what went wrong in plain Thai
  async function run(action) {
    const buttons = [...el('cloud-overlay').querySelectorAll('button')].filter(b => b.id !== 'btn-cloud-close');
    buttons.forEach(b => { b.disabled = true; });
    cloudMessage('กำลังดำเนินการ…', true);
    let module = null;
    try {
      module = await loadCloud();
      cloudMessage(await action(module) || '', true);
    } catch (e) {
      cloudMessage(module ? module.explain(e) : 'เปิดระบบคลาวด์ไม่ได้ ตรวจสัญญาณเน็ต แล้วปิดเปิดแอปใหม่');
    } finally {
      buttons.forEach(b => { b.disabled = false; });
    }
  }
  el('form-cloud').addEventListener('submit', e => {
    e.preventDefault();
    const email = el('cloud-email').value.trim(), password = el('cloud-password').value;
    if (!email || !password) return cloudMessage('กรุณากรอกอีเมลและรหัสผ่าน');
    run(async module => {
      await (cloudUi.mode === 'signup' ? module.signUp(email, password) : module.signIn(email, password));
      el('cloud-password').value = '';
    });
  });
  el('btn-cloud-forgot').addEventListener('click', () => {
    const email = el('cloud-email').value.trim();
    if (!email) return cloudMessage('กรอกอีเมลก่อน แล้วกดลืมรหัสผ่านอีกครั้ง');
    run(async module => { await module.resetPassword(email); return 'ถ้าอีเมลนี้มีบัญชีอยู่ จะได้รับลิงก์ตั้งรหัสผ่านใหม่ (ดูในสแปมด้วย)'; });
  });
  el('btn-cloud-signout').addEventListener('click', () => {
    if (!confirm('ออกจากระบบคลาวด์?\nข้อมูลยังอยู่ในเครื่องนี้ แต่จะไม่ซิงก์จนกว่าจะเข้าใหม่')) return;
    run(module => module.signOut());
  });
  renderCloudPanel();

  // Already signed in on this device: connect quietly; without internet the ledger works as usual
  if (readSetting('CLOUD_ON')) {
    cloudUi.state = navigator.onLine ? 'connecting' : 'offline';
    renderCloudPanel();
    const connect = () => loadCloud().catch(() => { cloudUi.state = 'offline'; renderCloudPanel(); });
    connect();
    window.addEventListener('online', () => { if (!cloud) connect(); });
  }
}

// --- 6. Event Listeners & Hooks Binding ---
window.addEventListener('load', () => {
  // Load state
  if (!loadFromStorage()) {
    alert('⚠️ อ่านข้อมูลที่บันทึกไว้ไม่ได้\nระบบเก็บสำเนาข้อมูลเดิมไว้ในเครื่องแล้ว ยังไม่ได้ลบทิ้ง\nถ้ามีไฟล์สำรอง ให้ไปที่แท็บ 13 ช่องทาง แล้วกดนำเข้าข้อมูล');
  }
  // Ask the browser not to clear this app's data when storage runs low
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  
  const addForm = setupEntryForm('bet');
  const editForm = setupEntryForm('edit');
  addForm.el('date').value = localDateString();
  addForm.setResult('win');
  updateChannelDropdown();

  // A new entry starts from its channel's usual commission
  addForm.el('channel').addEventListener('change', (e) => {
    const ch = ledgerState.channels.find(c => c.id === parseInt(e.target.value, 10));
    if (!ch) return;
    addForm.el('comm-type').value = 'pct';
    addForm.el('comm-val').value = ch.defaultComm;
    addForm.updatePreview();
  });
  refreshAll();
  setupCloudPanel();

  // --- Overdue alert wiring ---
  const alertBtn = document.getElementById('btn-alerts');
  const alertBanner = document.getElementById('overdue-banner');
  const alertOverlay = document.getElementById('alert-panel-overlay');
  const alertCloseBtn = document.getElementById('btn-alert-close');
  const alertList = document.getElementById('alert-panel-list');
  const enableNotifyBtn = document.getElementById('btn-enable-notify');

  if (alertBtn) alertBtn.addEventListener('click', () => { sounds.playClick(); openAlertPanel(); });
  if (alertBanner) alertBanner.addEventListener('click', () => { sounds.playClick(); openAlertPanel(); });
  if (alertCloseBtn) alertCloseBtn.addEventListener('click', closeAlertPanel);
  if (alertOverlay) alertOverlay.addEventListener('click', (e) => { if (e.target === alertOverlay) closeAlertPanel(); });

  // Mark an overdue entry as transferred straight from the alert panel
  if (alertList) alertList.addEventListener('click', (e) => {
    const doneBtn = e.target.closest('.alert-row-done');
    if (!doneBtn) return;
    sounds.playClick();
    setTransferred([doneBtn.dataset.id], true);
  });

  // Notification permission must be requested from a tap (required by iOS)
  if (enableNotifyBtn) enableNotifyBtn.addEventListener('click', async () => {
    try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
    renderOverdueAlerts();
    checkOverdueNotifications();
  });

  // Re-check when the app returns to the foreground and every 5 minutes while open
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { renderOverdueAlerts(); checkOverdueNotifications(); }
  });
  setInterval(() => { renderOverdueAlerts(); checkOverdueNotifications(); }, 5 * 60 * 1000);
  checkOverdueNotifications();

  // Opened by tapping a system notification
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'open-alerts') openAlertPanel();
    });
  }
  if (location.search.includes('alerts=1')) openAlertPanel();

  // Tab switching links click
  let openDay = localDateString();
  function showTab(name) {
    const item = document.querySelector(`.nav-menu-item[data-tab="${name}"]`);
    document.querySelectorAll('.nav-menu-item').forEach(i => i.classList.toggle('active', i === item));
    document.querySelectorAll('.panel-section').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
    document.querySelector('.content-wrapper').scrollTop = 0;
    ledgerDisplayLimit = 30; // Reset ledger display limit when switching tabs
    document.getElementById('current-page-title').textContent = {
      dashboard: 'ภาพรวมบัญชี',
      ledger: 'รายการบัญชีมวย',
      channels: '13 ช่องทางเดินเงิน',
      summaries: 'สรุปผลตามช่วงเวลา'
    }[name];
    refreshAll();
  }
  document.querySelectorAll('.nav-menu-item').forEach(item => {
    item.addEventListener('click', () => { sounds.playClick(); showTab(item.dataset.tab); });
  });

  // An app left open overnight must not keep recording under yesterday's date
  document.addEventListener('visibilitychange', () => {
    const today = localDateString();
    if (document.visibilityState !== 'visible' || today === openDay) return;
    if (addForm.el('date').value === openDay) addForm.el('date').value = today;
    openDay = today;
    refreshAll();
  });

  // --- Ledger rows, channel cards ---
  document.getElementById('tab-ledger').addEventListener('click', (e) => {
    const target = e.target.closest('.status-toggle, .btn-edit-bet, .btn-delete-bet');
    if (!target) return;
    const tx = ledgerState.transactions.find(t => t.id === target.dataset.id);
    if (!tx) return;
    if (target.classList.contains('status-toggle')) {
      sounds.playClick();
      setTransferred([tx.id], !tx.isTransferred);
    } else if (target.classList.contains('btn-delete-bet')) {
      sounds.playDeleteSwoosh();
      deleteTransaction(tx.id);
    } else {
      sounds.playClick();
      openEditSheet(tx);
    }
  });

  document.getElementById('btn-settle-filtered').addEventListener('click', (e) => {
    const ids = JSON.parse(e.currentTarget.dataset.ids || '[]');
    const pending = splitPending(ledgerState.transactions.filter(t => ids.includes(t.id)));
    if (!confirm(`เปลี่ยน ${ids.length} รายการนี้เป็นโอนแล้ว?\n${pendingText(pending)} บาท`)) return;
    sounds.playSaveChime();
    setTransferred(ids, true);
  });

  document.getElementById('channels-cards-container').addEventListener('click', (e) => {
    const btn = e.target.closest('.channel-pending');
    if (!btn || btn.disabled) return;
    sounds.playClick();
    document.getElementById('filter-ledger-channel').value = btn.dataset.id;
    document.getElementById('filter-ledger-status').value = 'pending';
    document.getElementById('filter-ledger-date').value = '';
    showTab('ledger');
  });

  // --- Edit sheet ---
  const editOverlay = document.getElementById('edit-overlay');
  let editingId = null;
  function openEditSheet(tx) {
    editingId = tx.id;
    editForm.fill(tx);
    document.getElementById('toast-banner').classList.remove('show'); // it would cover the sheet
    editOverlay.style.display = 'flex';
  }
  function closeEditSheet() {
    editingId = null;
    editOverlay.style.display = 'none';
  }
  document.getElementById('btn-edit-close').addEventListener('click', closeEditSheet);
  editOverlay.addEventListener('click', (e) => { if (e.target === editOverlay) closeEditSheet(); });
  document.getElementById('btn-edit-delete').addEventListener('click', () => {
    const id = editingId;
    closeEditSheet();
    sounds.playDeleteSwoosh();
    deleteTransaction(id);
  });
  document.getElementById('form-edit-bet').addEventListener('submit', (e) => {
    e.preventDefault();
    const index = ledgerState.transactions.findIndex(t => t.id === editingId);
    const fields = editForm.read();
    if (fields.error) return alert(fields.error);
    if (index < 0) return closeEditSheet();
    const before = ledgerState.transactions[index];
    ledgerState.transactions[index] = { id: before.id, ...fields };
    saveToStorage();
    refreshAll();
    closeEditSheet();
    sounds.playSaveChime();
    showToast('แก้ไขรายการแล้ว', {
      label: 'เลิกทำ',
      run: () => {
        const at = ledgerState.transactions.findIndex(t => t.id === before.id);
        if (at >= 0) ledgerState.transactions[at] = before;
        saveToStorage();
        refreshAll();
      }
    });
  });

  // Initial sync of sound buttons
  updateSoundButtonsUI(sounds.enabled);

  // Sound Synth toggle click (Desktop & Mobile sync)
  const toggleSoundFunc = () => {
    const isSound = sounds.toggle();
    updateSoundButtonsUI(isSound);
    if (isSound) {
      sounds.playSaveChime();
    }
  };

  const soundBtn = document.getElementById('btn-audio-toggle');
  if (soundBtn) {
    soundBtn.addEventListener('click', toggleSoundFunc);
  }

  const soundBtnMobile = document.getElementById('btn-audio-toggle-mobile');
  if (soundBtnMobile) {
    soundBtnMobile.addEventListener('click', toggleSoundFunc);
  }

  // Add Bet Entry submit
  document.getElementById('form-add-bet').addEventListener('submit', (e) => {
    e.preventDefault();
    const fields = addForm.read();
    if (fields.error) return alert(fields.error);

    const twin = ledgerState.transactions.some(t =>
      t.date === fields.date && t.channelId === fields.channelId && t.gross === fields.gross);
    if (twin && !confirm(`วันที่และช่องทางนี้มียอด ${signedNum(fields.gross)} อยู่แล้ว\nบันทึกซ้ำอีกรายการไหม?`)) return;

    let stamp = Date.now();
    while (ledgerState.transactions.some(t => t.id === 't-' + stamp)) stamp++;
    const id = 't-' + stamp;
    ledgerState.transactions.push({ id, ...fields });
    saveToStorage();
    refreshAll();
    sounds.playSaveChime();
    showToast(`บันทึก ${signedNum(fields.net)} แล้ว`, { label: 'เลิกทำ', run: () => deleteTransaction(id) });

    // Ready for the next entry (date, channel and commission stay)
    addForm.el('amount').value = '';
    addForm.setTransferredBox(false);
    addForm.updatePreview();
  });

  // Summary ranges filters
  document.querySelectorAll('.summary-filter-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      sounds.playClick();
      document.querySelectorAll('.summary-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      ledgerState.summaryRange = btn.dataset.range;
      renderPeriodSummaries();
    });
  });

  // Bookkeeping Ledger filter binds (Resets display limit on filter change)
  const handleFilterChange = () => {
    ledgerDisplayLimit = 30;
    renderLedgerTable();
  };
  document.getElementById('filter-ledger-channel').addEventListener('change', handleFilterChange);
  document.getElementById('filter-ledger-status').addEventListener('change', handleFilterChange);
  document.getElementById('filter-ledger-date').addEventListener('change', handleFilterChange);
  document.getElementById('btn-clear-filters').addEventListener('click', () => {
    sounds.playClick();
    document.getElementById('filter-ledger-channel').value = 'all';
    document.getElementById('filter-ledger-status').value = 'all';
    document.getElementById('filter-ledger-date').value = '';
    handleFilterChange();
  });

  // Load More pagination button click
  const loadMoreBtn = document.getElementById('btn-ledger-load-more');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', () => {
      sounds.playClick();
      ledgerDisplayLimit += 30;
      renderLedgerTable();
    });
  }

  // Reset channel names back to default
  document.getElementById('btn-reset-channels-names').addEventListener('click', () => {
    if (confirm("ยืนยันรีเซ็ตชื่อช่องทางทั้ง 13 ช่องทางกลับเป็นค่าเริ่มต้นหรือไม่?")) {
      sounds.playDeleteSwoosh();
      
      const defaultNames = [
        'ช่องทางมวย 1 (สายด่วน)',
        'ช่องทางมวย 2 (สายเฮียเล้ง)',
        'ช่องทางมวย 3 (เว็บมวยไทย A)',
        'ช่องทางมวย 4 (ตู้น้ำมวยสด)',
        'ช่องทางมวย 5 (สายเสี่ยดำ)',
        'ช่องทางมวย 6 (เว็บแทงมวย B)',
        'ช่องทางมวย 7 (โต๊ะมวยเขากิเลน)',
        'ช่องทางมวย 8 (สายพี่รุ่ง)',
        'ช่องทางมวย 9 (เว็บมวยไทย C)',
        'ช่องทางมวย 10 (สายเฮียแดง)',
        'ช่องทางมวย 11 (สายเพชรยินดี)',
        'ช่องทางมวย 12 (สายลุมพินี)',
        'ช่องทางมวย 13 (สายราชดำเนิน)'
      ];

      ledgerState.channels.forEach((ch, idx) => {
        ch.name = defaultNames[idx] || `ช่องทางมวย ${idx + 1}`;
      });

      saveToStorage();
      renderChannels();
      updateChannelDropdown();
      showToast("รีเซ็ตรายชื่อเป็นสายมวยเริ่มต้นแล้ว!");
    }
  });

  // Bring back the ledger as it was before the last import / clear
  function restoreAndRefresh() {
    const copy = restorePreviousCopy();
    if (!copy) return;
    refreshAll();
    updateChannelDropdown();
    showToast(`กู้คืนแล้ว ${copy.transactions.length} รายการ`);
  }
  document.getElementById('btn-restore-previous').addEventListener('click', () => {
    const copy = readPreviousCopy();
    if (!copy) return;
    const when = new Date(copy.at).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    if (!confirm(`กู้คืนข้อมูลชุด ${when} (${copy.transactions.length} รายการ)\nแทนข้อมูลตอนนี้ (${ledgerState.transactions.length} รายการ)?\n\nข้อมูลตอนนี้จะถูกเก็บเป็นสำเนาแทน กดกู้คืนอีกครั้งเพื่อสลับกลับได้`)) return;
    sounds.playSaveChime();
    restoreAndRefresh();
  });

  // Clear all data (Reset names + delete all transactions)
  document.getElementById('btn-clear-all-data').addEventListener('click', () => {
    if (confirm("⚠️ คุณต้องการล้างรายการยอดได้เสียและรีเซ็ตชื่อช่องทางทั้งหมดใช่หรือไม่?\n(ระบบเก็บสำเนาชุดล่าสุดไว้ให้กดกู้คืนได้ 1 ชุด)" + (readSetting('CLOUD_ON') ? '\n\nเปิดคลาวด์อยู่: ข้อมูลในเครื่องอื่นจะถูกล้างด้วย' : ''))) {
      if (!keepPreviousCopy('ก่อนล้างข้อมูล') && !confirm('เก็บสำเนาไว้ไม่สำเร็จ ถ้าล้างตอนนี้จะกู้คืนไม่ได้ ยังจะล้างต่อไหม?')) return;
      sounds.playDeleteSwoosh();
      
      // Clear transactions
      ledgerState.transactions = [];
      
      // Reset channel names to blank/simple templates
      ledgerState.channels.forEach((ch, idx) => {
        ch.name = `ช่องทางมวยที่ ${idx + 1}`;
        ch.defaultComm = 5;
      });

      saveToStorage();
      
      refreshAll();
      updateChannelDropdown();
      showToast('ล้างข้อมูลแล้ว', { label: 'กู้คืน', run: restoreAndRefresh });
    }
  });

  // --- Modal Helpers & Controls ---
  const modal = document.getElementById('backup-import-modal');
  const modalTitle = document.getElementById('modal-title');
  const modalDesc = document.getElementById('modal-description');
  const modalTextarea = document.getElementById('modal-textarea');
  const modalFileInputContainer = document.getElementById('modal-file-input-container');
  const modalFileInput = document.getElementById('modal-file-input');
  let modalBtnSecondary = document.getElementById('modal-action-btn-secondary');
  let modalBtnPrimary = document.getElementById('modal-action-btn-primary');
  const modalClose = document.getElementById('btn-close-modal');

  function openModal({ title, description, text, showFileInput, primaryBtnText, secondaryBtnText, onPrimaryClick, onSecondaryClick }) {
    modalTitle.textContent = title;
    modalDesc.innerHTML = description;
    modalTextarea.value = text || '';
    
    if (showFileInput) {
      modalFileInputContainer.style.display = 'block';
      modalFileInput.value = '';
    } else {
      modalFileInputContainer.style.display = 'none';
    }

    modalBtnPrimary.textContent = primaryBtnText;
    modalBtnSecondary.textContent = secondaryBtnText;

    // Clone buttons to clear old event listeners
    const newBtnPrimary = modalBtnPrimary.cloneNode(true);
    const newBtnSecondary = modalBtnSecondary.cloneNode(true);
    modalBtnPrimary.parentNode.replaceChild(newBtnPrimary, modalBtnPrimary);
    modalBtnSecondary.parentNode.replaceChild(newBtnSecondary, modalBtnSecondary);
    modalBtnPrimary = newBtnPrimary;
    modalBtnSecondary = newBtnSecondary;

    newBtnPrimary.addEventListener('click', () => {
      sounds.playClick();
      if (onPrimaryClick) onPrimaryClick(modalTextarea.value);
    });

    newBtnSecondary.addEventListener('click', () => {
      sounds.playClick();
      if (onSecondaryClick) onSecondaryClick();
    });

    modal.style.display = 'flex';
  }

  function closeModal() {
    modal.style.display = 'none';
  }

  if (modalClose) {
    modalClose.addEventListener('click', () => {
      sounds.playClick();
      closeModal();
    });
  }

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeModal();
      }
    });
  }

  // Helper to fallback copy text manually
  function copyTextFallback(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '0';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    let success = false;
    try {
      success = document.execCommand('copy');
    } catch (e) {
      success = false;
    }
    document.body.removeChild(textarea);
    return success;
  }

  // Helper to trigger file download
  function downloadBackupFile(backupStr) {
    try {
      const blob = new Blob([backupStr], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `boxing_ledger_backup_${localDateString()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      markBackedUp();
    } catch (e) {
      alert("ไม่สามารถสร้างไฟล์ดาวน์โหลดได้ กรุณาใช้วิธีคัดลอกรหัสสำรองแทน");
    }
  }

  function showBackupModal(backupStr) {
    openModal({
      title: "📤 สำรองข้อมูล (Backup)",
      description: "กด <b>ดาวน์โหลดไฟล์</b> แล้วเก็บไว้นอกเครื่องนี้ เช่น iCloud หรือส่งเข้า LINE ตัวเอง หรือจะคัดลอกรหัสในกล่องนี้ก็ได้",
      text: backupStr,
      showFileInput: false,
      primaryBtnText: "💾 ดาวน์โหลดไฟล์สำรอง (.json)",
      secondaryBtnText: "📋 คัดลอกรหัสสำรองข้อมูล",
      onPrimaryClick: () => {
        downloadBackupFile(backupStr);
      },
      onSecondaryClick: () => {
        if (copyTextFallback(backupStr)) {
          markBackedUp();
          alert("📋 คัดลอกรหัสสำรองข้อมูลลงคลิปบอร์ดแล้ว! ท่านสามารถกดปิดหน้านี้และไปที่เว็บใหม่เพื่อนำเข้าได้เลย");
          closeModal();
        } else {
          modalTextarea.select();
          modalTextarea.setSelectionRange(0, backupStr.length);
          alert("ไม่สามารถคัดลอกอัตโนมัติได้ กรุณากดแตะค้างในกล่องข้อความแล้วเลือก 'คัดลอกทั้งหมด' ด้วยตนเองครับ");
        }
      }
    });
  }

  function processImportData(backupStr) {
    if (!backupStr || !backupStr.trim()) {
      alert("ไม่พบข้อมูลรหัสสำหรับการนำเข้า!");
      return;
    }

    try {
      const parsed = validateBackup(JSON.parse(backupStr.trim()));
      if (parsed && Array.isArray(parsed.channels) && Array.isArray(parsed.transactions)) {
        if (confirm(`นำเข้า ${parsed.transactions.length} รายการ แทนข้อมูลตอนนี้ ${ledgerState.transactions.length} รายการ?\n(ข้อมูลตอนนี้จะเก็บเป็นสำเนาไว้ กดกู้คืนได้)`)) {
          if (!keepPreviousCopy('ก่อนนำเข้า') && !confirm('เก็บสำเนาข้อมูลตอนนี้ไม่สำเร็จ ถ้านำเข้าจะย้อนกลับไม่ได้ ยังจะนำเข้าต่อไหม?')) return;
          sounds.playSaveChime();
          
          ledgerState.channels = parsed.channels;
          ledgerState.transactions = normalizeTransactions(parsed.transactions);

          saveToStorage();
          
          refreshAll();
          updateChannelDropdown();
          closeModal();
          showToast(`นำเข้าแล้ว ${ledgerState.transactions.length} รายการ`, { label: 'เลิกทำ', run: restoreAndRefresh });
        }
      } else {
        alert("รูปแบบข้อมูลไม่ถูกต้อง กรุณาใช้รหัสหรือไฟล์สำรองข้อมูลที่ถูกต้อง!");
      }
    } catch (e) {
      console.error(e);
      alert("เกิดข้อผิดพลาด: รหัสข้อมูลไม่ถูกต้องหรือไฟล์ชำรุด!");
    }
  }

  function markBackedUp() {
    writeSetting('LAST_BACKUP_AT', String(Date.now()));
    renderBackupReminder();
    showToast('สำรองข้อมูลแล้ว');
  }

  // iPhone: the share sheet saves the file to iCloud / LINE in one go. Elsewhere: download dialog.
  async function startBackup() {
    sounds.playClick();
    const backupStr = ledgerBackup();
    const name = `boxing_ledger_backup_${localDateString()}.json`;
    let file = null;
    try { file = new File([backupStr], name, { type: 'application/json' }); } catch (e) { /* very old browser */ }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        markBackedUp();
        return;
      } catch (e) {
        if (e.name === 'AbortError') return; // closed the share sheet: nothing was saved
      }
    }
    showBackupModal(backupStr);
  }
  document.getElementById('btn-backup-data').addEventListener('click', startBackup);
  document.getElementById('btn-backup-now').addEventListener('click', startBackup);
  document.getElementById('btn-backup-cloud').addEventListener('click', () => { sounds.playClick(); openCloudPanel(); });
  document.getElementById('btn-open-cloud').addEventListener('click', () => { sounds.playClick(); openCloudPanel(); });
  document.getElementById('btn-backup-later').addEventListener('click', () => {
    sounds.playClick();
    writeSetting('BACKUP_SNOOZE_UNTIL', String(Date.now() + 3 * DAY_MS));
    renderBackupReminder();
  });

  // Import Data Click
  document.getElementById('btn-import-data').addEventListener('click', () => {
    sounds.playClick();
    
    openModal({
      title: "📥 นำเข้าข้อมูล (Import)",
      description: "เลือกปุ่มด้านล่างเพื่อเลือกไฟล์สำรอง (.json) หรือวางรหัสที่กล่องข้อความ:",
      text: "",
      showFileInput: true,
      primaryBtnText: "⚡ นำเข้าข้อมูล",
      secondaryBtnText: "ยกเลิก / ปิด",
      onPrimaryClick: (pastedText) => {
        const fileInput = document.getElementById('modal-file-input');
        if (fileInput.files && fileInput.files[0]) {
          const file = fileInput.files[0];
          const reader = new FileReader();
          reader.onload = (e) => {
            processImportData(e.target.result);
          };
          reader.readAsText(file);
        } else {
          processImportData(pastedText);
        }
      },
      onSecondaryClick: () => {
        closeModal();
      }
    });
  });


  // PWA Service Worker Registration
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js')
      .then(reg => console.log('Service Worker Registered Successfully', reg.scope))
      .catch(err => console.log('Service Worker Registration Failed', err));
  }

  // Standalone / iOS Installation Tip Controller
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const installTip = document.getElementById('ios-install-tip');
  const closeInstallTipBtn = document.getElementById('btn-close-install-tip');

  // Check if tip has been closed before using localstorage
  const isTipDismissed = localStorage.getItem('IOS_INSTALL_TIP_DISMISSED') === 'true';

  if (isIOS && !isStandalone && !isTipDismissed) {
    if (installTip) installTip.style.display = 'block';
  }

  if (closeInstallTipBtn && installTip) {
    closeInstallTipBtn.addEventListener('click', () => {
      sounds.playClick();
      installTip.style.display = 'none';
      localStorage.setItem('IOS_INSTALL_TIP_DISMISSED', 'true');
    });
  }
});
