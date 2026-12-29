import {
  doGoogleSignIn,
  doSignOut,
  getAuthInstance,
  handleAuthChanges,
  initFirebaseClient,
  viewPrivateFile,
} from './core/api.js';
import { icon } from './core/icons.js';
import { DIVISIONS, NAV_ITEMS, STATE } from './core/state.js';
import { applyThemeAndLang, closeModal, esc, openImageLightbox, toast } from './core/utils.js';
import { loadBootstrap, renderAdmin, renderHome, renderHr } from './modules/core.js';
import {
  renderCustody,
  renderMgmt2027,
  renderOps,
  renderPickup,
  renderReceiving,
  renderShopping,
  renderWarehouse,
} from './modules/amazon.js';
import {
  renderScooterExpenses,
  renderScooterFleet,
  renderScooterFuel,
  renderScooterLicenses,
  renderScooterMaintenance,
  renderScooterParts,
  renderScooterSettings,
} from './modules/scooter.js';
import {
  renderPropertyContracts,
  renderPropertyDocs,
  renderPropertyRents,
  renderPropertyUnits,
} from './modules/property.js';
import {
  renderLodgeBookings,
  renderLodgeExpenses,
  renderLodgeUnits,
} from './modules/lodge.js';

window.__closeModal = closeModal;
window.__viewPrivateFile = viewPrivateFile;

const PAGE_HANDLERS = {
  home: renderHome,
  hr: renderHr,
  admin: renderAdmin,
  ops: renderOps,
  shopping: renderShopping,
  custody: renderCustody,
  receiving: renderReceiving,
  warehouse: renderWarehouse,
  pickup: renderPickup,
  mgmt2027: renderMgmt2027,
  scooter_fleet: renderScooterFleet,
  scooter_fuel: renderScooterFuel,
  scooter_maintenance: renderScooterMaintenance,
  scooter_expenses: renderScooterExpenses,
  scooter_parts: renderScooterParts,
  scooter_licenses: renderScooterLicenses,
  scooter_settings: renderScooterSettings,
  property_units: renderPropertyUnits,
  property_contracts: renderPropertyContracts,
  property_rents: renderPropertyRents,
  property_docs: renderPropertyDocs,
  lodge_units: renderLodgeUnits,
  lodge_bookings: renderLodgeBookings,
  lodge_expenses: renderLodgeExpenses,
};

function setSidebarOpen(open) {
  document.getElementById('sidebar')?.classList.toggle('open', open);
  document.getElementById('sidebar-backdrop')?.classList.toggle('open', open);
}

function renderDivisions() {
  const wrap = document.getElementById('div-switcher');
  if (!wrap) return;
  const isEn = STATE.lang === 'en';
  wrap.innerHTML = DIVISIONS.map(
    (d) => `
    <button type="button" class="div-pill ${STATE.division === d.id ? 'active' : ''}" data-div="${d.id}" title="${esc(isEn ? d.nameEn : d.nameAr)}">
      ${icon(d.icon, 17)}
      <span class="div-pill-label">${esc(isEn ? d.nameEn : d.nameAr)}</span>
    </button>`
  ).join('');
  wrap.querySelectorAll('.div-pill[data-div]').forEach((btn) => {
    btn.onclick = () => {
      STATE.division = btn.dataset.div;
      STATE.page = NAV_ITEMS[STATE.division][0].id;
      setSidebarOpen(false);
      renderNav();
      loadCurrentPage();
    };
  });
  const activeDiv = DIVISIONS.find((d) => d.id === STATE.division);
  const chip = document.getElementById('topbar-div-chip');
  if (chip && activeDiv) {
    chip.textContent = isEn ? activeDiv.nameEn : activeDiv.nameAr;
  }
}

function renderMobileBottomNav() {
  const bar = document.getElementById('mobile-bottom-nav');
  if (!bar) return;
  const isEn = STATE.lang === 'en';
  const items = (NAV_ITEMS[STATE.division] || []).slice(0, 4);
  bar.innerHTML = `
    ${items
      .map(
        (it) => `
      <button type="button" class="mob-nav-btn ${STATE.page === it.id ? 'active' : ''}" data-mob-page="${it.id}">
        ${icon(it.icon, 19)}
        <span>${esc(isEn ? it.shortEn : it.shortAr)}</span>
      </button>`
      )
      .join('')}
    <button type="button" class="mob-nav-btn" id="btn-mob-more">
      ${icon('menu', 19)}
      <span>${isEn ? 'More' : 'المزيد'}</span>
    </button>
  `;
  bar.querySelectorAll('[data-mob-page]').forEach((btn) => {
    btn.onclick = () => {
      STATE.page = btn.dataset.mobPage;
      setSidebarOpen(false);
      renderNav();
      loadCurrentPage();
    };
  });
  const moreBtn = document.getElementById('btn-mob-more');
  if (moreBtn) moreBtn.onclick = () => setSidebarOpen(true);
}

function renderNav() {
  renderDivisions();
  const list = document.getElementById('nav-list');
  const items = NAV_ITEMS[STATE.division] || [];
  const kpis = STATE.bootstrap?.kpis || {};
  const isEn = STATE.lang === 'en';
  list.innerHTML = items
    .map((it) => {
      const count = it.badgeKey ? Number(kpis[it.badgeKey] || 0) : 0;
      const label = isEn ? it.labelEn : it.labelAr;
      return `
      <button type="button" class="nav-item ${STATE.page === it.id ? 'active' : ''}" data-page="${it.id}" title="${esc(label)}">
        ${icon(it.icon, 18)}
        <span class="nav-label">${esc(label)}</span>
        ${count > 0 ? `<span class="nav-badge">${count}</span>` : ''}
      </button>`;
    })
    .join('');
  list.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      STATE.page = btn.dataset.page;
      setSidebarOpen(false);
      renderNav();
      loadCurrentPage();
    };
  });
  renderMobileBottomNav();
}

function updateAuthControls(fbUser) {
  const isEn = STATE.lang === 'en';
  const authBtn = document.getElementById('btn-auth-action');
  const chip = document.getElementById('user-chip');
  const avatar = document.getElementById('user-avatar');
  if (!fbUser) {
    if (chip) chip.textContent = isEn ? 'Not signed in' : 'غير مسجّل الدخول';
    if (avatar) avatar.textContent = 'TG';
    if (authBtn) {
      authBtn.innerHTML = `${icon('logIn', 15)} <span>${isEn ? 'Sign in with Google' : 'تسجيل الدخول بحساب Google'}</span>`;
    }
    return;
  }
  const name = fbUser.displayName || fbUser.email || 'User';
  if (chip) {
    chip.innerHTML = `<strong>${esc(name)}</strong><span class="en">${esc(fbUser.email || '')}</span>`;
  }
  if (avatar) {
    if (fbUser.photoURL && /^https:\/\//i.test(fbUser.photoURL)) {
      avatar.innerHTML = `<img src="${esc(fbUser.photoURL)}" alt="" />`;
    } else {
      avatar.textContent = name.slice(0, 2).toUpperCase();
    }
  }
  if (authBtn) {
    authBtn.innerHTML = `${icon('logOut', 15)} <span>${isEn ? 'Sign Out' : 'تسجيل الخروج'}</span>`;
  }
}

async function loadCurrentPage() {
  const auth = getAuthInstance();
  const root = document.getElementById('app-content');
  const activeItem = (NAV_ITEMS[STATE.division] || []).find((i) => i.id === STATE.page);
  document.getElementById('page-title').textContent = activeItem
    ? STATE.lang === 'en'
      ? activeItem.labelEn
      : activeItem.labelAr
    : 'Totos Group';

  if (!auth?.currentUser) return;
  const handler = PAGE_HANDLERS[STATE.page];
  if (!handler) return;

  root.innerHTML = `<div class="card" style="text-align:center; padding:32px; color:var(--muted);">جاري التحميل...</div>`;
  try {
    await handler(root);
  } catch (err) {
    root.innerHTML = `<div class="card"><strong style="color:var(--danger);">${esc(err.message)}</strong></div>`;
  }
}

async function init() {
  applyThemeAndLang();
  renderNav();

  document.getElementById('btn-menu').onclick = () => {
    const sb = document.getElementById('sidebar');
    setSidebarOpen(!sb?.classList.contains('open'));
  };
  document.getElementById('sidebar-backdrop').onclick = () => setSidebarOpen(false);
  document.getElementById('btn-sb-collapse').onclick = () => {
    STATE.sidebarCollapsed = !STATE.sidebarCollapsed;
    localStorage.setItem('tg_sb_col', STATE.sidebarCollapsed ? '1' : '0');
    applyThemeAndLang();
  };

  document.getElementById('btn-lang').onclick = () => {
    STATE.lang = STATE.lang === 'ar' ? 'en' : 'ar';
    localStorage.setItem('tg_lang', STATE.lang);
    applyThemeAndLang();
    renderNav();
    const activeItem = (NAV_ITEMS[STATE.division] || []).find((i) => i.id === STATE.page);
    if (activeItem) {
      document.getElementById('page-title').textContent =
        STATE.lang === 'en' ? activeItem.labelEn : activeItem.labelAr;
    }
    updateAuthControls(STATE.fbUser);
  };

  document.getElementById('btn-theme').onclick = () => {
    STATE.theme = STATE.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('tg_theme', STATE.theme);
    applyThemeAndLang();
  };
  document.getElementById('btn-refresh').onclick = () => loadCurrentPage();
  document.getElementById('modal-backdrop').onclick = (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setSidebarOpen(false);
      document.querySelectorAll('.order-menu-wrap.open').forEach((el) => el.classList.remove('open'));
      closeModal();
    }
  });

  document.addEventListener('click', (e) => {
    const sidebar = document.getElementById('sidebar');
    if (
      sidebar?.classList.contains('open') &&
      !e.target.closest?.('#sidebar') &&
      !e.target.closest?.('#btn-menu') &&
      !e.target.closest?.('#btn-mob-more')
    ) {
      setSidebarOpen(false);
    }
    if (!e.target.closest?.('.order-menu-wrap')) {
      document.querySelectorAll('.order-menu-wrap.open').forEach((el) => el.classList.remove('open'));
    }
    if (e.target.closest?.('[data-close-modal]')) {
      closeModal();
      return;
    }
    const zoomEl = e.target.closest?.('[data-zoom-img]');
    if (zoomEl && zoomEl.dataset.zoomImg) {
      openImageLightbox({
        imageUrl: zoomEl.dataset.zoomImg,
        titleAr: zoomEl.dataset.zoomAr || '',
        titleEn: zoomEl.dataset.zoomEn || '',
        asin: zoomEl.dataset.zoomAsin || '',
        amazonUrl: zoomEl.dataset.zoomUrl || '',
      });
      return;
    }
    const btn = e.target.closest?.('[data-private-file-id]');
    if (btn && btn.dataset.privateFileId) {
      viewPrivateFile(btn.dataset.privateFileId);
    }
  });

  await initFirebaseClient();

  const authBtn = document.getElementById('btn-auth-action');
  const heroBtn = document.getElementById('btn-hero-signin');
  const triggerSignIn = async () => {
    const auth = getAuthInstance();
    if (auth?.currentUser) {
      await doSignOut();
      toast('تم تسجيل الخروج');
      window.location.reload();
    } else {
      await doGoogleSignIn();
    }
  };
  authBtn.onclick = triggerSignIn;
  if (heroBtn) heroBtn.onclick = triggerSignIn;

  handleAuthChanges(async (fbUser) => {
    STATE.fbUser = fbUser;
    updateAuthControls(fbUser);
    if (!fbUser) return;
    try {
      await loadBootstrap();
      renderNav();
      await loadCurrentPage();
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('بانتظار موافقة') || msg.includes('موقوف')) {
        const root = document.getElementById('app-content');
        if (root) {
          root.innerHTML = `<div class="card" style="text-align:center; padding:32px;">
            <h3 style="margin:0 0 8px;">${esc(msg)}</h3>
            <p style="color:var(--muted); margin:0;">تم تسجيل دخولك بنجاح، يرجى التواصل مع مدير النظام لتفعيل حسابك وتحديد القطاع والصلاحيات.</p>
          </div>`;
        }
      } else {
        toast(msg, true);
      }
    }
  });
}

init();
