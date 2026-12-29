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
        await api(`/api/hr/leaves/${encodeURIComponent(b.dataset.lvOk)}`, { method: 'PATCH', body: { status: 'مقبولة' } });
        toast('تم قبول الإجازة ✅');
        renderHr(root);
      };
    });
    body.querySelectorAll('[data-lv-no]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/hr/leaves/${encodeURIComponent(b.dataset.lvNo)}`, { method: 'PATCH', body: { status: 'مرفوضة' } });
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
          await api('/api/hr/payroll', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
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
          await api('/api/hr/assets', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
          closeModal();
          toast('تم تسجيل العهدة العينية ✅');
          renderHr(root);
        };
      };
    }
  }
}

export async function renderAdmin(root) {
  const divQuery = STATE.auditDivision ? `?division=${encodeURIComponent(STATE.auditDivision)}` : '';
  const [usersRes, auditRes] = await Promise.all([
    api('/api/admin/users'),
    api(`/api/admin/audit${divQuery}`),
  ]);
  const divLabels = [
    ['', 'كل القطاعات'],
    ['totos_corporate', 'الشركة الأم'],
    ['totos_amazon_store', 'متجر أمازون'],
    ['totos_scooter', 'السكوتر'],
    ['totos_property', 'العقارات'],
    ['totos_lodge', 'اللودج'],
  ];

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
                    <select data-u-team="${esc(u.uid)}" style="min-width:130px;">
                      ${Object.keys(usersRes.teamDefaults)
                        .map((t) => `<option value="${esc(t)}" ${u.team === t ? 'selected' : ''}>${esc(t)}</option>`)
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
  root.querySelector('#audit-div-filter').onchange = (ev) => {
    STATE.auditDivision = ev.target.value;
    renderAdmin(root);
  };
  root.querySelectorAll('[data-u-save]').forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.uSave;
      const team = root.querySelector(`[data-u-team="${uid}"]`).value;
      const status = root.querySelector(`[data-u-status="${uid}"]`).value;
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
