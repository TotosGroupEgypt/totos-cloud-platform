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

function readinessBadge(st) {
  if (st === 'جاهزة') return '<span class="badge b-green">✨ جاهزة</span>';
  if (st === 'مشغولة') return '<span class="badge b-blue">🔑 مشغولة</span>';
  if (st === 'تحتاج تنظيف') return '<span class="badge b-amber">🧹 تحتاج تنظيف</span>';
  return '<span class="badge b-red">🔧 صيانة</span>';
}

function lodgeUnitOptions(units, selected = '') {
  return units
    .map(
      (u) =>
        `<option value="${esc(u.unitCode)}" ${u.unitCode === selected ? 'selected' : ''}>${esc(u.unitCode)} — ${esc(u.name)} (${u.nightlyRate} ج.م/ليلة)</option>`
    )
    .join('');
}

async function fetchLodgeOverview() {
  return api('/api/lodge/overview');
}

export async function renderLodgeUnits(root) {
  const data = await fetchLodgeOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">إجمالي الوحدات</div><div class="kpi-val">${s.totalUnits}</div></div>
      <div class="kpi-card"><div class="kpi-label">✨ جاهزة للتسكين</div><div class="kpi-val" style="color:var(--success);">${s.readyUnits}</div></div>
      <div class="kpi-card"><div class="kpi-label">🔑 مشغولة حالياً</div><div class="kpi-val" style="color:#2563eb;">${s.occupiedUnits}</div></div>
      <div class="kpi-card"><div class="kpi-label">🧹 تحتاج تنظيف</div><div class="kpi-val" style="color:var(--warning);">${s.cleaningUnits}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">وحدات الضيافة وحالة الجاهزية والتنظيف (${data.units.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-ldg">+ إضافة وحدة</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود</th><th>الاسم / النوع</th><th>السعة</th><th>سعر الليلة</th><th>الجاهزية</th><th>تغيير سريع للحالة</th></tr></thead>
          <tbody>
            ${
              data.units.length
                ? data.units
                    .map(
                      (u) => `<tr>
                        <td class="en"><strong>${esc(u.unitCode)}</strong></td>
                        <td><strong>${esc(u.name)}</strong><br/><span style="font-size:11.5px;color:var(--muted);">${esc(u.unitType)}</span></td>
                        <td class="num">${u.capacity} أفراد</td>
                        <td class="num">${fmtMoney(u.nightlyRate)}</td>
                        <td>${readinessBadge(u.readinessStatus)}</td>
                        <td class="actions-row" style="white-space:nowrap;">
                          <button class="btn btn-sm" data-rd-code="${esc(u.unitCode)}" data-rd="جاهزة">✨ جاهزة</button>
                          <button class="btn btn-sm" data-rd-code="${esc(u.unitCode)}" data-rd="تحتاج تنظيف">🧹 تنظيف</button>
                          <button class="btn btn-sm" data-rd-code="${esc(u.unitCode)}" data-rd="صيانة">🔧 صيانة</button>
                        </td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" style="color:var(--muted);">لا توجد وحدات ضيافة مسجّلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#btn-add-ldg').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">إضافة وحدة ضيافة</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="ldg-form" class="grid-2">
        <div class="field"><label>كود الوحدة (تلقائي إذا فارغ)</label><input name="unitCode" placeholder="LDG-001" /></div>
        <div class="field"><label>اسم الوحدة</label><input name="name" required /></div>
        <div class="field"><label>النوع</label><input name="unitType" value="شاليه / جناح" /></div>
        <div class="field"><label>السعة (أفراد)</label><input name="capacity" type="number" min="1" value="2" /></div>
        <div class="field"><label>سعر الليلة (ج.م)</label><input name="nightlyRate" type="number" min="0" value="0" /></div>
        <div class="field"><label>الجاهزية الأولية</label>
          <select name="readinessStatus"><option>جاهزة</option><option>تحتاج تنظيف</option><option>صيانة</option></select>
        </div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الوحدة</button>
      </form>
    `);
    document.getElementById('ldg-form').onsubmit = async (ev) => {
      ev.preventDefault();
      await api('/api/lodge/units', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
      closeModal();
      toast('تم حفظ وحدة الضيافة ✅');
      renderLodgeUnits(root);
    };
  };

  root.querySelectorAll('[data-rd-code]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/lodge/units/${encodeURIComponent(b.dataset.rdCode)}/readiness`, {
        method: 'PATCH',
        body: { readinessStatus: b.dataset.rd },
      });
      toast(`تم تحديث الجاهزية إلى ${b.dataset.rd} ✅`);
      renderLodgeUnits(root);
    };
  });
}

export async function renderLodgeBookings(root) {
  const data = await fetchLodgeOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">الحجوزات النشطة</div><div class="kpi-val">${s.activeBookings}</div></div>
      <div class="kpi-card"><div class="kpi-label">وصول / مغادرة اليوم</div><div class="kpi-val">${s.todayCheckIns}<span style="font-size:15px;color:var(--muted);"> / ${s.todayCheckOuts}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">الإيرادات المحصّلة (ج.م)</div><div class="kpi-val" style="color:var(--success);">${fmtNum(s.collectedRevenue, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">صافي الربح (ج.م)</div><div class="kpi-val" style="color:${s.netProfit >= 0 ? 'var(--primary)' : 'var(--danger)'};">${fmtNum(s.netProfit, 0)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">الحجوزات والإقامة (${data.bookings.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-bk" ${data.units.length ? '' : 'disabled'}>+ حجز جديد</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الوحدة</th><th>النزيل</th><th>الدخول ← المغادرة</th><th>الإجمالي / المدفوع</th><th>الدفع</th><th>الحالة</th><th>مرفقات خاصة</th><th>إجراءات</th></tr></thead>
          <tbody>
            ${
              data.bookings.length
                ? data.bookings
                    .map(
                      (bk) => `<tr>
                        <td class="en"><strong>${esc(bk.unitCode)}</strong></td>
                        <td><strong>${esc(bk.guestName)}</strong><br/><span class="en" style="font-size:11px;color:var(--muted);">${esc(bk.guestPhone || '')}</span></td>
                        <td class="en">${esc(bk.checkIn)} → ${esc(bk.checkOut)}<br/><span style="color:var(--muted);">${bk.nights} ليالي</span></td>
                        <td class="num">${fmtMoney(bk.totalAmount)}<br/><span style="color:${bk.remainingAmount > 0 ? 'var(--danger)' : 'var(--success)'};">مدفوع ${fmtNum(bk.paidAmount)}</span></td>
                        <td>${esc(bk.paymentMethod)}</td>
                        <td><span class="badge ${bk.status === 'قيد الإقامة' ? 'b-blue' : bk.status === 'مؤكد' ? 'b-green' : bk.status === 'ملغي' ? 'b-red' : 'b-orange'}">${esc(bk.status)}</span></td>
                        <td class="actions-row">${privateFileBtn(bk.guestIdFileId, '🔒 الهوية')} ${privateFileBtn(bk.receiptFileId, '🔒 الإيصال')}</td>
                        <td class="actions-row" style="white-space:nowrap;">
                          ${bk.status === 'مؤكد' ? `<button class="btn btn-sm btn-primary" data-bk-st="قيد الإقامة" data-bk-id="${esc(bk.id)}">🔑 دخول</button>` : ''}
                          ${bk.status === 'قيد الإقامة' ? `<button class="btn btn-sm" data-bk-st="تم المغادرة" data-bk-id="${esc(bk.id)}">🚪 خروج</button>` : ''}
                          ${bk.remainingAmount > 0 && bk.status !== 'ملغي' ? `<button class="btn btn-sm" data-bk-pay="${esc(bk.id)}">💰 سداد</button>` : ''}
                          ${['مؤكد', 'قيد الإقامة'].includes(bk.status) ? `<button class="btn btn-sm btn-danger" data-bk-st="ملغي" data-bk-id="${esc(bk.id)}">إلغاء</button>` : ''}
                        </td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="8" style="color:var(--muted);">لا توجد حجوزات مسجّلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const btn = root.querySelector('#btn-add-bk');
  if (btn && data.units.length) {
    btn.onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إنشاء حجز جديد (منع تداخل تلقائي)</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="bk-form" class="grid-2">
          <div class="field"><label>الوحدة</label><select name="unitCode">${lodgeUnitOptions(data.units)}</select></div>
          <div class="field"><label>اسم النزيل</label><input name="guestName" required /></div>
          <div class="field"><label>الهاتف</label><input name="guestPhone" /></div>
          <div class="field"><label>عدد الأفراد</label><input name="guestsCount" type="number" min="1" value="2" /></div>
          <div class="field"><label>تاريخ الدخول</label><input name="checkIn" type="date" value="${esc(data.today)}" required /></div>
          <div class="field"><label>تاريخ المغادرة</label><input name="checkOut" type="date" required /></div>
          <div class="field"><label>المدفوع حالياً (ج.م)</label><input name="paidAmount" type="number" min="0" value="0" /></div>
          <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions('تحويل بنكي')}</select></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة هوية النزيل (خاص PRIVATE)</label><input name="guestIdFile" type="file" accept="image/*,application/pdf" /></div>
          <div class="field" style="grid-column:1/-1;"><label>إيصال العربون/الدفع (خاص PRIVATE)</label><input name="receiptFile" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">تأكيد الحجز</button>
        </form>
      `);
      document.getElementById('bk-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const gf = fd.get('guestIdFile');
          const rf = fd.get('receiptFile');
          const guestIdFileId = gf && gf.size > 0 ? await uploadPrivateFile(gf, 'totos_lodge', 'lodge_bookings') : '';
          const receiptFileId = rf && rf.size > 0 ? await uploadPrivateFile(rf, 'totos_lodge', 'lodge_bookings') : '';
          await api('/api/lodge/bookings', {
            method: 'POST',
            body: {
              unitCode: fd.get('unitCode'),
              guestName: fd.get('guestName'),
              guestPhone: fd.get('guestPhone'),
              guestsCount: Number(fd.get('guestsCount') || 1),
              checkIn: fd.get('checkIn'),
              checkOut: fd.get('checkOut'),
              paidAmount: Number(fd.get('paidAmount') || 0),
              paymentMethod: fd.get('paymentMethod'),
              guestIdFileId,
              receiptFileId,
            },
          });
          closeModal();
          toast('تم تأكيد الحجز بنجاح ✅');
          renderLodgeBookings(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  }

  root.querySelectorAll('[data-bk-st]').forEach((b) => {
    b.onclick = async () => {
      try {
        const res = await api(`/api/lodge/bookings/${encodeURIComponent(b.dataset.bkId)}`, {
          method: 'PATCH',
          body: { status: b.dataset.bkSt },
        });
        toast(
          res.nextReadiness
            ? `تم التحديث إلى ${res.nextStatus} — حالة الوحدة: ${res.nextReadiness} ✅`
            : `تم تحديث الحجز إلى ${res.nextStatus} ✅`
        );
        renderLodgeBookings(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });

  root.querySelectorAll('[data-bk-pay]').forEach((b) => {
    b.onclick = () => {
      const bk = data.bookings.find((x) => x.id === b.dataset.bkPay);
      openModal(`
        <div class="card-head"><h3 class="card-title">سداد حجز ${esc(bk.guestName)}</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="bk-pay-form" class="grid-2">
          <div class="field"><label>إجمالي المدفوع (المبلغ الكلي ${esc(bk.totalAmount)})</label><input name="paidAmount" type="number" min="0" value="${esc(bk.totalAmount)}" required /></div>
          <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions(bk.paymentMethod)}</select></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة الإيصال (خاص PRIVATE)</label><input name="receiptFile" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">تأكيد السداد</button>
        </form>
      `);
      document.getElementById('bk-pay-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const patch = {
            paidAmount: Number(fd.get('paidAmount')),
            paymentMethod: fd.get('paymentMethod'),
          };
          const rf = fd.get('receiptFile');
          if (rf && rf.size > 0) patch.receiptFileId = await uploadPrivateFile(rf, 'totos_lodge', 'lodge_bookings');
          await api(`/api/lodge/bookings/${encodeURIComponent(bk.id)}`, { method: 'PATCH', body: patch });
          closeModal();
          toast('تم تسجيل السداد بنجاح ✅');
          renderLodgeBookings(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  });
}

export async function renderLodgeExpenses(root) {
  const data = await fetchLodgeOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">الإيرادات المحصّلة (ج.م)</div><div class="kpi-val" style="color:var(--success);">${fmtNum(s.collectedRevenue, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">إجمالي المصروفات (ج.م)</div><div class="kpi-val" style="color:var(--danger);">${fmtNum(s.totalExpenses, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">صافي الربح (ج.م)</div><div class="kpi-val">${fmtNum(s.netProfit, 0)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">مصروفات تشغيل اللودج (${data.expenses.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-lexp">+ إضافة مصروف</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>الوحدة</th><th>البند</th><th>الوصف</th><th>القيمة</th><th>طريقة الدفع</th><th>الإيصال</th><th>حذف</th></tr></thead>
          <tbody>
            ${
              data.expenses.length
                ? data.expenses
                    .map(
                      (e) => `<tr>
                        <td class="en">${esc(e.date)}</td>
                        <td class="en">${esc(e.unitCode)}</td>
                        <td><span class="badge">${esc(e.category)}</span></td>
                        <td>${esc(e.description || '—')}</td>
                        <td class="num"><strong>${fmtMoney(e.amount)}</strong></td>
                        <td>${esc(e.paymentMethod)}</td>
                        <td>${privateFileBtn(e.receiptFileId)}</td>
                        <td><button class="btn btn-sm btn-danger" data-del-lexp="${esc(e.id)}">حذف</button></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="8" style="color:var(--muted);">لا توجد مصروفات مسجّلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-add-lexp').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">إضافة مصروف تشغيل للودج</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="lexp-form" class="grid-2">
        <div class="field"><label>الوحدة</label><select name="unitCode"><option value="عام">عام</option>${lodgeUnitOptions(data.units)}</select></div>
        <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(data.today)}" required /></div>
        <div class="field"><label>البند</label>
          <select name="category">
            <option>نظافة وتجهيز</option>
            <option>كهرباء ومياه وغاز</option>
            <option>صيانة</option>
            <option>ضيافة ومستلزمات</option>
            <option>عمولة منصة حجز</option>
            <option>أخرى</option>
          </select>
        </div>
        <div class="field"><label>القيمة (ج.م)</label><input name="amount" type="number" step="0.01" min="1" required /></div>
        <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions('نقدي')}</select></div>
        <div class="field"><label>الوصف</label><input name="description" /></div>
        <div class="field" style="grid-column:1/-1;"><label>صورة الإيصال (خاص PRIVATE)</label><input name="receipt" type="file" accept="image/*,application/pdf" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ المصروف</button>
      </form>
    `);
    document.getElementById('lexp-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        const f = fd.get('receipt');
        const receiptFileId = f && f.size > 0 ? await uploadPrivateFile(f, 'totos_lodge', 'lodge_expenses') : '';
        await api('/api/lodge/expenses', {
          method: 'POST',
          body: {
            unitCode: fd.get('unitCode'),
            date: fd.get('date'),
            category: fd.get('category'),
            amount: Number(fd.get('amount')),
            paymentMethod: fd.get('paymentMethod'),
            description: fd.get('description'),
            receiptFileId,
          },
        });
        closeModal();
        toast('تم تسجيل مصروف التشغيل ✅');
        renderLodgeExpenses(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };
  root.querySelectorAll('[data-del-lexp]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('حذف هذا المصروف؟')) return;
      try {
        await api(`/api/lodge/expenses/${encodeURIComponent(b.dataset.delLexp)}`, { method: 'DELETE' });
        toast('تم حذف المصروف ✅');
        renderLodgeExpenses(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}
