import { icon } from './icons.js';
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

export function openImageLightbox({ imageUrl, titleAr = '', titleEn = '', asin = '', amazonUrl = '' }) {
  if (!imageUrl || !(/^(https:\/\/|\/api\/amazon\/image\/)/i.test(imageUrl))) return;
  const safeAmazon = amazonUrl && /^https:\/\/www\.amazon\./i.test(amazonUrl) ? amazonUrl : '';
  openModal(`
    <div class="card-head">
      <div style="min-width:0;">
        <h3 class="card-title" style="margin:0;">${esc(titleAr || titleEn || 'معاينة المنتج')}</h3>
        ${titleAr && titleEn && titleAr !== titleEn ? `<div class="en" dir="ltr" style="font-size:12px; color:var(--muted); margin-top:2px;">${esc(titleEn)}</div>` : ''}
      </div>
      <button type="button" class="btn btn-sm" data-close-modal="1">${icon('x', 15)} إغلاق</button>
    </div>
    <div class="lightbox-stage">
      <img src="${esc(imageUrl)}" alt="${esc(titleAr || titleEn || asin)}" class="lightbox-img" />
    </div>
    <div class="lightbox-footer">
      ${asin ? `<span class="badge en">ASIN: ${esc(asin)}</span>` : '<span></span>'}
      <div class="actions-row">
        ${safeAmazon ? `<a class="btn btn-sm btn-primary" href="${esc(safeAmazon)}" target="_blank" rel="noopener noreferrer">${icon('externalLink', 14)} فتح على أمازون</a>` : ''}
      </div>
    </div>
  `);
}

export function paymentMethodOptions(selected = '') {
  const list = STATE.bootstrap?.paymentMethods || PAYMENT_METHODS;
  return list
    .map((m) => `<option value="${esc(m)}" ${m === selected ? 'selected' : ''}>${esc(m)}</option>`)
    .join('');
}

export function applyThemeAndLang() {
  const isEn = STATE.lang === 'en';
  document.documentElement.setAttribute('data-theme', STATE.theme);
  document.documentElement.setAttribute('lang', STATE.lang);
  document.documentElement.setAttribute('dir', isEn ? 'ltr' : 'rtl');
  document.body.classList.toggle('sb-collapsed', Boolean(STATE.sidebarCollapsed));
  document.title = isEn ? 'Totos Group — Operations Platform' : 'Totos Group — منصة الإدارة والعمليات';

  const setText = (id, ar, en) => {
    const el = document.getElementById(id);
    if (el) el.textContent = isEn ? en : ar;
  };
  const setHtml = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };

  setText('btn-lang-label', 'EN', 'عربي');
  setHtml('btn-theme', STATE.theme === 'dark' ? icon('sun', 17) : icon('moon', 17));
  setText('nav-group-label', 'القائمة الرئيسية', 'NAVIGATION');
  setText('div-group-label', 'القطاعات', 'DIVISIONS');
  setText('brand-sub', 'منصة الإدارة الموحّدة', 'Unified Operations Suite');
  setText('btn-refresh-label', 'تحديث', 'Refresh');
  setText('hero-title', 'مرحباً بك في منصة Totos Group', 'Welcome to Totos Group Platform');
  setText(
    'hero-desc',
    'منصة موحّدة معزولة الصلاحيات لإدارة الشركة الأم (الموارد البشرية والتدقيق)، متجر أمازون وفريق المشتريات ونظام الإدارة 2027، أسطول السكوتر، العقارات، ووحدات الضيافة.',
    'Unified, role-isolated operations platform for Corporate HR & Audit, Amazon Store & Procurement, Scooter Fleet, Property, and Lodge divisions.'
  );
  setText('btn-hero-signin-label', 'تسجيل الدخول بحساب Google', 'Sign in with Google');
  setText('kpi-lbl-1', 'القطاعات النشطة', 'Active Divisions');
  setText('kpi-lbl-2', 'متجر أمازون', 'Amazon Store');
  setText('kpi-lbl-3', 'السكوتر والعقارات والضيافة', 'Scooter, Property & Lodge');
  setText('kpi-lbl-4', 'الريسيتات والمستندات', 'Receipts & Documents');
}

export function privateFileBtn(fileId, label = 'عرض خاص') {
  if (!fileId) return '—';
  return `<button type="button" class="btn btn-sm" data-private-file-id="${esc(fileId)}">${icon('lock', 13)} ${esc(label)}</button>`;
}
