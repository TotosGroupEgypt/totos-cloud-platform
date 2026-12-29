import { api, uploadPrivateFile } from '../core/api.js';
import { STATE } from '../core/state.js';
import {
  closeModal,
  esc,
  fmtMoney,
  openModal,
  paymentMethodOptions,
  privateFileBtn,
  toast,
} from '../core/utils.js';

export async function loadBootstrap() {
  const data = await api('/api/bootstrap');
  STATE.bootstrap = data;
  STATE.user = data.user;
  const chip = document.getElementById('user-chip');
  const authBtn = document.getElementById('btn-auth-action');
  if (chip) {
    chip.innerHTML = `<strong>${esc(data.user.name)}</strong><br/><span class="en">${esc(data.user.email)} · ${esc(data.user.team)}</span>`;
  }
  if (authBtn) {
    authBtn.textContent = STATE.lang === 'en' ? 'Sign Out' : 'تسجيل الخروج';
  }
  return data;
}

export async function renderHome(root) {
  const b = await loadBootstrap();
  const k = b.kpis;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">طلبات قيد المراجعة</div><div class="kpi-val">${k.pendingOrders}</div></div>
      <div class="kpi-card"><div class="kpi-label">مطلوب شراء (فريق المشتريات)</div><div class="kpi-val">${k.purchaseNeeded}</div></div>
      <div class="kpi-card"><div class="kpi-label">بانتظار الاستلام</div><div class="kpi-val">${k.awaitingReceiving}</div></div>
      <div class="kpi-card"><div class="kpi-label">رصيد العهدة الحالي (ج.م)</div><div class="kpi-val">${Math.round(k.custodyBalance || 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">مطالبات Safe-T مفتوحة</div><div class="kpi-val">${k.openSafeT}</div></div>
      <div class="kpi-card"><div class="kpi-label">مهام 2027 مفتوحة</div><div class="kpi-val">${k.openTasks}</div></div>
      <div class="kpi-card"><div class="kpi-label">تنبيهات المخزن</div><div class="kpi-val">${k.lowStock}</div></div>
      <div class="kpi-card"><div class="kpi-label">الموظفون النشطون</div><div class="kpi-val">${k.activeEmployees}</div></div>
      <div class="kpi-card"><div class="kpi-label">🛵 سكوترات نشطة / تنبيهات</div><div class="kpi-val">${k.scooterActive || 0}<span style="font-size:15px;color:${(k.scooterAlerts || 0) > 0 ? 'var(--danger)' : 'var(--muted)'};"> / ${k.scooterAlerts || 0}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">🏘️ العقارات المؤجرة / الإجمالي</div><div class="kpi-val">${k.propertyOccupied || 0}<span style="font-size:15px;color:var(--muted);"> / ${k.propertyTotal || 0}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">🏡 وحدات اللودج الجاهزة / تنظيف</div><div class="kpi-val">${k.lodgeReady || 0}<span style="font-size:15px;color:${(k.lodgeNeedsCleaning || 0) > 0 ? 'var(--warning)' : 'var(--muted)'};"> / ${k.lodgeNeedsCleaning || 0}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">📅 حجوزات اللودج النشطة</div><div class="kpi-val">${k.lodgeActiveBookings || 0}</div></div>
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
            ${
              (b.recentAudit || []).length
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
                : '<tr><td colspan="5" style="color:var(--muted);">لا توجد عمليات مسجّلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export async function renderHr(root) {
  const data = await api('/api/hr/overview');
  const pmOpts = paymentMethodOptions('تحويل بنكي');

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
            ${
              data.employees.length
                ? data.employees
                    .map(
                      (e) => `<tr>
                        <td class="en">${esc(e.empCode)}</td>
                        <td><strong>${esc(e.fullName)}</strong><br/><span class="en" style="font-size:11px;color:var(--muted);">${esc(e.email)}</span></td>
                        <td>${esc(e.division)}</td>
                        <td>${esc(e.jobTitle)}</td>
                        <td class="num">${esc(fmtMoney(e.baseSalary))}</td>
                        <td>${esc(e.payMethod)}</td>
                        <td>${privateFileBtn(e.idDocFileId)}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="color:var(--muted);">لا يوجد موظفون بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    const addBtn = body.querySelector('#btn-add-emp');
    if (addBtn) {
      addBtn.onclick = () => {
        openModal(`
          <div class="card-head"><h3 class="card-title">إضافة موظف جديد</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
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
            <div class="field" style="grid-column:1/-1;"><label>صورة البطاقة / المستند (خاص PRIVATE)</label><input name="idFile" type="file" accept="image/*,application/pdf" /></div>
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
            ${
              data.leaves.length
                ? data.leaves
                    .map(
                      (l) => `<tr>
                        <td>${esc(l.empName)}</td>
                        <td>${esc(l.leaveType)}</td>
                        <td class="en">${esc(l.startDate)}</td>
                        <td class="en">${esc(l.endDate)}</td>
                        <td class="num">${esc(l.days)}</td>
                        <td><span class="badge ${l.status === 'مقبولة' ? 'b-green' : l.status === 'مرفوضة' ? 'b-red' : 'b-amber'}">${esc(l.status)}</span></td>
                        <td class="actions-row">${
                          !data.selfServiceOnly && l.status === 'قيد المراجعة'
                            ? `<button class="btn btn-sm btn-primary" data-lv-ok="${esc(l.id)}">قبول</button> <button class="btn btn-sm btn-danger" data-lv-no="${esc(l.id)}">رفض</button>`
                            : '—'
                        }</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="color:var(--muted);">لا توجد طلبات إجازة.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    body.querySelector('#btn-add-leave').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">تقديم طلب إجازة</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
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
        try {
          await api('/api/hr/leaves', {
            method: 'POST',
            body: Object.fromEntries(new FormData(ev.target).entries()),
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
        try {
          await api(`/api/hr/leaves/${encodeURIComponent(b.dataset.lvOk)}`, { method: 'PATCH', body: { status: 'مقبولة' } });
          toast('تم قبول الإجازة ✅');
          renderHr(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    });
    body.querySelectorAll('[data-lv-no]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api(`/api/hr/leaves/${encodeURIComponent(b.dataset.lvNo)}`, { method: 'PATCH', body: { status: 'مرفوضة' } });
          toast('تم رفض الإجازة');
          renderHr(root);
        } catch (err) {
          toast(err.message, true);
        }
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
            ${
              data.payroll.length
                ? data.payroll
                    .map(
                      (p) => `<tr>
                        <td class="en">${esc(p.month)}</td>
                        <td>${esc(p.empName)}</td>
                        <td class="num">${esc(p.baseSalary)}</td>
                        <td class="num">${esc((p.allowances || 0) + (p.bonuses || 0))}</td>
                        <td class="num">${esc(p.deductions || 0)}</td>
                        <td class="num"><strong>${esc(fmtMoney(p.netSalary))}</strong></td>
                        <td><span class="badge b-orange">${esc(p.status)}</span></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="color:var(--muted);">لا توجد قيود رواتب.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    const btnPay = body.querySelector('#btn-add-pay');
    if (btnPay) {
      btnPay.onclick = () => {
        openModal(`
          <div class="card-head"><h3 class="card-title">إضافة قيد راتب</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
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
          try {
            await api('/api/hr/payroll', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
            closeModal();
            toast('تم حفظ قيد الراتب ✅');
            renderHr(root);
          } catch (err) {
            toast(err.message, true);
          }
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
            ${
              data.assets.length
                ? data.assets
                    .map(
                      (a) => `<tr><td>${esc(a.empName)}</td><td>${esc(a.assetType)}</td><td>${esc(a.description)}</td><td class="en">${esc(a.handoverDate)}</td><td><span class="badge b-green">${esc(a.status)}</span></td></tr>`
                    )
                    .join('')
                : '<tr><td colspan="5" style="color:var(--muted);">لا توجد عهد عينية.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    const btnAsset = body.querySelector('#btn-add-asset');
    if (btnAsset) {
      btnAsset.onclick = () => {
        openModal(`
          <div class="card-head"><h3 class="card-title">تسليم عهدة عينية</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
          <form id="asset-form" class="grid-2">
            <div class="field"><label>اسم الموظف</label><input name="empName" required /></div>
            <div class="field"><label>نوع العهدة</label><input name="assetType" placeholder="هاتف / لابتوب / شريحة" required /></div>
            <div class="field" style="grid-column:1/-1;"><label>الوصف</label><input name="description" /></div>
            <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ</button>
          </form>
        `);
        document.getElementById('asset-form').onsubmit = async (ev) => {
          ev.preventDefault();
          try {
            await api('/api/hr/assets', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
            closeModal();
            toast('تم تسجيل العهدة العينية ✅');
            renderHr(root);
          } catch (err) {
            toast(err.message, true);
          }
        };
      };
    }
  }
}

export async function renderAdmin(root) {
  const divQuery = STATE.auditDivision ? `?division=${encodeURIComponent(STATE.auditDivision)}` : '';
  let integLoadError = '';
  const [usersRes, auditRes, integRes] = await Promise.all([
    api('/api/admin/users'),
    api(`/api/admin/audit${divQuery}`),
    api('/api/integrations/status').catch((err) => {
      integLoadError = err?.message || 'تعذر تحميل إعدادات التكامل الحالية.';
      return null;
    }),
  ]);
  const divLabels = [
    ['', 'كل القطاعات'],
    ['totos_corporate', 'الشركة الأم'],
    ['totos_amazon_store', 'متجر أمازون'],
    ['totos_scooter', 'السكوتر'],
    ['totos_property', 'العقارات'],
    ['totos_lodge', 'اللودج'],
  ];
  const g = integRes?.gmail || {};
  const t = integRes?.telegram || {};
  const m = integRes?.migration || {};

  const integCardHtml = integLoadError
    ? `<div class="card">
        <div class="card-head">
          <h3 class="card-title">التكاملات والمزامنة (Gmail وTelegram ونقل البيانات)</h3>
          <button type="button" class="btn btn-sm" id="btn-integ-retry">↻ إعادة المحاولة</button>
        </div>
        <div role="alert" style="padding:12px;border-radius:8px;background:rgba(239,68,68,.1);color:var(--danger);">
          ⚠️ ${esc(integLoadError)} — تم تعطيل نموذج الحفظ لمنع مسح الإعدادات الحالية.
        </div>
      </div>`
    : `<div class="card">
      <div class="card-head">
        <h3 class="card-title">التكاملات والمزامنة (Gmail وTelegram ونقل البيانات)</h3>
        <div class="actions-row">
          <button type="button" class="btn btn-sm" id="btn-gmail-sync">↻ مزامنة Gmail الآن</button>
          <button type="button" class="btn btn-sm" id="btn-gmail-sample">✉️ استيراد / اختبار إيميل أمازون</button>
          <button type="button" class="btn btn-sm btn-primary" id="btn-tg-test">🔔 اختبار إشعار تليجرام</button>
        </div>
      </div>
      <div class="kpi-grid" style="margin-bottom:14px;">
        <div class="kpi">
          <div class="kpi-label">حالة مزامنة Gmail</div>
          <div class="kpi-val" style="font-size:16px;">${g.mode === 'active' ? 'نشط' : 'وضع التوازي الآمن'}</div>
          <div style="font-size:11px;color:var(--muted);">${esc(g.lastMessage || '—')}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">حالة بوت تليجرام</div>
          <div class="kpi-val" style="font-size:16px;">${t.mode === 'active' ? 'نشط' : 'وضع التوازي الآمن'}</div>
          <div style="font-size:11px;color:var(--muted);">${t.webhookSecretConfigured ? 'التحقق الأمني مفعّل' : 'بانتظار الضبط'}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">السجلات المنقولة</div>
          <div class="kpi-val en">${esc(m.totalImported || 0)}</div>
          <div style="font-size:11px;color:var(--muted);">${esc(m.lastRunAt ? m.lastRunAt.slice(0, 16).replace('T', ' ') : 'لم يتم بعد')}</div>
        </div>
      </div>
      <form id="integ-config-form" class="grid-2">
        <div class="field"><label>بريد المزامنة المستهدف</label><input name="targetEmail" class="en" value="${esc(g.targetEmail || 'totos.group.server@gmail.com')}" required /></div>
        <div class="field"><label>المسئول الافتراضي لمهام Safe-T</label><input name="defaultAssignee" value="${esc(g.defaultAssignee || 'Mohamed')}" /></div>
        <div class="field"><label>معرّفات مستخدمي الإدارة (User IDs من /myid)</label><input name="adminChatId" class="en" value="${esc(t.adminChatId || '')}" placeholder="مثال: 123456789" /></div>
        <div class="field"><label>معرّفات مستخدمي التشغيل (مفصولة بفاصلة)</label><input name="opsChatId" class="en" value="${esc(t.opsChatId || '')}" placeholder="مثال: 111222333,444555666" /></div>
        <div class="field"><label>معرّفات فريق المشتريات (مفصولة بفاصلة)</label><input name="runnerChatId" class="en" value="${esc(t.runnerChatId || '')}" placeholder="مثال: 987654321" /></div>
        <div class="field"><label>معرّف المجموعة المسموح بها (اختياري)</label><input name="allowedGroupId" class="en" value="${esc(t.allowedGroupId || '')}" placeholder="مثال: -1001234567890" /></div>
        <div class="field" style="grid-column:1/-1;display:flex;flex-direction:row;align-items:center;gap:16px;">
          <label style="display:flex;align-items:center;gap:6px;margin:0;"><input type="checkbox" name="gmailEnabled" ${g.enabled !== false ? 'checked' : ''} /> تفعيل Gmail</label>
          <label style="display:flex;align-items:center;gap:6px;margin:0;"><input type="checkbox" name="tgEnabled" ${t.enabled !== false ? 'checked' : ''} /> تفعيل تليجرام</label>
        </div>
        <button class="btn btn-primary" style="grid-column:1/-1;justify-content:center;" type="submit">حفظ إعدادات التكامل</button>
      </form>
    </div>`;

  root.innerHTML = `
    ${integCardHtml}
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
                    <select data-u-team="${esc(u.uid)}" style="min-width:130px;">
                      ${Object.keys(usersRes.teamDefaults)
                        .map((teamKey) => `<option value="${esc(teamKey)}" ${u.team === teamKey ? 'selected' : ''}>${esc(teamKey)}</option>`)
                        .join('')}
                    </select>
                  </td>
                  <td>
                    <select data-u-status="${esc(u.uid)}" style="min-width:120px;">
                      <option value="active" ${u.status === 'active' ? 'selected' : ''}>نشط</option>
                      <option value="pending" ${u.status === 'pending' ? 'selected' : ''}>بانتظار التفعيل</option>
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
      <div class="card-head">
        <h3 class="card-title">سجل التدقيق الموحّد (${auditRes.logs.length})</h3>
        <select id="audit-div-filter" style="width:180px;">
          ${divLabels.map(([v, lbl]) => `<option value="${esc(v)}" ${STATE.auditDivision === v ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التوقيت</th><th>القطاع</th><th>المنفّذ</th><th>الإجراء</th><th>التفاصيل</th></tr></thead>
          <tbody>
            ${
              auditRes.logs.length
                ? auditRes.logs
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
                : '<tr><td colspan="5" style="color:var(--muted);">لا توجد سجلات مطابقة.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const retryBtn = root.querySelector('#btn-integ-retry');
  if (retryBtn) retryBtn.onclick = () => renderAdmin(root);

  const integForm = root.querySelector('#integ-config-form');
  if (integForm) {
    integForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        await api('/api/integrations/config', {
          method: 'PATCH',
          body: {
            gmail: {
              enabled: fd.get('gmailEnabled') === 'on',
              targetEmail: fd.get('targetEmail'),
              defaultAssignee: fd.get('defaultAssignee'),
            },
            telegram: {
              enabled: fd.get('tgEnabled') === 'on',
              adminChatId: fd.get('adminChatId'),
              opsChatId: fd.get('opsChatId'),
              runnerChatId: fd.get('runnerChatId'),
              allowedGroupId: fd.get('allowedGroupId'),
            },
          },
        });
        toast('تم حفظ إعدادات التكامل ✅');
        renderAdmin(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  }
  const syncBtn = root.querySelector('#btn-gmail-sync');
  if (syncBtn) {
    syncBtn.onclick = async () => {
      try {
        const r = await api('/api/integrations/gmail/sync', { method: 'POST', body: { job: 'all' } });
        toast(r.message || `تم فحص ${r.stats?.scanned || 0} واستيراد ${r.stats?.imported || 0} ✅`);
        renderAdmin(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  }
  const tgTestBtn = root.querySelector('#btn-tg-test');
  if (tgTestBtn) {
    tgTestBtn.onclick = async () => {
      try {
        const r = await api('/api/integrations/telegram/test', { method: 'POST', body: {} });
        toast(r.message || (r.success ? 'تم إرسال رسالة الاختبار ✅' : 'تعذر الإرسال'));
      } catch (err) {
        toast(err.message, true);
      }
    };
  }
  const sampleBtn = root.querySelector('#btn-gmail-sample');
  if (sampleBtn) {
    sampleBtn.onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">استيراد / اختبار إيميل أمازون</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="sample-email-form" class="grid-2">
          <div class="field" style="grid-column:1/-1;"><label>عنوان الرسالة (Subject)</label><input name="subject" required placeholder="Sold, ship now: ..." /></div>
          <div class="field"><label>التاريخ (YYYY-MM-DD)</label><input name="dateIso" value="${esc((STATE.bootstrap?.today || '').slice(0, 10))}" /></div>
          <div class="field" style="display:flex;align-items:center;padding-top:20px;"><label style="display:flex;align-items:center;gap:6px;margin:0;"><input type="checkbox" name="dryRun" checked /> وضع الفحص فقط (Dry Run)</label></div>
          <div class="field" style="grid-column:1/-1;"><label>نص الرسالة (Body)</label><textarea name="body" rows="5" required placeholder="Order ID: 402-1234567-1234567&#10;ASIN: B09S18TSF2&#10;Qty: 1"></textarea></div>
          <button class="btn btn-primary" style="grid-column:1/-1;justify-content:center;" type="submit">تحليل الرسالة</button>
        </form>
        <pre id="sample-email-out" class="en" style="margin-top:12px;font-size:11px;white-space:pre-wrap;color:var(--muted);"></pre>
      `);
      document.getElementById('sample-email-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const res = await api('/api/integrations/gmail/sync', {
            method: 'POST',
            body: {
              dryRun: fd.get('dryRun') === 'on',
              sampleEmail: {
                subject: fd.get('subject'),
                dateIso: fd.get('dateIso'),
                body: fd.get('body'),
              },
            },
          });
          document.getElementById('sample-email-out').textContent = JSON.stringify(res, null, 2);
          toast(res.status === 'dry_run' ? 'تم التحليل بنجاح (فحص فقط) ✅' : `الحالة: ${res.status}`);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  }
  root.querySelector('#audit-div-filter').onchange = (ev) => {
    STATE.auditDivision = ev.target.value;
    renderAdmin(root);
  };
  root.querySelectorAll('[data-u-save]').forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.uSave;
      const safeUid = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(uid) : uid.replace(/"/g, '\\"');
      const team = root.querySelector(`[data-u-team="${safeUid}"]`).value;
      const status = root.querySelector(`[data-u-status="${safeUid}"]`).value;
      try {
        await api(`/api/admin/users/${encodeURIComponent(uid)}`, { method: 'PATCH', body: { team, status } });
        toast('تم تحديث صلاحيات المستخدم ✅');
        renderAdmin(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}
