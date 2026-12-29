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

function renderAlertsStrip(alerts) {
  if (!alerts || !alerts.length) return '';
  return `
    <div class="alert-strip">
      ${alerts
        .slice(0, 6)
        .map(
          (a) =>
            `<div class="alert-item ${a.severity === 'danger' ? 'alert-danger' : 'alert-warn'}">${
              a.severity === 'danger' ? '🔴' : '⚠️'
            } ${esc(a.message)}</div>`
        )
        .join('')}
    </div>
  `;
}

function daysBadge(days) {
  if (days === null || days === undefined) return '<span class="badge">غير محدد</span>';
  if (days < 0) return `<span class="badge b-red">منتهي (${Math.abs(days)} ي)</span>`;
  if (days <= 30) return `<span class="badge b-amber">متبقي ${days} ي</span>`;
  return `<span class="badge b-green">${days} يوم</span>`;
}

function oilProgressHtml(s) {
  const pct = Math.min(100, Math.max(0, Math.round((s.kmSinceOil / Math.max(s.oilIntervalKm || 1000, 1)) * 100)));
  const colorClass = s.oilStatus === 'متأخر' ? 'fill-danger' : s.oilStatus === 'قريب' ? 'fill-warn' : 'fill-ok';
  const badgeClass = s.oilStatus === 'متأخر' ? 'b-red' : s.oilStatus === 'قريب' ? 'b-amber' : 'b-green';
  return `
    <div style="min-width:140px;">
      <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; margin-bottom:4px;">
        <span class="badge ${badgeClass}">${esc(s.oilStatus)}</span>
        <span class="num">${s.oilRemainingKm <= 0 ? `متأخر ${Math.abs(s.oilRemainingKm)} كم` : `متبقي ${s.oilRemainingKm} كم`}</span>
      </div>
      <div class="progress-bar"><div class="progress-fill ${colorClass}" style="width:${pct}%;"></div></div>
    </div>
  `;
}

function scooterOptions(fleet, selected = '') {
  return fleet
    .map(
      (s) =>
        `<option value="${esc(s.code)}" ${s.code === selected ? 'selected' : ''}>${esc(s.code)} — ${esc(s.model || s.plateNumber || 'سكوتر')}</option>`
    )
    .join('');
}

async function fetchScooterOverview() {
  return api('/api/scooter/overview');
}

export async function renderScooterFleet(root) {
  const data = await fetchScooterOverview();
  const s = data.summary;
  root.innerHTML = `
    ${renderAlertsStrip(data.alerts)}
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">إجمالي الأسطول / النشط</div><div class="kpi-val">${s.totalScooters}<span style="font-size:16px;color:var(--muted);"> / ${s.activeScooters}</span></div></div>
      <div class="kpi-card"><div class="kpi-label">إجمالي الإنفاق (ج.م)</div><div class="kpi-val">${fmtNum(s.totalFleetSpend, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">تنبيهات تغيير الزيت</div><div class="kpi-val" style="color:${s.oilDueCount > 0 ? 'var(--danger)' : 'var(--success)'};">${s.oilDueCount}</div></div>
      <div class="kpi-card"><div class="kpi-label">متوسط الاستهلاك (كم/لتر)</div><div class="kpi-val">${fmtNum(s.avgKmPerLiter, 1)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">أسطول السكوتر ومتابعة الزيت (${data.fleet.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-sct">+ إضافة / تعديل سكوتر</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود / اللوحة</th><th>الموديل</th><th>السائق</th><th>العداد (كم)</th><th>حالة الزيت</th><th>الحالة</th><th>إجراء</th></tr></thead>
          <tbody>
            ${
              data.fleet.length
                ? data.fleet
                    .map(
                      (sc) => `<tr>
                        <td class="en"><strong>${esc(sc.code)}</strong><br/><span style="color:var(--muted);">${esc(sc.plateNumber || '—')}</span></td>
                        <td>${esc(sc.model || '—')}<br/><span class="en" style="font-size:11.5px;color:var(--muted);">${esc(sc.year || '')} ${esc(sc.fuelType || '')}</span></td>
                        <td>${esc(sc.driverName || '—')}</td>
                        <td class="num"><strong>${fmtNum(sc.currentOdometer)}</strong></td>
                        <td>${oilProgressHtml(sc)}</td>
                        <td><span class="badge ${sc.status === 'نشط' ? 'b-green' : sc.status === 'في الصيانة' ? 'b-amber' : 'b-red'}">${esc(sc.status)}</span></td>
                        <td><button class="btn btn-sm" data-edit-sct="${esc(sc.code)}">تعديل</button></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="color:var(--muted);">لا توجد سكوترات مسجّلة بعد. أضف أول سكوتر (مثلاً SCT-001).</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openScooterModal = (existing = null) => {
    const f = existing || {};
    openModal(`
      <div class="card-head"><h3 class="card-title">${existing ? `تعديل ${esc(f.code)}` : 'إضافة سكوتر جديد'}</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="sct-form" class="grid-2">
        <div class="field"><label>كود السكوتر (تلقائي إذا تُرك فارغاً)</label><input name="code" value="${esc(f.code || '')}" placeholder="SCT-001" ${existing ? 'readonly' : ''} /></div>
        <div class="field"><label>رقم اللوحة</label><input name="plateNumber" value="${esc(f.plateNumber || '')}" /></div>
        <div class="field"><label>الموديل</label><input name="model" value="${esc(f.model || '')}" required /></div>
        <div class="field"><label>السنة</label><input name="year" value="${esc(f.year || '')}" /></div>
        <div class="field"><label>اسم السائق</label><input name="driverName" value="${esc(f.driverName || '')}" /></div>
        <div class="field"><label>نوع البنزين</label>
          <select name="fuelType">
            ${Object.keys(data.settings.fuelPrices || {})
              .map((ft) => `<option value="${esc(ft)}" ${ft === (f.fuelType || 'بنزين 92') ? 'selected' : ''}>${esc(ft)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field"><label>العداد الحالي (كم)</label><input name="currentOdometer" type="number" min="0" value="${esc(f.currentOdometer ?? 0)}" /></div>
        <div class="field"><label>فاصل تغيير الزيت (كم)</label><input name="oilIntervalKm" type="number" min="100" value="${esc(f.oilIntervalKm ?? data.settings.defaultOilIntervalKm)}" /></div>
        <div class="field"><label>عداد آخر تغيير زيت (كم)</label><input name="lastOilOdometer" type="number" min="0" value="${esc(f.lastOilOdometer ?? 0)}" /></div>
        <div class="field"><label>الحالة</label>
          <select name="status">
            ${['نشط', 'في الصيانة', 'متوقف'].map((st) => `<option ${st === (f.status || 'نشط') ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </div>
        <div class="field" style="grid-column:1/-1;"><label>ملاحظات</label><input name="notes" value="${esc(f.notes || '')}" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ السكوتر</button>
      </form>
    `);
    document.getElementById('sct-form').onsubmit = async (ev) => {
      ev.preventDefault();
      try {
        await api('/api/scooter/fleet', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
        closeModal();
        toast('تم حفظ بيانات السكوتر ✅');
        renderScooterFleet(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };

  root.querySelector('#btn-add-sct').onclick = () => openScooterModal(null);
  root.querySelectorAll('[data-edit-sct]').forEach((b) => {
    b.onclick = () => {
      const sc = data.fleet.find((x) => x.code === b.dataset.editSct);
      openScooterModal(sc);
    };
  });
}

export async function renderScooterFuel(root) {
  const data = await fetchScooterOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">إجمالي تكلفة البنزين (ج.م)</div><div class="kpi-val">${fmtNum(s.totalFuelCost, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">إجمالي اللترات</div><div class="kpi-val">${fmtNum(s.totalLiters, 1)}</div></div>
      <div class="kpi-card"><div class="kpi-label">المسافة المسجلة (كم)</div><div class="kpi-val">${fmtNum(s.totalDistance, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">متوسط تكلفة الكم (ج.م)</div><div class="kpi-val">${fmtNum(s.avgCostPerKm, 2)}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">سجل التفويل والبنزين (${data.fuelLogs.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-fuel" ${data.fleet.length ? '' : 'disabled'}>+ تسجيل تفويل</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>السكوتر</th><th>المحطة</th><th>العداد (مسافة)</th><th>اللترات</th><th>المبلغ (إكرامية)</th><th>كم/لتر</th><th>ج.م/كم</th><th>الدفع</th><th>الريسيت</th></tr></thead>
          <tbody>
            ${
              data.fuelLogs.length
                ? data.fuelLogs
                    .map(
                      (f) => `<tr>
                        <td class="en">${esc(f.date)}</td>
                        <td class="en"><strong>${esc(f.scooterCode)}</strong></td>
                        <td>${esc(f.station)}</td>
                        <td class="num">${fmtNum(f.odometer)} <span style="color:var(--muted);">(+${fmtNum(f.distance)})</span></td>
                        <td class="num">${fmtNum(f.liters, 2)}</td>
                        <td class="num"><strong>${fmtMoney(f.paidAmount)}</strong>${f.tip > 0 ? `<br/><span style="font-size:11px;color:var(--muted);">إكرامية ${f.tip}</span>` : ''}</td>
                        <td class="num">${fmtNum(f.kmPerLiter, 1)}</td>
                        <td class="num">${fmtNum(f.costPerKm, 2)}</td>
                        <td>${esc(f.paymentMethod)}</td>
                        <td>${privateFileBtn(f.receiptFileId)}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="10" style="color:var(--muted);">لا توجد سجلات تفويل بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const btn = root.querySelector('#btn-add-fuel');
  if (btn && data.fleet.length) {
    btn.onclick = () => {
      const firstScooter = data.fleet[0];
      const fuelPrices = data.settings.fuelPrices || {};
      const stationOpts = (data.settings.stations || []).map((st) => `<option value="${esc(st)}">${esc(st)}</option>`).join('');
      const fuelTypeOpts = Object.keys(fuelPrices)
        .map((ft) => `<option value="${esc(ft)}" ${ft === (firstScooter.fuelType || 'بنزين 92') ? 'selected' : ''}>${esc(ft)} (${fuelPrices[ft]} ج.م)</option>`)
        .join('');

      openModal(`
        <div class="card-head"><h3 class="card-title">تسجيل تفويل بنزين</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="fuel-form" class="grid-2">
          <div class="field"><label>السكوتر</label><select name="scooterCode" id="fuel-sc-sel">${scooterOptions(data.fleet)}</select></div>
          <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(data.today)}" required /></div>
          <div class="field"><label>العداد السابق (كم)</label><input name="prevOdometer" id="fuel-prev" type="number" min="0" value="${esc(firstScooter.currentOdometer || 0)}" /></div>
          <div class="field"><label>العداد الحالي (كم)</label><input name="odometer" id="fuel-odo" type="number" min="0" value="${esc(firstScooter.currentOdometer || 0)}" required /></div>
          <div class="field"><label>نوع البنزين</label><select name="fuelType" id="fuel-type">${fuelTypeOpts}</select></div>
          <div class="field"><label>سعر اللتر (ج.م)</label><input name="pricePerLiter" id="fuel-price" type="number" step="0.01" value="${esc(fuelPrices[firstScooter.fuelType || 'بنزين 92'] || 15.25)}" /></div>
          <div class="field"><label>قيمة العداد (ج.م)</label><input name="meterCost" id="fuel-meter" type="number" step="0.01" min="1" required /></div>
          <div class="field"><label>المدفوع فعلياً (ج.م)</label><input name="paidAmount" id="fuel-paid" type="number" step="0.01" min="0" placeholder="مساوٍ للعداد إذا فارغ" /></div>
          <div class="field"><label>المحطة</label><select name="station">${stationOpts}</select></div>
          <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions('نقدي')}</select></div>
          <div class="card" style="grid-column:1/-1; background:var(--surface-2); padding:10px;" id="fuel-preview">أدخل العداد والمبلغ لمعاينة الحساب التلقائي...</div>
          <div class="field" style="grid-column:1/-1;"><label>صورة الريسيت (خاص PRIVATE)</label><input name="receipt" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ التفويل ومزامنة العداد</button>
        </form>
      `);

      const recalc = () => {
        const prev = Number(document.getElementById('fuel-prev').value || 0);
        const odo = Number(document.getElementById('fuel-odo').value || 0);
        const price = Number(document.getElementById('fuel-price').value || 0);
        const meter = Number(document.getElementById('fuel-meter').value || 0);
        const paidRaw = Number(document.getElementById('fuel-paid').value || 0);
        const paid = paidRaw > 0 ? paidRaw : meter;
        const dist = Math.max(0, odo - prev);
        const liters = price > 0 ? meter / price : 0;
        const tip = Math.max(0, paid - meter);
        const kpl = dist > 0 && liters > 0 ? dist / liters : 0;
        const cpk = dist > 0 ? paid / dist : 0;
        document.getElementById('fuel-preview').innerHTML = `
          <div style="display:flex; flex-wrap:wrap; gap:12px; font-size:12.5px;">
            <span>المسافة: <strong class="num">${fmtNum(dist)} كم</strong></span>
            <span>اللترات: <strong class="num">${fmtNum(liters, 2)} ل</strong></span>
            <span>الإكرامية: <strong class="num">${fmtNum(tip, 2)} ج.م</strong></span>
            <span>الكفاءة: <strong class="num">${fmtNum(kpl, 1)} كم/ل</strong></span>
            <span>التكلفة: <strong class="num">${fmtNum(cpk, 2)} ج.م/كم</strong></span>
          </div>
        `;
      };

      document.getElementById('fuel-sc-sel').onchange = (ev) => {
        const sc = data.fleet.find((x) => x.code === ev.target.value);
        if (sc) {
          document.getElementById('fuel-prev').value = sc.currentOdometer || 0;
          document.getElementById('fuel-odo').value = sc.currentOdometer || 0;
          if (sc.fuelType && fuelPrices[sc.fuelType]) {
            document.getElementById('fuel-type').value = sc.fuelType;
            document.getElementById('fuel-price').value = fuelPrices[sc.fuelType];
          }
          recalc();
        }
      };
      document.getElementById('fuel-type').onchange = (ev) => {
        const p = fuelPrices[ev.target.value];
        if (p) document.getElementById('fuel-price').value = p;
        recalc();
      };
      ['fuel-prev', 'fuel-odo', 'fuel-price', 'fuel-meter', 'fuel-paid'].forEach((id) => {
        document.getElementById(id).oninput = recalc;
      });
      recalc();

      document.getElementById('fuel-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          let receiptFileId = '';
          const f = fd.get('receipt');
          if (f && f.size > 0) receiptFileId = await uploadPrivateFile(f, 'totos_scooter', 'scooter_fuel');
          await api('/api/scooter/fuel', {
            method: 'POST',
            body: {
              scooterCode: fd.get('scooterCode'),
              date: fd.get('date'),
              prevOdometer: Number(fd.get('prevOdometer') || 0),
              odometer: Number(fd.get('odometer') || 0),
              fuelType: fd.get('fuelType'),
              pricePerLiter: Number(fd.get('pricePerLiter') || 0),
              meterCost: Number(fd.get('meterCost') || 0),
              paidAmount: Number(fd.get('paidAmount') || 0),
              station: fd.get('station'),
              paymentMethod: fd.get('paymentMethod'),
              receiptFileId,
            },
          });
          closeModal();
          toast('تم تسجيل التفويل ومزامنة العداد ✅');
          renderScooterFuel(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  }
}

export async function renderScooterMaintenance(root) {
  const data = await fetchScooterOverview();
  const s = data.summary;
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">إجمالي الصيانة (ج.م)</div><div class="kpi-val">${fmtNum(s.totalMaintenanceCost, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">عدد العمليات</div><div class="kpi-val">${data.maintenanceLogs.length}</div></div>
      <div class="kpi-card"><div class="kpi-label">سكوترات بحاجة لتغيير زيت</div><div class="kpi-val" style="color:${s.oilDueCount > 0 ? 'var(--danger)' : 'var(--success)'};">${s.oilDueCount}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">سجل الصيانة وتغيير الزيت (${data.maintenanceLogs.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-maint" ${data.fleet.length ? '' : 'disabled'}>+ تسجيل صيانة</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>السكوتر</th><th>الفئة</th><th>الوصف</th><th>العداد</th><th>قطع + مصنعية</th><th>الإجمالي</th><th>الدفع</th><th>الريسيت</th></tr></thead>
          <tbody>
            ${
              data.maintenanceLogs.length
                ? data.maintenanceLogs
                    .map(
                      (m) => `<tr>
                        <td class="en">${esc(m.date)}</td>
                        <td class="en"><strong>${esc(m.scooterCode)}</strong></td>
                        <td><span class="badge ${m.isOilChange ? 'b-orange' : ''}">${esc(m.category)}</span></td>
                        <td>${esc(m.description || '—')}</td>
                        <td class="num">${fmtNum(m.odometer)}</td>
                        <td class="num">${fmtNum(m.partsCost)} + ${fmtNum(m.laborCost)}</td>
                        <td class="num"><strong>${fmtMoney(m.totalCost)}</strong></td>
                        <td>${esc(m.paymentMethod)}</td>
                        <td>${privateFileBtn(m.receiptFileId)}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="9" style="color:var(--muted);">لا توجد سجلات صيانة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  const btn = root.querySelector('#btn-add-maint');
  if (btn && data.fleet.length) {
    btn.onclick = () => {
      const catOpts = (data.settings.maintenanceCategories || [])
        .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`)
        .join('');
      openModal(`
        <div class="card-head"><h3 class="card-title">تسجيل صيانة / تغيير زيت</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="maint-form" class="grid-2">
          <div class="field"><label>السكوتر</label><select name="scooterCode">${scooterOptions(data.fleet)}</select></div>
          <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(data.today)}" required /></div>
          <div class="field"><label>الفئة</label><select name="category">${catOpts}</select></div>
          <div class="field"><label>قراءة العداد (كم)</label><input name="odometer" type="number" min="0" value="${esc(data.fleet[0].currentOdometer || 0)}" /></div>
          <div class="field"><label>تكلفة القطع (ج.م)</label><input name="partsCost" type="number" step="0.01" value="0" /></div>
          <div class="field"><label>المصنعية (ج.م)</label><input name="laborCost" type="number" step="0.01" value="0" /></div>
          <div class="field"><label>الورشة</label><input name="workshop" /></div>
          <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions('نقدي')}</select></div>
          <div class="field" style="grid-column:1/-1;"><label>الوصف</label><input name="description" placeholder="مثال: تغيير زيت + فلتر" /></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة الفاتورة (خاص PRIVATE)</label><input name="receipt" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الصيانة</button>
        </form>
      `);
      document.getElementById('maint-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          let receiptFileId = '';
          const f = fd.get('receipt');
          if (f && f.size > 0) receiptFileId = await uploadPrivateFile(f, 'totos_scooter', 'scooter_maintenance');
          await api('/api/scooter/maintenance', {
            method: 'POST',
            body: {
              scooterCode: fd.get('scooterCode'),
              date: fd.get('date'),
              category: fd.get('category'),
              odometer: Number(fd.get('odometer') || 0),
              partsCost: Number(fd.get('partsCost') || 0),
              laborCost: Number(fd.get('laborCost') || 0),
              workshop: fd.get('workshop'),
              paymentMethod: fd.get('paymentMethod'),
              description: fd.get('description'),
              receiptFileId,
            },
          });
          closeModal();
          toast('تم تسجيل الصيانة وتحديث حالة الزيت ✅');
          renderScooterMaintenance(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  }
}

export async function renderScooterExpenses(root) {
  const data = await fetchScooterOverview();
  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-label">إجمالي المصروفات الأخرى (ج.م)</div><div class="kpi-val">${fmtNum(data.summary.totalOtherExpenses, 0)}</div></div>
      <div class="kpi-card"><div class="kpi-label">عدد السجلات</div><div class="kpi-val">${data.expenses.length}</div></div>
    </div>
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">المصروفات الأخرى (${data.expenses.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-scexp">+ إضافة مصروف</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>السكوتر</th><th>البند</th><th>الوصف</th><th>القيمة</th><th>طريقة الدفع</th><th>الإيصال</th></tr></thead>
          <tbody>
            ${
              data.expenses.length
                ? data.expenses
                    .map(
                      (e) => `<tr>
                        <td class="en">${esc(e.date)}</td>
                        <td class="en">${esc(e.scooterCode)}</td>
                        <td><span class="badge">${esc(e.category)}</span></td>
                        <td>${esc(e.description || '—')}</td>
                        <td class="num"><strong>${fmtMoney(e.amount)}</strong></td>
                        <td>${esc(e.paymentMethod)}</td>
                        <td>${privateFileBtn(e.receiptFileId)}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="7" style="color:var(--muted);">لا توجد مصروفات مسجلة.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-add-scexp').onclick = () => {
    const catOpts = (data.settings.expenseCategories || []).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    openModal(`
      <div class="card-head"><h3 class="card-title">تسجيل مصروف سكوتر</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="scexp-form" class="grid-2">
        <div class="field"><label>السكوتر</label><select name="scooterCode"><option value="عام">عام (كل الأسطول)</option>${scooterOptions(data.fleet)}</select></div>
        <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(data.today)}" required /></div>
        <div class="field"><label>البند</label><select name="category">${catOpts}</select></div>
        <div class="field"><label>القيمة (ج.م)</label><input name="amount" type="number" step="0.01" min="1" required /></div>
        <div class="field"><label>طريقة الدفع</label><select name="paymentMethod">${paymentMethodOptions('نقدي')}</select></div>
        <div class="field"><label>الوصف</label><input name="description" /></div>
        <div class="field" style="grid-column:1/-1;"><label>صورة الإيصال (خاص PRIVATE)</label><input name="receipt" type="file" accept="image/*,application/pdf" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ المصروف</button>
      </form>
    `);
    document.getElementById('scexp-form').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target);
      try {
        let receiptFileId = '';
        const f = fd.get('receipt');
        if (f && f.size > 0) receiptFileId = await uploadPrivateFile(f, 'totos_scooter', 'scooter_maintenance');
        await api('/api/scooter/expenses', {
          method: 'POST',
          body: {
            scooterCode: fd.get('scooterCode'),
            date: fd.get('date'),
            category: fd.get('category'),
            amount: Number(fd.get('amount')),
            paymentMethod: fd.get('paymentMethod'),
            description: fd.get('description'),
            receiptFileId,
          },
        });
        closeModal();
        toast('تم تسجيل المصروف ✅');
        renderScooterExpenses(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  };
}

export async function renderScooterParts(root) {
  const data = await fetchScooterOverview();
  root.innerHTML = `
    <div class="card">
      <div class="card-head">
        <h3 class="card-title">كتالوج قطع الغيار (${data.parts.length})</h3>
        <button class="btn btn-primary btn-sm" id="btn-add-part">+ إضافة قطعة غيار</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود</th><th>الاسم</th><th>الفئة</th><th>الموديل المتوافق</th><th>السعر</th><th>الرصيد / الحد</th><th>المورد</th><th>حركة سريعة</th></tr></thead>
          <tbody>
            ${
              data.parts.length
                ? data.parts
                    .map(
                      (p) => `<tr>
                        <td class="en">${esc(p.partCode)}</td>
                        <td><strong>${esc(p.name)}</strong></td>
                        <td>${esc(p.category)}</td>
                        <td>${esc(p.compatibleModel || '—')}</td>
                        <td class="num">${fmtMoney(p.unitPrice)}</td>
                        <td class="num"><span class="badge ${p.qty <= 0 ? 'b-red' : p.qty <= p.minQty ? 'b-amber' : 'b-green'}">${esc(fmtNum(p.qty))} / ${esc(fmtNum(p.minQty))}</span></td>
                        <td>${esc(p.supplier || '—')}</td>
                        <td class="actions-row" style="white-space:nowrap;">
                          <button class="btn btn-sm btn-primary" data-pt-id="${esc(p.id)}" data-pt-d="1">+1</button>
                          <button class="btn btn-sm" data-pt-id="${esc(p.id)}" data-pt-d="-1">-1</button>
                        </td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="8" style="color:var(--muted);">لا توجد قطع غيار مسجّلة بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-add-part').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">إضافة قطعة غيار</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
      <form id="part-form" class="grid-2">
        <div class="field"><label>اسم القطعة</label><input name="name" required /></div>
        <div class="field"><label>الفئة</label><input name="category" placeholder="زيوت / فرامل / كهرباء" /></div>
        <div class="field"><label>الموديل المتوافق</label><input name="compatibleModel" /></div>
        <div class="field"><label>سعر الوحدة (ج.م)</label><input name="unitPrice" type="number" step="0.01" value="0" /></div>
        <div class="field"><label>الكمية الحالية</label><input name="qty" type="number" min="0" value="0" /></div>
        <div class="field"><label>حد التنبيه الأدنى</label><input name="minQty" type="number" min="0" value="2" /></div>
        <div class="field" style="grid-column:1/-1;"><label>المورد</label><input name="supplier" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ القطعة</button>
      </form>
    `);
    document.getElementById('part-form').onsubmit = async (ev) => {
      ev.preventDefault();
      await api('/api/scooter/parts', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
      closeModal();
      toast('تم حفظ قطعة الغيار ✅');
      renderScooterParts(root);
    };
  };
  root.querySelectorAll('[data-pt-id]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/scooter/parts/${encodeURIComponent(b.dataset.ptId)}`, {
        method: 'PATCH',
        body: { delta: Number(b.dataset.ptD) },
      });
      toast('تم تحديث رصيد القطعة ✅');
      renderScooterParts(root);
    };
  });
}

export async function renderScooterLicenses(root) {
  const data = await fetchScooterOverview();
  root.innerHTML = `
    ${renderAlertsStrip(data.alerts.filter((a) => a.type === 'license'))}
    <div class="card">
      <div class="card-head"><h3 class="card-title">التراخيص والتأمين والمستندات الخاصة (PRIVATE)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>السكوتر</th><th>رخصة المركبة</th><th>التأمين</th><th>رخصة السائق</th><th>المرفقات الخاصة</th><th>تحديث</th></tr></thead>
          <tbody>
            ${
              data.fleet.length
                ? data.fleet
                    .map(
                      (sc) => `<tr>
                        <td class="en"><strong>${esc(sc.code)}</strong><br/><span style="color:var(--muted);">${esc(sc.driverName || sc.plateNumber || '')}</span></td>
                        <td><span class="en">${esc(sc.licenseExpiry || '—')}</span><br/>${daysBadge(sc.licenseDaysLeft)}</td>
                        <td><span class="en">${esc(sc.insuranceExpiry || '—')}</span><br/>${daysBadge(sc.insuranceDaysLeft)}</td>
                        <td><span class="en">${esc(sc.driverLicenseExpiry || '—')}</span><br/>${daysBadge(sc.driverLicenseDaysLeft)}</td>
                        <td class="actions-row">
                          ${privateFileBtn(sc.licenseFileId, '🔒 المركبة')}
                          ${privateFileBtn(sc.insuranceFileId, '🔒 التأمين')}
                          ${privateFileBtn(sc.driverLicenseFileId, '🔒 السائق')}
                        </td>
                        <td><button class="btn btn-sm btn-primary" data-lic-code="${esc(sc.code)}">تحديث</button></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" style="color:var(--muted);">أضف سكوتراً من شاشة الأسطول أولاً.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-lic-code]').forEach((b) => {
    b.onclick = () => {
      const sc = data.fleet.find((x) => x.code === b.dataset.licCode);
      openModal(`
        <div class="card-head"><h3 class="card-title">تحديث تراخيص ${esc(sc.code)}</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="lic-form" class="grid-2">
          <div class="field"><label>رقم رخصة السكوتر</label><input name="licenseNumber" value="${esc(sc.licenseNumber || '')}" /></div>
          <div class="field"><label>انتهاء رخصة السكوتر</label><input name="licenseExpiry" type="date" value="${esc(sc.licenseExpiry || '')}" /></div>
          <div class="field"><label>انتهاء التأمين</label><input name="insuranceExpiry" type="date" value="${esc(sc.insuranceExpiry || '')}" /></div>
          <div class="field"><label>رقم رخصة السائق</label><input name="driverLicenseNo" value="${esc(sc.driverLicenseNo || '')}" /></div>
          <div class="field" style="grid-column:1/-1;"><label>انتهاء رخصة السائق</label><input name="driverLicenseExpiry" type="date" value="${esc(sc.driverLicenseExpiry || '')}" /></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة رخصة المركبة (خاص PRIVATE)</label><input name="licenseFile" type="file" accept="image/*,application/pdf" /></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة وثيقة التأمين (خاص PRIVATE)</label><input name="insuranceFile" type="file" accept="image/*,application/pdf" /></div>
          <div class="field" style="grid-column:1/-1;"><label>صورة رخصة السائق (خاص PRIVATE)</label><input name="driverLicenseFile" type="file" accept="image/*,application/pdf" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ التراخيص والمستندات</button>
        </form>
      `);
      document.getElementById('lic-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        try {
          const patch = {
            licenseNumber: fd.get('licenseNumber'),
            licenseExpiry: fd.get('licenseExpiry'),
            insuranceExpiry: fd.get('insuranceExpiry'),
            driverLicenseNo: fd.get('driverLicenseNo'),
            driverLicenseExpiry: fd.get('driverLicenseExpiry'),
          };
          const f1 = fd.get('licenseFile');
          const f2 = fd.get('insuranceFile');
          const f3 = fd.get('driverLicenseFile');
          if (f1 && f1.size > 0) patch.licenseFileId = await uploadPrivateFile(f1, 'totos_scooter', 'scooter_licenses');
          if (f2 && f2.size > 0) patch.insuranceFileId = await uploadPrivateFile(f2, 'totos_scooter', 'scooter_licenses');
          if (f3 && f3.size > 0) patch.driverLicenseFileId = await uploadPrivateFile(f3, 'totos_scooter', 'scooter_licenses');
          await api(`/api/scooter/fleet/${encodeURIComponent(sc.code)}/licenses`, {
            method: 'PATCH',
            body: patch,
          });
          closeModal();
          toast('تم تحديث التراخيص بنجاح ✅');
          renderScooterLicenses(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };
  });
}

export async function renderScooterSettings(root) {
  const data = await fetchScooterOverview();
  const st = data.settings;
  root.innerHTML = `
    <div class="card">
      <div class="card-head"><h3 class="card-title">إعدادات أسعار الوقود والمحطات والتصنيفات</h3></div>
      <form id="sct-set-form" class="grid-2">
        <div class="field"><label>سعر بنزين 80 (ج.م/لتر)</label><input name="p80" type="number" step="0.01" value="${esc(st.fuelPrices?.['بنزين 80'] ?? 13.75)}" /></div>
        <div class="field"><label>سعر بنزين 92 (ج.م/لتر)</label><input name="p92" type="number" step="0.01" value="${esc(st.fuelPrices?.['بنزين 92'] ?? 15.25)}" /></div>
        <div class="field"><label>سعر بنزين 95 (ج.م/لتر)</label><input name="p95" type="number" step="0.01" value="${esc(st.fuelPrices?.['بنزين 95'] ?? 17.0)}" /></div>
        <div class="field"><label>فاصل تغيير الزيت الافتراضي (كم)</label><input name="defaultOilIntervalKm" type="number" min="100" value="${esc(st.defaultOilIntervalKm)}" /></div>
        <div class="field"><label>أيام التنبيه قبل انتهاء الرخصة</label><input name="licenseAlertDays" type="number" min="1" value="${esc(st.licenseAlertDays)}" /></div>
        <div class="field" style="grid-column:1/-1;"><label>المحطات (مفصولة بفاصلة)</label><input name="stations" value="${esc((st.stations || []).join(', '))}" /></div>
        <div class="field" style="grid-column:1/-1;"><label>بنود الصيانة (مفصولة بفاصلة)</label><input name="maintenanceCategories" value="${esc((st.maintenanceCategories || []).join(', '))}" /></div>
        <div class="field" style="grid-column:1/-1;"><label>بنود المصروفات الأخرى (مفصولة بفاصلة)</label><input name="expenseCategories" value="${esc((st.expenseCategories || []).join(', '))}" /></div>
        <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الإعدادات</button>
      </form>
    </div>
  `;
  root.querySelector('#sct-set-form').onsubmit = async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const splitCsv = (v) =>
      String(v || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    try {
      await api('/api/scooter/settings', {
        method: 'PUT',
        body: {
          fuelPrices: {
            'بنزين 80': Number(fd.get('p80') || 13.75),
            'بنزين 92': Number(fd.get('p92') || 15.25),
            'بنزين 95': Number(fd.get('p95') || 17.0),
          },
          defaultOilIntervalKm: Number(fd.get('defaultOilIntervalKm') || 1000),
          licenseAlertDays: Number(fd.get('licenseAlertDays') || 30),
          stations: splitCsv(fd.get('stations')),
          maintenanceCategories: splitCsv(fd.get('maintenanceCategories')),
          expenseCategories: splitCsv(fd.get('expenseCategories')),
        },
      });
      toast('تم حفظ إعدادات الأسطول بنجاح ✅');
      renderScooterSettings(root);
    } catch (err) {
      toast(err.message, true);
    }
  };
}
