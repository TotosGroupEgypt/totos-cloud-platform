import {
  doGoogleSignIn,
  doSignOut,
  getAuthInstance,
  handleAuthChanges,
  initFirebaseClient,
  viewPrivateFile,
} from './core/api.js';
import { NAV_ITEMS, STATE } from './core/state.js';
import { applyThemeAndLang, closeModal, esc, toast } from './core/utils.js';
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

function renderNav() {
  const list = document.getElementById('nav-list');
  const items = NAV_ITEMS[STATE.division] || [];
  list.innerHTML = items
    .map(
      (it) => `
      <button class="nav-item ${STATE.page === it.id ? 'active' : ''}" data-page="${it.id}">
        <span>${STATE.lang === 'en' ? it.labelEn : it.labelAr}</span>
      </button>`
    )
    .join('');
  list.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      STATE.page = btn.dataset.page;
      document.getElementById('sidebar')?.classList.remove('open');
      renderNav();
      loadCurrentPage();
    };
  });
  document.querySelectorAll('.div-pill[data-div]').forEach((b) => {
    b.classList.toggle('active', b.dataset.div === STATE.division);
  });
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

  root.innerHTML = `<div class="card">⏳ جاري التحميل...</div>`;
  try {
    await handler(root);
  } catch (err) {
    root.innerHTML = `<div class="card"><strong style="color:var(--danger);">⚠️ ${esc(err.message)}</strong></div>`;
  }
}

async function init() {
  applyThemeAndLang();
  renderNav();

  document.getElementById('btn-menu').onclick = () => document.getElementById('sidebar').classList.toggle('open');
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
    const auth = getAuthInstance();
    const authBtn = document.getElementById('btn-auth-action');
    if (authBtn) {
      authBtn.textContent = auth?.currentUser
        ? STATE.lang === 'en'
          ? 'Sign Out'
          : 'تسجيل الخروج'
        : STATE.lang === 'en'
          ? 'Sign in with Google'
          : 'تسجيل الدخول بحساب Google';
    }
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
      document.getElementById('sidebar')?.classList.remove('open');
      closeModal();
    }
  });
  document.addEventListener('click', (e) => {
    const sidebar = document.getElementById('sidebar');
    if (
      sidebar?.classList.contains('open') &&
      !e.target.closest?.('#sidebar') &&
      !e.target.closest?.('#btn-menu')
    ) {
      sidebar.classList.remove('open');
    }
    if (e.target.closest?.('[data-close-modal]')) {
      closeModal();
      return;
    }
    const btn = e.target.closest?.('[data-private-file-id]');
    if (btn && btn.dataset.privateFileId) {
      viewPrivateFile(btn.dataset.privateFileId);
    }
  });

  document.querySelectorAll('.div-pill[data-div]').forEach((btn) => {
    btn.onclick = () => {
      STATE.division = btn.dataset.div;
      STATE.page = NAV_ITEMS[STATE.division][0].id;
      document.getElementById('sidebar')?.classList.remove('open');
      renderNav();
      loadCurrentPage();
    };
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
    if (!fbUser) {
      document.getElementById('user-chip').textContent =
        STATE.lang === 'en' ? 'Not signed in' : 'غير مسجّل الدخول';
      authBtn.textContent =
        STATE.lang === 'en' ? 'Sign in with Google' : 'تسجيل الدخول بحساب Google';
      return;
    }
    try {
      await loadBootstrap();
      await loadCurrentPage();
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('بانتظار موافقة') || msg.includes('موقوف')) {
        const root = document.getElementById('app-content');
        document.getElementById('user-chip').innerHTML = `<strong>${esc(fbUser.displayName || fbUser.email || 'مستخدم')}</strong><br/><span class="en">${esc(fbUser.email || '')}</span>`;
        authBtn.textContent = STATE.lang === 'en' ? 'Sign Out' : 'تسجيل الخروج';
        if (root) {
          root.innerHTML = `<div class="card" style="text-align:center; padding:32px;">
            <h3 style="margin:0 0 8px;">⏳ ${esc(msg)}</h3>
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
