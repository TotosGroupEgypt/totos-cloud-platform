import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

let auth = null;
let db = null;

const STATE = {
  user: null,
  fbUser: null,
  bootstrap: null,
  division: 'totos_corporate',
  page: 'home',
  lang: localStorage.getItem('tg_lang') || 'ar',
  theme: localStorage.getItem('tg_theme') || 'light',
  mgmtTab: 'safet',
  hrTab: 'employees',
  returnSearch: '',
  cache: {},
};

const NAV_ITEMS = {
  totos_corporate: [
    { id: 'home', labelAr: '🏠 الرئيسية والملخص', labelEn: '🏠 Executive Home' },
    { id: 'hr', labelAr: '👥 الموارد البشرية (HR)', labelEn: '👥 Corporate HR' },
    { id: 'admin', labelAr: '🛡️ الإدارة والصلاحيات والتدقيق', labelEn: '🛡️ Admin, RBAC & Audit' },
  ],
  totos_amazon_store: [
    { id: 'ops', labelAr: '📥 طلبات أمازون والتشغيل', labelEn: '📥 Amazon Orders & Ops' },
    { id: 'shopping', labelAr: '🛒 قائمة فريق المشتريات', labelEn: '🛒 Procurement List' },
    { id: 'custody', labelAr: '💵 العهدة والريسيتات', labelEn: '💵 Custody & Receipts' },
    { id: 'receiving', labelAr: '📦 الاستلام الصباحي', labelEn: '📦 Morning Receiving' },
    { id: 'warehouse', labelAr: '🏭 المخزن والباركود', labelEn: '🏭 Warehouse & Barcodes' },
    { id: 'pickup', labelAr: '🚚 PickUp اليومي', labelEn: '🚚 Daily PickUp' },
    { id: 'mgmt2027', labelAr: '📊 نظام الإدارة 2027', labelEn: '📊 Management 2027' },
  ],
};

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(msg, isErr = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `toast show${isErr ? ' err' : ''}`;
  clearTimeout(window.__tgToastTimer);
  window.__tgToastTimer = setTimeout(() => el.classList.remove('show'), 3600);
}

function handleFirestoreError(error, operationType, path) {
  const u = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid || null,
      email: u?.email || null,
      emailVerified: u?.emailVerified ?? null,
      isAnonymous: u?.isAnonymous ?? null,
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

function showBrowserSigninFallback() {
  const link = document.getElementById('open-browser-signin');
  if (!link) return;
  const url = new URL(window.location.href);
  if (url.hostname === '127.0.0.1') url.hostname = 'localhost';
  link.href = url.toString();
  link.style.display = 'inline-flex';
}

async function doGoogleSignIn() {
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === '127.0.0.1') {
    standaloneUrl.hostname = 'localhost';
    window.location.replace(standaloneUrl.toString());
    return null;
  }
  if (window.self !== window.top) showBrowserSigninFallback();
  try {
    const res = await signInWithPopup(auth, new GoogleAuthProvider());
    toast('تم تسجيل الدخول بنجاح ✅');
    return res.user;
  } catch (err) {
    const code = err?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/unauthorized-domain'
    ) {
      showBrowserSigninFallback();
    }
    toast(`تعذر تسجيل الدخول: ${err?.message || code}`, true);
    return null;
  }
}

async function api(path, options = {}) {
  if (!auth?.currentUser) {
    const u = await doGoogleSignIn();
    if (!u) throw new Error('يجب تسجيل الدخول للمتابعة.');
  }
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res.json().catch(() => ({ success: false, error: 'استجابة غير صالحة من السيرفر.' }));
  if (!res.ok || data.success === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.readAsDataURL(file);
  });
}

async function uploadPrivateFile(file, division, requiredPerm) {
  if (!file) return '';
  const dataUrl = await readFileAsDataUrl(file);
  const res = await api('/api/files', {
    method: 'POST',
    body: { fileName: file.name, mimeType: file.type || 'image/jpeg', dataUrl, division, requiredPerm },
  });
  return res.fileId;
}

async function viewPrivateFile(fileId) {
  try {
    const res = await api(`/api/files/${encodeURIComponent(fileId)}`);
    openModal(`
      <div class="card-head">
        <h3 class="card-title">🔒 ${esc(res.fileName)}</h3>
        <button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button>
      </div>
      ${res.mimeType.startsWith('image/')
        ? `<img src="${esc(res.dataUrl)}" style="width:100%; border-radius:10px; border:1px solid var(--border);" />`
        : `<a class="btn btn-primary" href="${esc(res.dataUrl)}" download="${esc(res.fileName)}">تحميل الملف</a>`}
    `);
  } catch (err) {
    toast(err.message, true);
  }
}

function openModal(html) {
  const bd = document.getElementById('modal-backdrop');
  const box = document.getElementById('modal-box');
  box.innerHTML = html;
  bd.classList.add('open');
}

function closeModal() {
  document.getElementById('modal-backdrop')?.classList.remove('open');
}
window.__closeModal = closeModal;
window.__viewPrivateFile = viewPrivateFile;

function applyThemeAndLang() {
  document.documentElement.setAttribute('data-theme', STATE.theme);
  document.documentElement.setAttribute('lang', STATE.lang);
  document.documentElement.setAttribute('dir', STATE.lang === 'en' ? 'ltr' : 'rtl');
  document.getElementById('btn-lang').textContent = STATE.lang === 'ar' ? 'EN' : 'عربي';
  document.getElementById('btn-theme').textContent = STATE.theme === 'dark' ? '☀️' : '🌙';
}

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

async function loadBootstrap() {
  const data = await api('/api/bootstrap');
  STATE.bootstrap = data;
  STATE.user = data.user;
  document.getElementById('user-chip').innerHTML = `<strong>${esc(data.user.name)}</strong><br/><span class="en">${esc(data.user.email)} · ${esc(data.user.team)}</span>`;
  document.getElementById('btn-auth-action').textContent = 'تسجيل الخروج';
  return data;
}

async function loadCurrentPage() {
  const root = document.getElementById('app-content');
  if (!auth?.currentUser) return;
  const activeItem = (NAV_ITEMS[STATE.division] || []).find((i) => i.id === STATE.page);
  document.getElementById('page-title').textContent = activeItem
    ? STATE.lang === 'en' ? activeItem.labelEn : activeItem.labelAr
    : 'Totos Group';

  root.innerHTML = `<div class="card">⏳ جاري التحميل...</div>`;
  try {
    if (STATE.page === 'home') await renderHome(root);
    else if (STATE.page === 'hr') await renderHr(root);
    else if (STATE.page === 'admin') await renderAdmin(root);
    else if (STATE.page === 'ops') await renderOps(root);
    else if (STATE.page === 'shopping') await renderShopping(root);
    else if (STATE.page === 'custody') await renderCustody(root);
    else if (STATE.page === 'receiving') await renderReceiving(root);
    else if (STATE.page === 'warehouse') await renderWarehouse(root);
    else if (STATE.page === 'pickup') await renderPickup(root);
    else if (STATE.page === 'mgmt2027') await renderMgmt2027(root);
  } catch (err) {
    root.innerHTML = `<div class="card"><strong style="color:var(--danger);">⚠️ ${esc(err.message)}</strong></div>`;
  }
}

async function renderHome(root) {
  const b = await loadBootstrap();
  const k = b.kpis;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">طلبات قيد المراجعة</div><div class="kpi-val">${k.pendingOrders}</div></div>
      <div class="kpi-card"><div class="kpi-label">مطلوب شراء (فريق المشتريات)</div><div class="kpi-val">${k.purchaseNeeded}</div></div>
      <div class="kpi-card"><div class="kpi-label">بانتظار الاستلام</div><div class="kpi-val">${k.awaitingReceiving}</div></div>
      <div class="kpi-card"><div class="kpi-label">رصيد العهدة الحالي (ج.م)</div><div class="kpi-val">${k.custodyBalance.toFixed(0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">مطالبات Safe-T مفتوحة</div><div class="kpi-val">${k.openSafeT}</div></div>
      <div class="kpi-card"><div class="kpi-label">مهام 2027 مفتوحة</div><div class="kpi-val">${k.openTasks}</div></div>
      <div class="kpi-card"><div class="kpi-label">تنبيهات المخزن</div><div class="kpi-val">${k.lowStock}</div></div>
      <div class="kpi-card"><div class="kpi-label">الموظفون النشطون</div><div class="kpi-val">${k.activeEmployees}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">آخر عمليات سجل التدقيق الموحّد</h3>
        <span class="badge b-orange en">${esc(b.today)}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التوقيت</th><th>القطاع</th><th>المنفّذ</th><th>الإجراء</th><th>الملخص</th></tr></thead>
          <tbody>
            ${(b.recentAudit || []).length
              ? b.recentAudit
                  .map(
                    (l) => `<tr>
                      <td class="en">${esc(l.createdAt?.slice(0, 16).replace('T', ' '))}</td>
                      <td><span class="badge">${esc(l.division)}</span></td>
                      <td>${esc(l.actorName)}</td>
                      <td class="en">${esc(l.action)}</td>
                      <td>${esc(l.summary)}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="5" style="color:var(--muted);">لا توجد عمليات مسجّلة بعد.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderHr(root) {
  const data = await api('/api/hr/overview');
  const pmOpts = (STATE.bootstrap?.paymentMethods || ['تحويل بنكي', 'انستا باي', 'فودافون كاش', 'نقدي'])
    .map((m) => `<option value="${esc(m)}">${esc(m)}</option>`)
    .join('');

  root.innerHTML = `
    <div class="tabs">
      <button class="tab-btn ${STATE.hrTab === 'employees' ? 'active' : ''}" data-ht="employees">الموظفون (${data.employees.length})</button>
      <button class="tab-btn ${STATE.hrTab === 'leaves' ? 'active' : ''}" data-ht="leaves">الإجازات (${data.leaves.length})</button>
      <button class="tab-btn ${STATE.hrTab === 'payroll' ? 'active' : ''}" data-ht="payroll">الرواتب (${data.payroll.length})</button>
      <button class="tab-btn ${STATE.hrTab === 'assets' ? 'active' : ''}" data-ht="assets">العهد العينية (${data.assets.length})</button>
    </div>
    <div class="card" id="hr-tab-body"></div>
  `;

  root.querySelectorAll('[data-ht]').forEach((b) => {
    b.onclick = () => {
      STATE.hrTab = b.dataset.ht;
      renderHr(root);
    };
  });

  const body = root.querySelector('#hr-tab-body');
  if (STATE.hrTab === 'employees') {
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">دليل الموظفين (المستندات خاصة PRIVATE)</h3>
        ${!data.selfServiceOnly ? '<button class="btn btn-primary btn-sm" id="btn-add-emp">+ إضافة موظف</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود</th><th>الاسم</th><th>القطاع</th><th>الوظيفة</th><th>الراتب</th><th>طريقة الصرف</th><th>مستند خاص</th></tr></thead>
          <tbody>
            ${data.employees.length
              ? data.employees
                  .map(
                    (e) => `<tr>
                      <td class="en">${esc(e.empCode)}</td>
                      <td><strong>${esc(e.fullName)}</strong><br/><span class="en" style="font-size:11px;color:var(--muted);">${esc(e.email)}</span></td>
                      <td>${esc(e.division)}</td>
                      <td>${esc(e.jobTitle)}</td>
                      <td class="num">${esc(e.baseSalary)} ج.م</td>
                      <td>${esc(e.payMethod)}</td>
                      <td>${e.idDocFileId ? `<button class="btn btn-sm" onclick="window.__viewPrivateFile('${esc(e.idDocFileId)}')">🔒 عرض</button>` : '—'}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="7" style="color:var(--muted);">لا يوجد موظفون بعد.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    const addBtn = body.querySelector('#btn-add-emp');
    if (addBtn) {
      addBtn.onclick = () => {
        openModal(`
          <div class="card-head"><h3 class="card-title">إضافة موظف جديد</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
          <form id="emp-form" class="grid-2">
            <div class="field"><label>الاسم بالكامل</label><input name="fullName" required /></div>
            <div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" /></div>
            <div class="field"><label>القطاع</label>
              <select name="division">
                <option value="totos_corporate">Totos Group</option>
                <option value="totos_amazon_store">Totos Amazon Store</option>
                <option value="totos_scooter">Totos Scooter</option>
                <option value="totos_property">Totos Property</option>
                <option value="totos_lodge">Totos Lodge</option>
              </select>
            </div>
            <div class="field"><label>المسمى الوظيفي</label><input name="jobTitle" /></div>
            <div class="field"><label>الراتب الأساسي (ج.م)</label><input name="baseSalary" type="number" value="0" /></div>
            <div class="field"><label>طريقة الصرف</label><select name="payMethod">${pmOpts}</select></div>
            <div class="field" style="grid-column:1/-1;"><label>صورة البطاقة / المستند (خاص PRIVATE)</label><input name="idFile" type="file" accept="image/*" /></div>
            <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الموظف</button>
          </form>
        `);
        document.getElementById('emp-form').onsubmit = async (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          try {
            let idDocFileId = '';
            const f = fd.get('idFile');
            if (f && f.size > 0) idDocFileId = await uploadPrivateFile(f, 'totos_corporate', 'hr');
            await api('/api/hr/employees', {
              method: 'POST',
              body: {
                fullName: fd.get('fullName'),
                email: fd.get('email'),
                division: fd.get('division'),
                jobTitle: fd.get('jobTitle'),
                baseSalary: Number(fd.get('baseSalary') || 0),
                payMethod: fd.get('payMethod'),
                idDocFileId,
              },
            });
            closeModal();
            toast('تم حفظ الموظف بنجاح ✅');
            renderHr(root);
          } catch (err) {
            toast(err.message, true);
          }
        };
      };
    }
  } else if (STATE.hrTab === 'leaves') {
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">طلبات الإجازات</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-leave">+ طلب إجازة</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الموظف</th><th>النوع</th><th>من</th><th>إلى</th><th>الأيام</th><th>الحالة</th><th>إجراء</th></tr></thead>
          <tbody>
            ${data.leaves.length
              ? data.leaves
                  .map(
                    (l) => `<tr>
                      <td>${esc(l.empName)}</td>
                      <td>${esc(l.leaveType)}</td>
                      <td class="en">${esc(l.startDate)}</td>
                      <td class="en">${esc(l.endDate)}</td>
                      <td class="num">${esc(l.days)}</td>
                      <td><span class="badge ${l.status === 'مقبولة' ? 'b-green' : l.status === 'مرفوضة' ? 'b-red' : 'b-amber'}">${esc(l.status)}</span></td>
                      <td>${!data.selfServiceOnly && l.status === 'قيد المراجعة'
                        ? `<button class="btn btn-sm btn-primary" data-lv-ok="${esc(l.id)}">قبول</button> <button class="btn btn-sm btn-danger" data-lv-no="${esc(l.id)}">رفض</button>`
                        : '—'}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="7" style="color:var(--muted);">لا توجد طلبات إجازة.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    body.querySelector('#btn-add-leave').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">تقديم طلب إجازة</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
        <form id="leave-form" class="grid-2">
          <div class="field"><label>نوع الإجازة</label><select name="leaveType"><option>إجازة سنوية</option><option>إجازة عارضة</option><option>إجازة مرضية</option></select></div>
          <div class="field"><label>من تاريخ</label><input name="startDate" type="date" value="${esc(STATE.bootstrap?.today || '')}" required /></div>
          <div class="field"><label>إلى تاريخ</label><input name="endDate" type="date" value="${esc(STATE.bootstrap?.today || '')}" required /></div>
          <div class="field" style="grid-column:1/-1;"><label>السبب</label><input name="reason" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">إرسال الطلب</button>
        </form>
      `);
      document.getElementById('leave-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          await api('/api/hr/leaves', {
            method: 'POST',
            body: Object.fromEntries(fd.entries()),
          });
          closeModal();
          toast('تم إرسال طلب الإجازة ✅');
          renderHr(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
    body.querySelectorAll('[data-lv-ok]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/hr/leaves/${b.dataset.lvOk}`, { method: 'PATCH', body: { status: 'مقبولة' } });
        toast('تم قبول الإجازة ✅');
        renderHr(root);
      };
    });
    body.querySelectorAll('[data-lv-no]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/hr/leaves/${b.dataset.lvNo}`, { method: 'PATCH', body: { status: 'مرفوضة' } });
        toast('تم رفض الإجازة');
        renderHr(root);
      };
    });
  } else if (STATE.hrTab === 'payroll') {
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">الرواتب والسلف</h3>
        ${!data.selfServiceOnly ? '<button class="btn btn-primary btn-sm" id="btn-add-pay">+ قيد راتب</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الشهر</th><th>الموظف</th><th>الأساسي</th><th>البدلات/المكافآت</th><th>الخصومات</th><th>الصافي</th><th>الحالة</th></tr></thead>
          <tbody>
            ${data.payroll.length
              ? data.payroll
                  .map(
                    (p) => `<tr>
                      <td class="en">${esc(p.month)}</td>
                      <td>${esc(p.empName)}</td>
                      <td class="num">${esc(p.baseSalary)}</td>
                      <td class="num">${esc((p.allowances || 0) + (p.bonuses || 0))}</td>
                      <td class="num">${esc(p.deductions || 0)}</td>
                      <td class="num"><strong>${esc(p.netSalary)} ج.م</strong></td>
                      <td><span class="badge b-orange">${esc(p.status)}</span></td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="7" style="color:var(--muted);">لا توجد قيود رواتب.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    const btnPay = body.querySelector('#btn-add-pay');
    if (btnPay) {
      btnPay.onclick = () => {
        openModal(`
          <div class="card-head"><h3 class="card-title">إضافة قيد راتب</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
          <form id="pay-form" class="grid-2">
            <div class="field"><label>اسم الموظف</label><input name="empName" required /></div>
            <div class="field"><label>الشهر (YYYY-MM)</label><input name="month" value="${esc((STATE.bootstrap?.today || '').slice(0, 7))}" required /></div>
            <div class="field"><label>الأساسي</label><input name="baseSalary" type="number" value="0" /></div>
            <div class="field"><label>البدلات</label><input name="allowances" type="number" value="0" /></div>
            <div class="field"><label>المكافآت</label><input name="bonuses" type="number" value="0" /></div>
            <div class="field"><label>الخصومات/السلف</label><input name="deductions" type="number" value="0" /></div>
            <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ القيد</button>
          </form>
        `);
        document.getElementById('pay-form').onsubmit = async (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          await api('/api/hr/payroll', { method: 'POST', body: Object.fromEntries(fd.entries()) });
          closeModal();
          toast('تم حفظ قيد الراتب ✅');
          renderHr(root);
        };
      };
    }
  } else {
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">العهد العينية</h3>
        ${!data.selfServiceOnly ? '<button class="btn btn-primary btn-sm" id="btn-add-asset">+ تسليم عهدة</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الموظف</th><th>نوع العهدة</th><th>الوصف</th><th>تاريخ التسليم</th><th>الحالة</th></tr></thead>
          <tbody>
            ${data.assets.length
              ? data.assets
                  .map(
                    (a) => `<tr><td>${esc(a.empName)}</td><td>${esc(a.assetType)}</td><td>${esc(a.description)}</td><td class="en">${esc(a.handoverDate)}</td><td><span class="badge b-green">${esc(a.status)}</span></td></tr>`
                  )
                  .join('')
              : '<tr><td colspan="5" style="color:var(--muted);">لا توجد عهد عينية.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    const btnAsset = body.querySelector('#btn-add-asset');
    if (btnAsset) {
      btnAsset.onclick = () => {
        openModal(`
          <div class="card-head"><h3 class="card-title">تسليم عهدة عينية</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
          <form id="asset-form" class="grid-2">
            <div class="field"><label>اسم الموظف</label><input name="empName" required /></div>
            <div class="field"><label>نوع العهدة</label><input name="assetType" placeholder="هاتف / لابتوب / شريحة" required /></div>
            <div class="field" style="grid-column:1/-1;"><label>الوصف</label><input name="description" /></div>
            <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ</button>
          </form>
        `);
        document.getElementById('asset-form').onsubmit = async (ev) => {
          ev.preventDefault();
          await api('/api/hr/assets', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
          closeModal();
          toast('تم تسجيل العهدة العينية ✅');
          renderHr(root);
        };
      };
    }
  }
}

async function renderAdmin(root) {
  const [usersRes, auditRes] = await Promise.all([api('/api/admin/users'), api('/api/admin/audit')]);
  root.innerHTML = `
    <div class="card">
      <div class="card-head"><h3 class="card-title">إدارة المستخدمين والصلاحيات (RBAC)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>المستخدم</th><th>الفريق</th><th>الحالة</th><th>تحديث سريع</th></tr></thead>
          <tbody>
            ${usersRes.users
              .map(
                (u) => `<tr>
                  <td><strong>${esc(u.name)}</strong><br/><span class="en" style="font-size:11px;color:var(--muted);">${esc(u.email)}</span></td>
                  <td>
                    <select data-u-team="${esc(u.uid)}" style="min-width:120px;">
                      ${Object.keys(usersRes.teamDefaults).map((t) => `<option value="${t}" ${u.team === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                  </td>
                  <td>
                    <select data-u-status="${esc(u.uid)}" style="min-width:100px;">
                      <option value="active" ${u.status === 'active' ? 'selected' : ''}>نشط</option>
                      <option value="suspended" ${u.status === 'suspended' ? 'selected' : ''}>موقوف</option>
                    </select>
                  </td>
                  <td><button class="btn btn-sm btn-primary" data-u-save="${esc(u.uid)}">حفظ</button></td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h3 class="card-title">سجل التدقيق الموحّد (${auditRes.logs.length})</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التوقيت</th><th>القطاع</th><th>المنفّذ</th><th>الإجراء</th><th>التفاصيل</th></tr></thead>
          <tbody>
            ${auditRes.logs
              .map(
                (l) => `<tr>
                  <td class="en">${esc(l.createdAt?.slice(0, 16).replace('T', ' '))}</td>
                  <td><span class="badge">${esc(l.division)}</span></td>
                  <td>${esc(l.actorName)}</td>
                  <td class="en">${esc(l.action)}</td>
                  <td>${esc(l.summary)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-u-save]').forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.uSave;
      const team = root.querySelector(`[data-u-team="${uid}"]`).value;
      const status = root.querySelector(`[data-u-status="${uid}"]`).value;
      try {
        await api(`/api/admin/users/${uid}`, { method: 'PATCH', body: { team, status } });
        toast('تم تحديث صلاحيات المستخدم ✅');
        renderAdmin(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}

async function renderOps(root) {
  const data = await api('/api/amazon/orders');
  root.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">طلبات أمازون مصر (${data.orders.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-new-ord">+ إضافة طلب يدوي</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>صورة</th><th>الأوردر / ASIN</th><th>المنتج</th><th>الكمية</th><th>الشحن قبل</th><th>الحالة</th><th>قرار التشغيل</th></tr></thead>
          <tbody>
            ${data.orders.length
              ? data.orders
                  .map(
                    (o) => `<tr>
                      <td>${o.imageUrl ? `<img class="product-thumb" src="${esc(o.imageUrl)}" alt="" />` : '—'}</td>
                      <td class="en"><strong>${esc(o.orderId)}</strong><br/><span style="color:var(--muted);">${esc(o.asin)}</span></td>
                      <td>${esc(o.productName)}</td>
                      <td class="num">${esc(o.qty)}</td>
                      <td class="en">${esc(o.shipBy)}</td>
                      <td><span class="badge ${o.status === 'مطلوب شراء' ? 'b-orange' : o.status === 'متوفر بالمخزن' || o.status === 'تم الاستلام بالمخزن' ? 'b-green' : 'b-amber'}">${esc(o.status)}</span></td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-sm" data-dec="متوفر بالمخزن" data-id="${esc(o.id)}">بالمخزن</button>
                        <button class="btn btn-sm btn-primary" data-dec="مطلوب شراء" data-id="${esc(o.id)}">شراء</button>
                        <button class="btn btn-sm btn-danger" data-dec="ملغي" data-id="${esc(o.id)}">إلغاء</button>
                      </td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="7" style="color:var(--muted);">لا توجد طلبات مسجّلة بعد.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-new-ord').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">إضافة طلب أمازون</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
      <form id="ord-form" class="grid-2">
        <div class="field"><label>رقم الأوردر</label><input name="orderId" placeholder="408-..." /></div>
        <div class="field"><label>ASIN</label><input name="asin" placeholder="B0..." /></div>
        <div class="field" style="grid-column:1/-1;"><label>اسم المنتج</label><input name="productName" required /></div>
        <div class="field"><label>الكمية</label><input name="qty" type="number" value="1" min="1" /></div>
        <div class="field"><label>تاريخ الشحن</label><input name="shipBy" type="date" value="${esc(STATE.bootstrap?.today || '')}" /></div>
        <div class="field" style="grid-column:1/-1;"><label>ملاحظات التشغيل</label><input name="opsNotes" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الطلب</button>
      </form>
    `);
    document.getElementById('ord-form').onsubmit = async (ev) => {
      ev.preventDefault();
      await api('/api/amazon/orders', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
      closeModal();
      toast('تم إضافة الطلب ✅');
      renderOps(root);
    };
  };
  root.querySelectorAll('[data-dec]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/amazon/orders/${b.dataset.id}/decision`, { method: 'PATCH', body: { status: b.dataset.dec } });
      toast(`تم تحويل الحالة إلى ${b.dataset.dec} ✅`);
      renderOps(root);
    };
  });
}

async function renderShopping(root) {
  const data = await api('/api/amazon/orders');
  const list = data.shoppingList || [];
  root.innerHTML = `
    <div class="card">
      <div class="card-head"><h3 class="card-title">قائمة فريق المشتريات (${list.length} صنف)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>صورة</th><th>ASIN</th><th>المنتج</th><th>الكمية المطلوبة</th><th>الأوردرات</th><th>تأكيد الشراء</th></tr></thead>
          <tbody>
            ${list.length
              ? list
                  .map(
                    (it) => `<tr>
                      <td>${it.imageUrl ? `<img class="product-thumb" src="${esc(it.imageUrl)}" alt="" />` : '—'}</td>
                      <td class="en">${esc(it.asin)}</td>
                      <td><strong>${esc(it.productName)}</strong></td>
                      <td class="num"><strong>${esc(it.totalQty)}</strong></td>
                      <td class="en" style="font-size:11.5px;">${esc(it.orderIds.join(', '))}</td>
                      <td><button class="btn btn-sm btn-primary" data-buy="${esc(it.asin)}" data-qty="${esc(it.totalQty)}">✓ تم الشراء</button></td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="6" style="color:var(--muted);">لا توجد أصناف مطلوبة للشراء حالياً.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-buy]').forEach((b) => {
    b.onclick = async () => {
      await api('/api/amazon/shopping/purchase', { method: 'POST', body: { asin: b.dataset.buy, qty: Number(b.dataset.qty) } });
      toast('تم تأكيد الشراء بواسطة مسئول المشتريات ✅');
      renderShopping(root);
    };
  });
}

async function renderCustody(root) {
  const data = await api('/api/amazon/custody');
  const open = data.shifts.find((s) => s.status === 'مفتوحة / جارية');
  const pmOpts = data.paymentMethods.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">العهدة النشطة</div><div class="kpi-val en">${esc(open?.custodyCode || 'لا توجد')}</div></div>
      <div class="kpi-card"><div class="kpi-label">المبلغ المستلم (ج.م)</div><div class="kpi-val">${(open?.cashReceived || 0).toFixed(0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">إجمالي الريسيتات (ج.م)</div><div class="kpi-val">${(open?.totalSpent || 0).toFixed(0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">المتبقي الحالي (ج.م)</div><div class="kpi-val">${(open?.remainingBalance || 0).toFixed(0)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">سجل العهدة والتحويلات</h3>
        <div style="display:flex; gap:8px;">
          <button class="btn btn-sm btn-primary" id="btn-topup">+ شحن عهدة</button>
          <button class="btn btn-sm" id="btn-exp">+ تسجيل ريسيت</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود</th><th>المسئول</th><th>المستلم</th><th>المصروف</th><th>المتبقي</th><th>طريقة التحويل</th><th>الحالة</th><th>الإثبات</th></tr></thead>
          <tbody>
            ${data.shifts.length
              ? data.shifts
                  .map(
                    (s) => `<tr>
                      <td class="en">${esc(s.custodyCode)}</td>
                      <td>${esc(s.officerName)}</td>
                      <td class="num">${esc(s.cashReceived)}</td>
                      <td class="num">${esc(s.totalSpent)}</td>
                      <td class="num"><strong>${esc(s.remainingBalance)}</strong></td>
                      <td>${esc(s.paymentMethod)}</td>
                      <td><span class="badge ${s.status === 'مفتوحة / جارية' ? 'b-green' : ''}">${esc(s.status)}</span></td>
                      <td>${s.proofFileId ? `<button class="btn btn-sm" onclick="window.__viewPrivateFile('${esc(s.proofFileId)}')">🔒 عرض</button>` : '—'}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="8" style="color:var(--muted);">لا توجد عهد مسجّلة.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-topup').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">شحن عهدة لفريق المشتريات</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
      <form id="topup-form" class="grid-2">
        <div class="field"><label>المبلغ (ج.م)</label><input name="amount" type="number" min="1" required /></div>
        <div class="field"><label>طريقة التحويل</label><select name="paymentMethod">${pmOpts}</select></div>
        <div class="field"><label>اسم مسئول المشتريات</label><input name="officerName" value="فريق المشتريات" /></div>
        <div class="field"><label>صورة التحويل (خاص PRIVATE)</label><input name="proof" type="file" accept="image/*" /></div>
        <div class="field" style="grid-column:1/-1;"><label>ملاحظات</label><input name="notes" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">تأكيد الشحن</button>
      </form>
    `);
    document.getElementById('topup-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        let proofFileId = '';
        const f = fd.get('proof');
        if (f && f.size > 0) proofFileId = await uploadPrivateFile(f, 'totos_amazon_store', 'procurement');
        await api('/api/amazon/custody/topup', {
          method: 'POST',
          body: {
            amount: Number(fd.get('amount')),
            paymentMethod: fd.get('paymentMethod'),
            officerName: fd.get('officerName'),
            notes: fd.get('notes'),
            proofFileId,
          },
        });
        closeModal();
        toast('تم شحن العهدة بنجاح ✅');
        renderCustody(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };
  root.querySelector('#btn-exp').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">تسجيل ريسيت مشتريات</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
      <form id="exp-form" class="grid-2">
        <div class="field"><label>السوبر ماركت</label><input name="store" required /></div>
        <div class="field"><label>قيمة الريسيت (ج.م)</label><input name="amount" type="number" min="1" required /></div>
        <div class="field" style="grid-column:1/-1;"><label>صورة الريسيت (خاص PRIVATE)</label><input name="proof" type="file" accept="image/*" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الريسيت</button>
      </form>
    `);
    document.getElementById('exp-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        let proofFileId = '';
        const f = fd.get('proof');
        if (f && f.size > 0) proofFileId = await uploadPrivateFile(f, 'totos_amazon_store', 'procurement');
        await api('/api/amazon/custody/expense', {
          method: 'POST',
          body: { store: fd.get('store'), amount: Number(fd.get('amount')), proofFileId },
        });
        closeModal();
        toast('تم تسجيل الريسيت وخصمه من العهدة ✅');
        renderCustody(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };
}

async function renderReceiving(root) {
  const data = await api('/api/amazon/orders');
  const list = data.receivingList || [];
  root.innerHTML = `
    <div class="card">
      <div class="card-head"><h3 class="card-title">الاستلام الصباحي (${list.length} طلب بانتظار الاستلام)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الأوردر</th><th>ASIN</th><th>المنتج</th><th>الكمية</th><th>قرار الاستلام</th></tr></thead>
          <tbody>
            ${list.length
              ? list
                  .map(
                    (o) => `<tr>
                      <td class="en">${esc(o.orderId)}</td>
                      <td class="en">${esc(o.asin)}</td>
                      <td>${esc(o.productName)}</td>
                      <td class="num">${esc(o.qty)}</td>
                      <td>
                        <button class="btn btn-sm btn-primary" data-rcv="تم الاستلام بالمخزن" data-id="${esc(o.id)}">✓ استلام سليم</button>
                        <button class="btn btn-sm btn-danger" data-rcv="مطلوب شراء" data-id="${esc(o.id)}">↩ إرجاع للشراء</button>
                      </td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="5" style="color:var(--muted);">لا توجد أصناف بانتظار الاستلام.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-rcv]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/amazon/orders/${b.dataset.id}/decision`, { method: 'PATCH', body: { status: b.dataset.rcv } });
      toast('تم تحديث حالة الاستلام ✅');
      renderReceiving(root);
    };
  });
}

async function renderWarehouse(root) {
  const data = await api('/api/amazon/warehouse');
  root.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">المخزن والباركود (${data.products.length} صنف)</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-wh">+ إضافة صنف</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>SKU / باركود</th><th>المنتج</th><th>الرف</th><th>الرصيد</th><th>الحالة</th><th>حركة سريعة</th></tr></thead>
          <tbody>
            ${data.products.length
              ? data.products
                  .map(
                    (p) => `<tr>
                      <td class="en"><strong>${esc(p.sku)}</strong><br/><span style="color:var(--muted);">${esc(p.barcode || p.asin)}</span></td>
                      <td>${esc(p.nameAr)}</td>
                      <td class="en">${esc(p.shelf)}</td>
                      <td class="num"><strong>${esc(p.stock)}</strong></td>
                      <td><span class="badge ${p.status === 'متوفر' ? 'b-green' : p.status === 'منخفض' ? 'b-amber' : 'b-red'}">${esc(p.status)}</span></td>
                      <td style="white-space:nowrap;">
                        <button class="btn btn-sm btn-primary" data-mv="IN" data-sku="${esc(p.sku)}">+1</button>
                        <button class="btn btn-sm" data-mv="OUT" data-sku="${esc(p.sku)}">-1</button>
                      </td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="6" style="color:var(--muted);">لا توجد أصناف بالمخزن بعد.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-add-wh').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">إضافة صنف للمخزن</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
      <form id="wh-form" class="grid-2">
        <div class="field"><label>الاسم (عربي)</label><input name="nameAr" required /></div>
        <div class="field"><label>SKU</label><input name="sku" /></div>
        <div class="field"><label>الباركود</label><input name="barcode" /></div>
        <div class="field"><label>ASIN</label><input name="asin" /></div>
        <div class="field"><label>الرف</label><input name="shelf" value="A1" /></div>
        <div class="field"><label>الرصيد الابتدائي</label><input name="stock" type="number" value="0" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الصنف</button>
      </form>
    `);
    document.getElementById('wh-form').onsubmit = async (ev) => {
      ev.preventDefault();
      await api('/api/amazon/warehouse/products', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
      closeModal();
      toast('تم حفظ الصنف ✅');
      renderWarehouse(root);
    };
  };
  root.querySelectorAll('[data-mv]').forEach((b) => {
    b.onclick = async () => {
      await api('/api/amazon/warehouse/move', { method: 'POST', body: { sku: b.dataset.sku, action: b.dataset.mv, qty: 1 } });
      toast('تم تحديث الرصيد ✅');
      renderWarehouse(root);
    };
  });
}

async function renderPickup(root) {
  const data = await api('/api/amazon/mgmt2027');
  const p = data.todayPickup;
  root.innerHTML = `
    ${data.isFriday ? `<div class="card" style="background:#fee2e2; color:#991b1b; font-weight:700; text-align:center;">🔴 اليوم الجمعة — Day Off (لا يتم تسجيل أوردرات أو مرتجعات)</div>` : ''}
    <div class="pickup-otp-card">
      <div style="font-size:13px; color:var(--muted);">كود استلام اليوم (OTP) — <span class="en">${esc(data.today)}</span></div>
      <div class="pickup-otp-code">${esc(p.otp || '------')}</div>
      <span class="badge ${p.status === 'Done' ? 'b-green' : p.status === 'Day Off' ? 'b-red' : 'b-orange'}">${esc(p.status)}</span>
    </div>
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">#الاوردرات (اليوم فقط)</div><div class="kpi-val">${(p.ordersScanned || []).length}</div></div>
      <div class="kpi-card"><div class="kpi-label">المرتجعات (اليوم فقط)</div><div class="kpi-val">${p.returnsCount || 0}</div></div>
    </div>
  `;
}

async function renderMgmt2027(root) {
  const data = await api('/api/amazon/mgmt2027');
  const tabs = [
    ['safet', '🛡️ Safe-T'],
    ['task_calendar', '🗓️ Task Calendar'],
    ['returns', '↩️ Returns'],
    ['deduction', '➖ Deduction'],
    ['products', '📦 Products'],
  ];
  root.innerHTML = `
    <div class="tabs">
      ${tabs.map(([k, lbl]) => `<button class="tab-btn ${STATE.mgmtTab === k ? 'active' : ''}" data-mt="${k}">${lbl} (${(data.tabs[k] || []).length})</button>`).join('')}
    </div>
    <div class="card" id="mgmt-body"></div>
  `;
  root.querySelectorAll('[data-mt]').forEach((b) => {
    b.onclick = () => {
      STATE.mgmtTab = b.dataset.mt;
      renderMgmt2027(root);
    };
  });
  const body = root.querySelector('#mgmt-body');
  const rows = data.tabs[STATE.mgmtTab] || [];

  if (STATE.mgmtTab === 'safet') {
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">مطالبات Safe-T (مرتّبة بالأقرب والأكثر إلحاحاً)</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-m27">+ مطالبة Safe-T</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Order ID</th><th>Claim ID</th><th>تاريخ المتابعة</th><th>Days Left</th><th>الحالة</th><th>الرابط</th></tr></thead>
          <tbody>
            ${rows.length
              ? rows
                  .map(
                    (r) => `<tr>
                      <td class="en">${esc(r.orderId)}</td>
                      <td class="en">${esc(r.claimId)}</td>
                      <td class="en"><input type="date" value="${esc(r.date)}" data-st-date="${esc(r.id)}" style="width:140px;" /></td>
                      <td class="num"><strong>${esc(r.daysLeft)}</strong></td>
                      <td>
                        <select data-st-sel="${esc(r.id)}" style="width:145px;">
                          ${['Open', 'Action Required', 'Under Review', 'Granted', 'Denied'].map((s) => `<option value="${s}" ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                        </select>
                      </td>
                      <td>${r.claimId ? `<a class="btn btn-sm" href="https://sellercentral.amazon.eg/safet-claims/claim/${encodeURIComponent(r.claimId)}" target="_blank" rel="noopener">🔗</a>` : '—'}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="6" style="color:var(--muted);">لا توجد مطالبات Safe-T.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    body.querySelectorAll('[data-st-sel]').forEach((s) => {
      s.onchange = async () => {
        await api(`/api/amazon/mgmt2027/${s.dataset.stSel}`, { method: 'PATCH', body: { status: s.value } });
        toast('تم تحديث حالة Safe-T ومزامنة المهام ✅');
        renderMgmt2027(root);
      };
    });
    body.querySelectorAll('[data-st-date]').forEach((inp) => {
      inp.onchange = async () => {
        await api(`/api/amazon/mgmt2027/${inp.dataset.stDate}`, { method: 'PATCH', body: { date: inp.value } });
        toast('تم تحديث التاريخ والتحويل تلقائياً إلى Under Review ✅');
        renderMgmt2027(root);
      };
    });
    body.querySelector('#btn-add-m27').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إضافة مطالبة Safe-T</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
        <form id="m27-form" class="grid-2">
          <div class="field"><label>Order ID</label><input name="orderId" required /></div>
          <div class="field"><label>Claim ID</label><input name="claimId" /></div>
          <div class="field" style="grid-column:1/-1;"><label>السبب / ملاحظة</label><input name="note" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ (تاريخ المتابعة +2 يوم)</button>
        </form>
      `);
      document.getElementById('m27-form').onsubmit = async (ev) => {
        ev.preventDefault();
        await api('/api/amazon/mgmt2027/safet', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
        closeModal();
        toast('تم فتح مطالبة Safe-T وإنشاء مهمة المتابعة ✅');
        renderMgmt2027(root);
      };
    };
  } else if (STATE.mgmtTab === 'returns') {
    const q = STATE.returnSearch.trim().toLowerCase();
    const visible = q ? rows.filter((r) => String(r.orderId || '').toLowerCase().includes(q)) : rows.filter((r) => !r.confirmed);
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">المرتجعات (${visible.length})</h3>
        <div style="display:flex; gap:8px;">
          <input id="ret-q" placeholder="بحث برقم الأوردر (يظهر المؤكد أيضاً)" value="${esc(STATE.returnSearch)}" style="width:220px;" />
          <button class="btn btn-primary btn-sm" id="btn-add-ret">+ مرتجع</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>Order ID</th><th>الحالة</th><th>تأكيد</th></tr></thead>
          <tbody>
            ${visible.length
              ? visible
                  .map(
                    (r) => `<tr>
                      <td class="en">${esc(r.date)}</td>
                      <td class="en">${esc(r.orderId)}</td>
                      <td><span class="badge ${r.confirmed ? 'b-green' : 'b-amber'}">${esc(r.status)}</span></td>
                      <td>${!r.confirmed ? `<button class="btn btn-sm btn-primary" data-rc="${esc(r.id)}">✓ تأكيد المرتجع</button>` : '✅ مؤكد'}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="4" style="color:var(--muted);">لا توجد مرتجعات مطابقة.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    body.querySelector('#ret-q').oninput = (ev) => {
      STATE.returnSearch = ev.target.value;
      renderMgmt2027(root);
    };
    body.querySelectorAll('[data-rc]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/amazon/mgmt2027/${b.dataset.rc}`, { method: 'PATCH', body: { confirmed: true } });
        toast('تم تأكيد المرتجع وإغلاق مهمة المتابعة ✅');
        renderMgmt2027(root);
      };
    });
    body.querySelector('#btn-add-ret').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إضافة مرتجع</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
        <form id="ret-form" class="grid-2">
          <div class="field"><label>Order ID</label><input name="orderId" required /></div>
          <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(STATE.bootstrap?.today || '')}" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ</button>
        </form>
      `);
      document.getElementById('ret-form').onsubmit = async (ev) => {
        ev.preventDefault();
        await api('/api/amazon/mgmt2027/returns', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
        closeModal();
        renderMgmt2027(root);
      };
    };
  } else if (STATE.mgmtTab === 'deduction') {
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">الخصومات (دورة 21 يوم تلقائية لـ Refused Delivery)</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-ded">+ خصم جديد</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>Days Passed</th><th>Order ID</th><th>Refund Reason</th><th>ملاحظة</th></tr></thead>
          <tbody>
            ${rows.length
              ? rows
                  .map(
                    (r) => `<tr>
                      <td class="en">${esc(r.date)}</td>
                      <td class="num"><strong>${esc(r.daysPassed)}</strong></td>
                      <td class="en">${esc(r.orderId)}</td>
                      <td>${esc(r.refundReason)}</td>
                      <td>${esc(r.note)}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="5" style="color:var(--muted);">لا توجد خصومات.</td></tr>'}
          </tbody>
        </table>
      </div>`;
    body.querySelector('#btn-add-ded').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">تسجيل خصم (Deduction)</h3><button class="btn btn-sm" onclick="window.__closeModal()">إغلاق</button></div>
        <form id="ded-form" class="grid-2">
          <div class="field"><label>Order ID</label><input name="orderId" required /></div>
          <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(STATE.bootstrap?.today || '')}" /></div>
          <div class="field" style="grid-column:1/-1;"><label>Refund Reason</label><input name="refundReason" value="Refused Delivery" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ (ينشئ مهمة 21 يوم تلقائياً)</button>
        </form>
      `);
      document.getElementById('ded-form').onsubmit = async (ev) => {
        ev.preventDefault();
        await api('/api/amazon/mgmt2027/deduction', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
        closeModal();
        toast('تم تسجيل الخصم وإنشاء مهمة Return Follow Up ✅');
        renderMgmt2027(root);
      };
    };
  } else {
    body.innerHTML = `
      <div class="card-head"><h3 class="card-title">${STATE.mgmtTab === 'task_calendar' ? 'تقويم المهام (مرتّب بالأقرب)' : 'تسعير المنتجات'}</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>العنوان / المنتج</th><th>Order ID</th><th>التاريخ</th><th>Days Left</th><th>المسئول</th><th>الحالة</th><th>ملاحظة</th></tr></thead>
          <tbody>
            ${rows.length
              ? rows
                  .map(
                    (r) => `<tr>
                      <td><strong>${esc(r.title)}</strong></td>
                      <td class="en">${esc(r.orderId)}</td>
                      <td class="en">${esc(r.date)}</td>
                      <td class="num"><strong>${esc(r.daysLeft ?? '—')}</strong></td>
                      <td>${esc(r.assignedTo)}</td>
                      <td><span class="badge ${r.status === 'Done' ? 'b-green' : 'b-orange'}">${esc(r.status)}</span></td>
                      <td>${esc(r.note)}</td>
                    </tr>`
                  )
                  .join('')
              : '<tr><td colspan="7" style="color:var(--muted);">لا توجد سجلات بعد.</td></tr>'}
          </tbody>
        </table>
      </div>`;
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

  document.querySelectorAll('.div-pill[data-div]').forEach((btn) => {
    btn.onclick = () => {
      STATE.division = btn.dataset.div;
      STATE.page = NAV_ITEMS[STATE.division][0].id;
      renderNav();
      if (auth?.currentUser) loadCurrentPage();
    };
  });

  const cfgRes = await fetch('/api/client-config');
  const firebaseConfig = await cfgRes.json();
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

  const authBtn = document.getElementById('btn-auth-action');
  const heroBtn = document.getElementById('btn-hero-signin');
  const triggerSignIn = async () => {
    if (auth.currentUser) {
      await signOut(auth);
      toast('تم تسجيل الخروج');
      window.location.reload();
    } else {
      await doGoogleSignIn();
    }
  };
  authBtn.onclick = triggerSignIn;
  if (heroBtn) heroBtn.onclick = triggerSignIn;

  onAuthStateChanged(auth, async (fbUser) => {
    STATE.fbUser = fbUser;
    if (!fbUser) {
      document.getElementById('user-chip').textContent = 'غير مسجّل الدخول';
      authBtn.textContent = 'تسجيل الدخول بحساب Google';
      return;
    }
    try {
      await getDocFromServer(doc(db, 'users', fbUser.uid));
    } catch (err) {
      if (String(err?.message || '').includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
      }
    }
    try {
      await loadBootstrap();
      await loadCurrentPage();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

init();
