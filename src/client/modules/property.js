import { api, uploadPrivateFile } from '../core/api.js';
import {
  closeModal,
  esc,
  fmtMoney,
  fmtNum,
  openModal,
  paymentMethodOptions,
  privateFileBtn,
  toast,
} from '../core/utils.js';

function unitOptions(units, selected = '') {
  return units
    .map(
      (u) =>
        `<option value="${esc(u.unitCode)}" ${u.unitCode === selected ? 'selected' : ''}>${esc(u.unitCode)} — ${esc(u.name)}</option>`
    )
    .join('');
}

async function fetchPropertyOverview() {
  return api('/api/property/overview');
}

export async function renderPropertyUnits(root) {
  const data = await fetchPropertyOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">إجمالي الوحدات</div><div class="kpi-val">${s.totalUnits}</div></div>
      <div class="kpi-card"><div class="kpi-label">مؤجرة</div><div class="kpi-val" style="color:var(--success);">${s.occupiedUnits}</div></div>
      <div class="kpi-card"><div class="kpi-label">شاغرة</div><div class="kpi-val" style="color:var(--warning);">${s.vacantUnits}</div></div>
      <div class="kpi-card"><div class="kpi-label">الإيجار الشهري المتوقع (ج.م)</div><div class="kpi-val">${fmtNum(s.expectedMonthlyRent, 0)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">الوحدات العقارية (${data.units.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-prp">+ إضافة وحدة</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود</th><th>الاسم / النوع</th><th>العنوان</th><th>المساحة / الغرف</th><th>الإيجار المتوقع</th><th>الحالة</th><th>إجراء</th></tr></thead>
          <tbody>
            ${
              data.units.length
                ? data.units
                    .map(
                      (u) => `<tr>
                        <td class="en"><strong>${esc(u.unitCode)}</strong></td>
                        <td><strong>${esc(u.name)}</strong><br/><span style="font-size:11.5px;color:var(--muted);">${esc(u.propertyType)}</span></td>
                        <td>${esc(u.address || '—')}</td>
                        <td class="num">${u.areaSqm ? `${fmtNum(u.areaSqm)} م²` : '—'} / ${u.rooms || 0} غ</td>
                        <td class="num">${fmtMoney(u.expectedRent)}</td>
                        <td><span class="badge ${u.status === 'مؤجرة' ? 'b-green' : u.status === 'شاغرة' ? 'b-amber' : 'b-red'}">${esc(u.status)}</span></td>
                        <td><button class="btn btn-sm" data-edit-prp="${esc(u.unitCode)}">تعديل</button></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="color:var(--muted);">لا توجد وحدات عقارية مسجّلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openUnitModal = (existing = null) => {
    const u = existing || {};
    openModal(`
      <div class="card-head"><h3 class="card-title">${existing ? `تعديل ${esc(u.unitCode)}` : 'إضافة وحدة عقارية'}</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="prp-form" class="grid-2">
        <div class="field"><label>كود الوحدة (تلقائي إذا فارغ)</label><input name="unitCode" value="${esc(u.unitCode || '')}" placeholder="PRP-001" ${existing ? 'readonly' : ''} /></div>
        <div class="field"><label>اسم الوحدة</label><input name="name" value="${esc(u.name || '')}" required /></div>
        <div class="field"><label>النوع</label>
          <select name="propertyType">
            ${['شقة', 'محل', 'مكتب', 'فيلا', 'مخزن', 'جراج'].map((t) => `<option ${t === (u.propertyType || 'شقة') ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>الحالة</label>
          <select name="status">
            ${['شاغرة', 'مؤجرة', 'صيانة'].map((st) => `<option ${st === (u.status || 'شاغرة') ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </div>
        <div class="field" style="grid-column:1/-1;"><label>العنوان</label><input name="address" value="${esc(u.address || '')}" /></div>
        <div class="field"><label>المساحة (م²)</label><input name="areaSqm" type="number" min="0" value="${esc(u.areaSqm ?? 0)}" /></div>
        <div class="field"><label>الغرف</label><input name="rooms" type="number" min="0" value="${esc(u.rooms ?? 0)}" /></div>
        <div class="field"><label>الإيجار المتوقع (ج.م)</label><input name="expectedRent" type="number" min="0" value="${esc(u.expectedRent ?? 0)}" /></div>
        <div class="field"><label>المالك</label><input name="ownerName" value="${esc(u.ownerName || '')}" /></div>
        <div class="field" style="grid-column:1/-1;"><label>ملاحظات</label><input name="notes" value="${esc(u.notes || '')}" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الوحدة</button>
      </form>
    `);
    document.getElementById('prp-form').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await api('/api/property/units', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
        closeModal();
        toast('تم حفظ الوحدة العقارية ✅');
        renderPropertyUnits(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };

  root.querySelector('#btn-add-prp').onclick = () => openUnitModal(null);
  root.querySelectorAll('[data-edit-prp]').forEach((b) => {
    b.onclick = () => openUnitModal(data.units.find((x) => x.unitCode === b.dataset.editPrp));
  });
}

export async function renderPropertyContracts(root) {
  const data = await fetchPropertyOverview();
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">العقود السارية</div><div class="kpi-val">${data.summary.activeContracts}</div></div>
      <div class="kpi-card"><div class="kpi-label">عقود قريبة الانتهاء / منتهية</div><div class="kpi-val" style="color:${data.summary.expiringContracts > 0 ? 'var(--danger)' : 'var(--success)'};">${data.summary.expiringContracts}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">العقود والمستأجرون (${data.contracts.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-cnt" ${data.units.length ? '' : 'disabled'}>+ عقد إيجار جديد</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الوحدة</th><th>المستأجر</th><th>المدة</th><th>الإيجار الشهري</th><th>طريقة الدفع</th><th>الحالة / التنبيه</th><th>المرفقات الخاصة</th><th>إجراء</th></tr></thead>
          <tbody>
            ${
              data.contracts.length
                ? data.contracts
                    .map(
                      (c) => `<tr>
                        <td class="en"><strong>${esc(c.unitCode)}</strong></td>
                        <td><strong>${esc(c.tenantName)}</strong><br/><span class="en" style="font-size:11px;color:var(--muted);">${esc(c.tenantPhone || '')}</span></td>
                        <td class="en">${esc(c.startDate)} → ${esc(c.endDate || '—')}</td>
                        <td class="num"><strong>${fmtMoney(c.monthlyRent)}</strong></td>
                        <td>${esc(c.paymentMethod)}</td>
                        <td>
                          <span class="badge ${c.status === 'ساري' ? 'b-green' : 'b-red'}">${esc(c.status)}</span>
                          ${c.expiryAlert === 'قريب' ? `<span class="badge b-amber">متبقي ${c.daysToExpiry} ي</span>` : c.expiryAlert === 'منتهي' ? '<span class="badge b-red">منتهي</span>' : ''}
                        </td>
                        <td class="actions-row">${privateFileBtn(c.contractFileId, '🔒 العقد')} ${privateFileBtn(c.tenantIdFileId, '🔒 البطاقة')}</td>
                        <td>${c.status === 'ساري' ? `<button class="btn btn-sm btn-danger" data-end-cnt="${esc(c.id)}">إنهاء</button>` : '—'}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="8" style="color:var(--muted);">لا توجد عقود مسجلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const btn = root.querySelector('#btn-add-cnt');
  if (btn && data.units.length) {
    btn.onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إضافة عقد إيجار</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="cnt-form" class="grid-2">
          <div class="field"><label>الوحدة العقارية</label><select name="unitCode">${unitOptions(data.units)}</select></div>
          <div class="field"><label>اسم المستأجر</label><input name="tenantName" required /></div>
          <div class="field"><label>رقم الهاتف</label><input name="tenantPhone" /></div>
          <div class="field"><label>الرقم القومي</label><input name="tenantNationalId" /></div>
          <div class="field"><label>بداية العقد</label><input name="startDate" type="date" value="${esc(data.today)}" required /></div>
          <div class="field"><label>نهاية العقد</label><input name="endDate" type="date" required /></div>
          <div class="field"><label>الإيجار الشهري (ج.م)</label><input name="monthlyRent" type="number" min="1" required /></div>
          <div class="field"><label>التأمين (ج.م)</label><input name="depositAmount" type="number" min="0" value="0" /></div>
          <div class="field"><label>طريقة الدفع المعتمدة</label><select name="paymentMethod">${paymentMethodOptions('تحويل بنكي')}</select></div>
          <div class="field"><label>يوم الاستحقاق</label><input name="paymentDay" type="number" min="1" max="31" value="1" /></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة / ملف العقد (خاص PRIVATE)</label><input name="contractFile" type="file" accept="image/*,application/pdf" /></div>
          <div class="field" style="grid-column:1/-1;"><label>بطاقة المستأجر (خاص PRIVATE)</label><input name="tenantIdFile" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ العقد وتحديث حالة الوحدة</button>
        </form>
      `);
      document.getElementById('cnt-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const cf = fd.get('contractFile');
          const tf = fd.get('tenantIdFile');
          const contractFileId = cf && cf.size > 0 ? await uploadPrivateFile(cf, 'totos_property', 'property_contracts') : '';
          const tenantIdFileId = tf && tf.size > 0 ? await uploadPrivateFile(tf, 'totos_property', 'property_contracts') : '';
          await api('/api/property/contracts', {
            method: 'POST',
            body: {
              unitCode: fd.get('unitCode'),
              tenantName: fd.get('tenantName'),
              tenantPhone: fd.get('tenantPhone'),
              tenantNationalId: fd.get('tenantNationalId'),
              startDate: fd.get('startDate'),
              endDate: fd.get('endDate'),
              monthlyRent: Number(fd.get('monthlyRent')),
              depositAmount: Number(fd.get('depositAmount') || 0),
              paymentMethod: fd.get('paymentMethod'),
              paymentDay: Number(fd.get('paymentDay') || 1),
              contractFileId,
              tenantIdFileId,
              status: 'ساري',
            },
          });
          closeModal();
          toast('تم إنشاء العقد وتحديث حالة الوحدة إلى مؤجرة ✅');
          renderPropertyContracts(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  }

  root.querySelectorAll('[data-end-cnt]').forEach((b) => {
    b.onclick = async () => {
      try {
        await api(`/api/property/contracts/${encodeURIComponent(b.dataset.endCnt)}`, {
          method: 'PATCH',
          body: { status: 'منتهي' },
        });
        toast('تم إنهاء العقد ومزامنة حالة الوحدة ✅');
        renderPropertyContracts(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}

export async function renderPropertyRents(root) {
  const data = await fetchPropertyOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">المحصّل هذا الشهر (ج.م)</div><div class="kpi-val" style="color:var(--success);">${fmtNum(s.collectedThisMonth, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">المتبقي قيد التحصيل (ج.م)</div><div class="kpi-val" style="color:${s.pendingRentsTotal > 0 ? 'var(--danger)' : 'var(--success)'};">${fmtNum(s.pendingRentsTotal, 0)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">تحصيل الإيجارات الشهرية (${data.rents.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-rent" ${data.units.length ? '' : 'disabled'}>+ تسجيل إيجار</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الشهر</th><th>الوحدة / المستأجر</th><th>المستحق</th><th>المدفوع</th><th>المتبقي</th><th>طريقة الدفع</th><th>الحالة</th><th>الإيصال</th><th>إجراء</th></tr></thead>
          <tbody>
            ${
              data.rents.length
                ? data.rents
                    .map(
                      (r) => `<tr>
                        <td class="en">${esc(r.month)}</td>
                        <td><strong class="en">${esc(r.unitCode)}</strong><br/><span style="font-size:11.5px;color:var(--muted);">${esc(r.tenantName || '')}</span></td>
                        <td class="num">${fmtMoney(r.amountDue)}</td>
                        <td class="num">${fmtMoney(r.amountPaid)}</td>
                        <td class="num"><strong>${fmtMoney(r.balance)}</strong></td>
                        <td>${esc(r.paymentMethod)}</td>
                        <td><span class="badge ${r.status === 'مدفوع' ? 'b-green' : r.status === 'مدفوع جزئياً' ? 'b-amber' : 'b-red'}">${esc(r.status)}</span></td>
                        <td>${privateFileBtn(r.receiptFileId)}</td>
                        <td>${r.balance > 0 ? `<button class="btn btn-sm btn-primary" data-pay-rent="${esc(r.id)}">تحصيل</button>` : '✅'}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="9" style="color:var(--muted);">لا توجد سجلات إيجار بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const btn = root.querySelector('#btn-add-rent');
  if (btn && data.units.length) {
    btn.onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">تسجيل دفعة إيجار</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="rent-form" class="grid-2">
          <div class="field"><label>الوحدة</label><select name="unitCode">${unitOptions(data.units)}</select></div>
          <div class="field"><label>الشهر (YYYY-MM)</label><input name="month" value="${esc(data.today.slice(0, 7))}" required /></div>
          <div class="field"><label>اسم المستأجر</label><input name="tenantName" /></div>
          <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions('تحويل بنكي')}</select></div>
          <div class="field"><label>المبلغ المستحق (ج.م)</label><input name="amountDue" type="number" min="1" required /></div>
          <div class="field"><label>المبلغ المدفوع (ج.م)</label><input name="amountPaid" type="number" min="0" value="0" /></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة إيصال السداد (خاص PRIVATE)</label><input name="receipt" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الإيجار</button>
        </form>
      `);
      document.getElementById('rent-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const f = fd.get('receipt');
          const receiptFileId = f && f.size > 0 ? await uploadPrivateFile(f, 'totos_property', 'property_rents') : '';
          await api('/api/property/rents', {
            method: 'POST',
            body: {
              unitCode: fd.get('unitCode'),
              month: fd.get('month'),
              tenantName: fd.get('tenantName'),
              paymentMethod: fd.get('paymentMethod'),
              amountDue: Number(fd.get('amountDue')),
              amountPaid: Number(fd.get('amountPaid') || 0),
              receiptFileId,
            },
          });
          closeModal();
          toast('تم تسجيل الإيجار بنجاح ✅');
          renderPropertyRents(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  }

  root.querySelectorAll('[data-pay-rent]').forEach((b) => {
    b.onclick = () => {
      const r = data.rents.find((x) => x.id === b.dataset.payRent);
      openModal(`
        <div class="card-head"><h3 class="card-title">تحصيل إيجار ${esc(r.unitCode)} (${esc(r.month)})</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="rent-settle-form" class="grid-2">
          <div class="field"><label>إجمالي المدفوع (المستحق ${esc(r.amountDue)})</label><input name="amountPaid" type="number" min="0" value="${esc(r.amountDue)}" required /></div>
          <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions(r.paymentMethod)}</select></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة الإيصال (خاص PRIVATE)</label><input name="receipt" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">تأكيد التحصيل</button>
        </form>
      `);
      document.getElementById('rent-settle-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const patch = {
            amountPaid: Number(fd.get('amountPaid')),
            paymentMethod: fd.get('paymentMethod'),
          };
          const f = fd.get('receipt');
          if (f && f.size > 0) patch.receiptFileId = await uploadPrivateFile(f, 'totos_property', 'property_rents');
          await api(`/api/property/rents/${encodeURIComponent(r.id)}`, { method: 'PATCH', body: patch });
          closeModal();
          toast('تم تحديث تحصيل الإيجار ✅');
          renderPropertyRents(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  });
}

export async function renderPropertyDocs(root) {
  const data = await fetchPropertyOverview();
  root.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">خزنة المستندات العقارية الخاصة (PRIVATE) (${data.documents.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-pdoc">+ رفع مستند خاص</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>العنوان</th><th>النوع</th><th>الوحدة</th><th>الإصدار / الانتهاء</th><th>عرض</th><th>حذف</th></tr></thead>
          <tbody>
            ${
              data.documents.length
                ? data.documents
                    .map(
                      (d) => `<tr>
                        <td><strong>${esc(d.title)}</strong></td>
                        <td><span class="badge">${esc(d.docType)}</span></td>
                        <td class="en">${esc(d.unitCode || 'عام')}</td>
                        <td class="en">${esc(d.issueDate || '—')} / ${esc(d.expiryDate || '—')}</td>
                        <td>${privateFileBtn(d.fileId, '🔒 عرض خاص')}</td>
                        <td><button class="btn btn-sm btn-danger" data-del-pdoc="${esc(d.id)}">حذف</button></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" style="color:var(--muted);">لا توجد مستندات خاصة مرفوعة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#btn-add-pdoc').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">رفع مستند عقاري خاص (PRIVATE)</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="pdoc-form" class="grid-2">
        <div class="field"><label>عنوان المستند</label><input name="title" required /></div>
        <div class="field"><label>النوع</label>
          <select name="docType">
            <option>عقد تمليك</option>
            <option>عقد إيجار</option>
            <option>إيصال مرافق</option>
            <option>توكيل / محضر</option>
            <option>مستند آخر</option>
          </select>
        </div>
        <div class="field"><label>الوحدة (اختياري)</label><select name="unitCode"><option value="">عام</option>${unitOptions(data.units)}</select></div>
        <div class="field"><label>تاريخ الانتهاء (اختياري)</label><input name="expiryDate" type="date" /></div>
        <div class="field" style="grid-column:1/-1;"><label>الملف (صورة أو PDF — خاص PRIVATE)</label><input name="file" type="file" accept="image/*,application/pdf" required /></div>
        <div class="field" style="grid-column:1/-1;"><label>ملاحظات</label><input name="notes" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">رفع وحفظ بأمان</button>
      </form>
    `);
    document.getElementById('pdoc-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        const f = fd.get('file');
        if (!f || !f.size) throw new Error('اختر ملفاً للرفع.');
        const fileId = await uploadPrivateFile(f, 'totos_property', 'property_docs');
        await api('/api/property/documents', {
          method: 'POST',
          body: {
            title: fd.get('title'),
            docType: fd.get('docType'),
            unitCode: fd.get('unitCode'),
            expiryDate: fd.get('expiryDate'),
            notes: fd.get('notes'),
            fileId,
          },
        });
        closeModal();
        toast('تم رفع المستند في الخزنة الخاصة ✅');
        renderPropertyDocs(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };

  root.querySelectorAll('[data-del-pdoc]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('هل تريد حذف هذا المستند الخاص نهائياً؟')) return;
      try {
        await api(`/api/property/documents/${encodeURIComponent(b.dataset.delPdoc)}`, { method: 'DELETE' });
        toast('تم حذف المستند ✅');
        renderPropertyDocs(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}
