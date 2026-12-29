import { PAYMENT_METHODS, STATE } from './state.js';

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtMoney(val, currency = 'ج.م') {
  const n = Number(val);
  const formatted = Number.isFinite(n)
    ? n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : '0';
  return `${formatted} ${currency}`;
}

export function fmtNum(val, decimals = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isErr ? ' err' : ''}`;
  clearTimeout(window.__tgToastTimer);
  window.__tgToastTimer = setTimeout(() => el.classList.remove('show'), 3800);
}

export function openModal(html) {
  const bd = document.getElementById('modal-backdrop');
  const box = document.getElementById('modal-box');
  if (!bd || !box) return;
  box.innerHTML = html;
  bd.classList.add('open');
}

export function closeModal() {
  document.getElementById('modal-backdrop')?.classList.remove('open');
}

export function paymentMethodOptions(selected = '') {
  const list = STATE.bootstrap?.paymentMethods || PAYMENT_METHODS;
  return list
    .map((m) => `<option value="${esc(m)}" ${m === selected ? 'selected' : ''}>${esc(m)}</option>`)
    .join('');
}

export function applyThemeAndLang() {
  document.documentElement.setAttribute('data-theme', STATE.theme);
  document.documentElement.setAttribute('lang', STATE.lang);
  document.documentElement.setAttribute('dir', STATE.lang === 'en' ? 'ltr' : 'rtl');
  const langBtn = document.getElementById('btn-lang');
  const themeBtn = document.getElementById('btn-theme');
  const navLbl = document.getElementById('nav-group-label');
  const brandSub = document.getElementById('brand-sub');
  const refBtn = document.getElementById('btn-refresh');
  if (langBtn) langBtn.textContent = STATE.lang === 'ar' ? 'EN' : 'عربي';
  if (themeBtn) themeBtn.textContent = STATE.theme === 'dark' ? '☀️' : '🌙';
  if (navLbl) navLbl.textContent = STATE.lang === 'en' ? 'Navigation' : 'القائمة الرئيسية';
  if (brandSub) brandSub.textContent = STATE.lang === 'en' ? 'Unified Operations Platform' : 'منصة الإدارة الموحّدة';
  if (refBtn) refBtn.textContent = STATE.lang === 'en' ? '↻ Refresh' : '↻ تحديث';
}

export function privateFileBtn(fileId, label = '🔒 عرض') {
  if (!fileId) return '—';
  return `<button type="button" class="btn btn-sm" data-private-file-id="${esc(fileId)}">${esc(label)}</button>`;
}
