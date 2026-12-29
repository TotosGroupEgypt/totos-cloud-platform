import { api, uploadPrivateFile } from '../core/api.js';
import { icon } from '../core/icons.js';
import { STATE } from '../core/state.js';
import { closeModal, esc, openModal, privateFileBtn, toast } from '../core/utils.js';

const OPS_FILTER_TABS = [
  { id: 'قيد المراجعة', label: 'قيد المراجعة' },
  { id: 'مطلوب شراء', label: 'مطلوب شراء' },
  { id: 'تم الشراء', label: 'تم الشراء' },
  { id: 'متوفر بالمخزن', label: 'متوفر بالمخزن' },
  { id: 'تم الاستلام بالمخزن', label: 'تم الاستلام بالمخزن' },
  { id: 'ملغي', label: 'ملغي' },
  { id: 'ALL', label: 'الكل' },
];

function statusBadgeClass(st) {
  if (st === 'مطلوب شراء') return 'b-orange';
  if (st === 'متوفر بالمخزن' || st === 'تم الاستلام بالمخزن') return 'b-green';
  if (st === 'تم الشراء') return 'b-blue';
  if (st === 'ملغي') return 'b-red';
  return 'b-amber';
}

function copyText(text, label) {
  if (!text) return;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(() => toast(`تم نسخ ${label} ✅`)).catch(() => toast(text));
  } else {
    toast(text);
  }
}

export async function renderOps(root) {
  const data = await api('/api/amazon/orders');
  const allOrders = data.orders || [];
  if (!STATE.opsFilter) STATE.opsFilter = 'قيد المراجعة';

  const draw = () => {
    const counts = { ALL: allOrders.length };
    allOrders.forEach((o) => {
      counts[o.status] = (counts[o.status] || 0) + 1;
    });

    const q = String(STATE.opsSearch || '').trim().toLowerCase();
    const filtered = allOrders.filter((o) => {
      if (STATE.opsFilter !== 'ALL' && o.status !== STATE.opsFilter) return false;
      if (!q) return true;
      return (
        String(o.orderId || '').toLowerCase().includes(q) ||
        String(o.asin || '').toLowerCase().includes(q) ||
        String(o.productName || '').toLowerCase().includes(q) ||
        String(o.nameAr || '').toLowerCase().includes(q) ||
        String(o.nameEn || '').toLowerCase().includes(q)
      );
    });

    root.innerHTML = `
      <div class="card">
        <div class="orders-toolbar">
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <h3 class="card-title">طلبات أمازون والتشغيل</h3>
            <span class="badge b-orange en">${filtered.length} / ${allOrders.length}</span>
          </div>
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; flex:1; justify-content:flex-end;">
            <div class="search-input-wrap">
              ${icon('search', 16)}
              <input id="ops-search" type="search" placeholder="بحث برقم الأوردر أو ASIN أو اسم المنتج..." value="${esc(STATE.opsSearch || '')}" />
            </div>
            <button type="button" class="btn btn-primary btn-sm" id="btn-new-ord">${icon('plus', 15)} إضافة طلب يدوي</button>
          </div>
        </div>

        <div class="filter-bar">
          ${OPS_FILTER_TABS.map(
            (t) => `
            <button type="button" class="filter-pill ${STATE.opsFilter === t.id ? 'active' : ''}" data-ops-filter="${esc(t.id)}">
              <span>${esc(t.label)}</span>
              <span class="pill-count">${counts[t.id] || 0}</span>
            </button>`
          ).join('')}
        </div>

        ${
          filtered.length
            ? `<div class="orders-grid">
                ${filtered
                  .map((o) => {
                    const img = o.imageUrl || '';
                    const nameAr = o.nameAr || '';
                    const nameEn = o.nameEn || (!nameAr ? o.productName || o.asin : '');
                    const displayPrimary = nameAr || o.productName || o.asin;
                    const displaySecondary = nameEn && nameEn !== displayPrimary ? nameEn : '';
                    const amazonUrl = o.amazonUrl || (o.asin ? `https://www.amazon.eg/dp/${o.asin}` : '');
                    return `
                    <article class="order-card">
                      <div class="order-card-head">
                        <div class="order-id-line">
                          <span class="order-id-text">${esc(o.orderId)}</span>
                          <span class="badge ${statusBadgeClass(o.status)}">${esc(o.status)}</span>
                        </div>
                        <div class="order-menu-wrap">
                          <button type="button" class="order-menu-btn" data-menu-toggle="1" aria-label="خيارات إضافية" title="خيارات إضافية">
                            ${icon('more', 16)}
                          </button>
                          <div class="order-menu-dropdown">
                            ${
                              amazonUrl
                                ? `<a class="order-menu-item" href="${esc(amazonUrl)}" target="_blank" rel="noopener noreferrer">${icon('externalLink', 15)} صفحة المنتج على أمازون</a>
                                   <button type="button" class="order-menu-item" data-copy="${esc(amazonUrl)}" data-copy-lbl="رابط المنتج">${icon('copy', 15)} نسخ رابط المنتج</button>`
                                : ''
                            }
                            ${o.asin ? `<button type="button" class="order-menu-item" data-copy="${esc(o.asin)}" data-copy-lbl="ASIN">${icon('copy', 15)} نسخ رمز ASIN</button>` : ''}
                            <button type="button" class="order-menu-item" data-copy="${esc(o.orderId)}" data-copy-lbl="رقم الأوردر">${icon('copy', 15)} نسخ رقم الأوردر</button>
                            <button type="button" class="order-menu-item" data-edit-ord="${esc(o.id)}">${icon('edit', 15)} تعديل الاسم والملاحظات</button>
                          </div>
                        </div>
                      </div>

                      <div class="order-body">
                        <div class="order-thumb-wrap" ${
                          img
                            ? `data-zoom-img="${esc(img)}" data-zoom-ar="${esc(nameAr || displayPrimary)}" data-zoom-en="${esc(nameEn)}" data-zoom-asin="${esc(o.asin)}" data-zoom-url="${esc(amazonUrl)}" title="اضغط لتكبير الصورة"`
                            : ''
                        }>
                          ${
                            img
                              ? `<img class="order-thumb" src="${esc(img)}" alt="${esc(displayPrimary)}" loading="lazy" />
                                 <span class="order-zoom-badge">${icon('zoomIn', 13)}</span>`
                              : `<span style="color:var(--muted); font-size:11px;">لا توجد صورة</span>`
                          }
                        </div>

                        <div class="order-info">
                          <div class="order-name-ar">${esc(displayPrimary)}</div>
                          ${displaySecondary ? `<div class="order-name-en">${esc(displaySecondary)}</div>` : ''}
                          <div class="order-meta-chips">
                            ${o.asin ? `<span class="badge en">ASIN: ${esc(o.asin)}</span>` : ''}
                            <span class="badge b-orange en">Qty: ×${esc(o.qty)}</span>
                            ${o.shipBy ? `<span class="badge en">Ship: ${esc(o.shipBy)}</span>` : ''}
                          </div>
                        </div>
                      </div>

                      ${o.opsNotes ? `<div class="order-note-line">${esc(o.opsNotes)}</div>` : ''}

                      <div class="order-actions">
                        <button type="button" class="btn btn-success" data-dec="متوفر بالمخزن" data-id="${esc(o.id)}">${icon('check', 14)} بالمخزن</button>
                        <button type="button" class="btn btn-primary" data-dec="مطلوب شراء" data-id="${esc(o.id)}">${icon('cart', 14)} مطلوب شراء</button>
                        <button type="button" class="btn btn-danger" data-dec="ملغي" data-id="${esc(o.id)}">${icon('x', 14)} إلغاء</button>
                      </div>
                    </article>`;
                  })
                  .join('')}
              </div>`
            : `<div style="text-align:center; padding:36px 16px; color:var(--muted);">
                ${
                  STATE.opsFilter === 'قيد المراجعة'
                    ? 'لا توجد طلبات قيد المراجعة حالياً — جميع الطلبات تم اتخاذ قرار بشأنها ✅'
                    : 'لا توجد طلبات مطابقة للتصفية الحالية.'
                }
              </div>`
        }
      </div>
    `;

    root.querySelectorAll('[data-ops-filter]').forEach((b) => {
      b.onclick = () => {
        STATE.opsFilter = b.dataset.opsFilter;
        draw();
      };
    });

    const searchInput = root.querySelector('#ops-search');
    if (searchInput) {
      searchInput.oninput = (ev) => {
        STATE.opsSearch = ev.target.value;
        draw();
        const restored = root.querySelector('#ops-search');
        if (restored) {
          restored.focus();
          restored.setSelectionRange(restored.value.length, restored.value.length);
        }
      };
    }

    root.querySelectorAll('[data-menu-toggle]').forEach((btn) => {
      btn.onclick = (ev) => {
        ev.stopPropagation();
        const wrap = btn.closest('.order-menu-wrap');
        const wasOpen = wrap.classList.contains('open');
        root.querySelectorAll('.order-menu-wrap.open').forEach((w) => w.classList.remove('open'));
        if (!wasOpen) wrap.classList.add('open');
      };
    });

    root.querySelectorAll('[data-copy]').forEach((btn) => {
      btn.onclick = () => {
        copyText(btn.dataset.copy, btn.dataset.copyLbl || 'النص');
        btn.closest('.order-menu-wrap')?.classList.remove('open');
      };
    });

    root.querySelectorAll('[data-edit-ord]').forEach((btn) => {
      btn.onclick = () => {
        const ord = allOrders.find((x) => x.id === btn.dataset.editOrd);
        if (!ord) return;
        btn.closest('.order-menu-wrap')?.classList.remove('open');
        openModal(`
          <div class="card-head"><h3 class="card-title">تعديل بيانات الطلب (${esc(ord.orderId)})</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
          <form id="edit-ord-form" class="grid-2">
            <div class="field" style="grid-column:1/-1;"><label>اسم المنتج (بالعربية)</label><input name="nameAr" value="${esc(ord.nameAr || '')}" placeholder="اسم المنتج بالعربي" /></div>
            <div class="field" style="grid-column:1/-1;"><label>Product Name (English)</label><input name="nameEn" dir="ltr" value="${esc(ord.nameEn || '')}" placeholder="English product name" /></div>
            <div class="field"><label>المتجر المفضل</label><input name="preferredStore" value="${esc(ord.preferredStore || '')}" /></div>
            <div class="field"><label>ملاحظات التشغيل</label><input name="opsNotes" value="${esc(ord.opsNotes || '')}" /></div>
            <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ التعديلات</button>
          </form>
        `);
        document.getElementById('edit-ord-form').onsubmit = async (ev) => {
          ev.preventDefault();
          const body = Object.fromEntries(new FormData(ev.target).entries());
          try {
            await api(`/api/amazon/orders/${encodeURIComponent(ord.id)}/decision`, { method: 'PATCH', body });
            closeModal();
            toast('تم تحديث بيانات الطلب ✅');
            renderOps(root);
          } catch (err) {
            toast(err.message, true);
          }
        };
      };
    });

    root.querySelector('#btn-new-ord').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إضافة طلب أمازون</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="ord-form" class="grid-2">
          <div class="field"><label>رقم الأوردر</label><input name="orderId" placeholder="408-..." /></div>
          <div class="field"><label>ASIN</label><input name="asin" placeholder="B0..." /></div>
          <div class="field" style="grid-column:1/-1;"><label>اسم المنتج (بالعربية)</label><input name="nameAr" placeholder="الاسم بالعربي" /></div>
          <div class="field" style="grid-column:1/-1;"><label>Product Name (English)</label><input name="nameEn" dir="ltr" placeholder="Product Name in English" /></div>
          <div class="field"><label>الكمية</label><input name="qty" type="number" value="1" min="1" /></div>
          <div class="field"><label>تاريخ الشحن</label><input name="shipBy" type="date" value="${esc(STATE.bootstrap?.today || '')}" /></div>
          <div class="field" style="grid-column:1/-1;"><label>ملاحظات التشغيل</label><input name="opsNotes" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ الطلب</button>
        </form>
      `);
      document.getElementById('ord-form').onsubmit = async (ev) => {
        ev.preventDefault();
        const raw = Object.fromEntries(new FormData(ev.target).entries());
        raw.productName = raw.nameAr || raw.nameEn || '';
        if (!raw.productName) {
          toast('يرجى إدخال اسم المنتج بالعربية أو الإنجليزية.', true);
          return;
        }
        try {
          await api('/api/amazon/orders', { method: 'POST', body: raw });
          closeModal();
          toast('تم إضافة الطلب ✅');
          renderOps(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    };

    root.querySelectorAll('[data-dec]').forEach((b) => {
      b.onclick = async () => {
        try {
          await api(`/api/amazon/orders/${encodeURIComponent(b.dataset.id)}/decision`, {
            method: 'PATCH',
            body: { status: b.dataset.dec },
          });
          toast(`تم تحويل الحالة إلى ${b.dataset.dec} ✅`);
          renderOps(root);
        } catch (err) {
          toast(err.message, true);
        }
      };
    });
  };

  draw();
}

export async function renderShopping(root) {
  const data = await api('/api/amazon/orders');
  const list = data.shoppingList || [];
  root.innerHTML = `
    <div class="card">
      <div class="card-head"><h3 class="card-title">قائمة فريق المشتريات (${list.length} صنف)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>صورة</th><th>ASIN</th><th>المنتج</th><th>الكمية المطلوبة</th><th>الأوردرات</th><th>تأكيد الشراء</th></tr></thead>
          <tbody>
            ${
              list.length
                ? list
                    .map(
                      (it) => `<tr>
                        <td>${
                          it.imageUrl
                            ? `<img class="product-thumb" src="${esc(it.imageUrl)}" alt="" data-zoom-img="${esc(it.imageUrl)}" data-zoom-ar="${esc(it.nameAr || it.productName)}" data-zoom-en="${esc(it.nameEn || '')}" data-zoom-asin="${esc(it.asin)}" data-zoom-url="${esc(it.amazonUrl || '')}" />`
                            : '—'
                        }</td>
                        <td class="en">${esc(it.asin)}</td>
                        <td>
                          <strong>${esc(it.nameAr || it.productName)}</strong>
                          ${it.nameEn && it.nameEn !== (it.nameAr || it.productName) ? `<div class="order-name-en">${esc(it.nameEn)}</div>` : ''}
                        </td>
                        <td class="num"><strong>${esc(it.totalQty)}</strong></td>
                        <td class="en" style="font-size:11.5px;">${esc(it.orderIds.join(', '))}</td>
                        <td><button type="button" class="btn btn-sm btn-primary" data-buy="${esc(it.asin)}" data-qty="${esc(it.totalQty)}">${icon('check', 14)} تم الشراء</button></td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" style="color:var(--muted);">لا توجد أصناف مطلوبة للشراء حالياً.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-buy]').forEach((b) => {
    b.onclick = async () => {
      try {
        await api('/api/amazon/shopping/purchase', {
          method: 'POST',
          body: { asin: b.dataset.buy, qty: Number(b.dataset.qty) },
        });
        toast('تم تأكيد الشراء بواسطة مسئول المشتريات ✅');
        renderShopping(root);
      } catch (err) {
        toast(err.message, true);
      }
    };
  });
}

export async function renderCustody(root) {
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
        <div class="actions-row">
          <button class="btn btn-sm btn-primary" id="btn-topup">+ شحن عهدة</button>
          <button class="btn btn-sm" id="btn-exp">+ تسجيل ريسيت</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الكود</th><th>المسئول</th><th>المستلم</th><th>المصروف</th><th>المتبقي</th><th>طريقة التحويل</th><th>الحالة</th><th>الإثبات</th></tr></thead>
          <tbody>
            ${
              data.shifts.length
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
                        <td>${privateFileBtn(s.proofFileId)}</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="8" style="color:var(--muted);">لا توجد عهد مسجّلة.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-topup').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">شحن عهدة لفريق المشتريات</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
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
      <div class="card-head"><h3 class="card-title">تسجيل ريسيت مشتريات</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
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

export async function renderReceiving(root) {
  const data = await api('/api/amazon/orders');
  const list = data.receivingList || [];
  root.innerHTML = `
    <div class="card">
      <div class="card-head"><h3 class="card-title">الاستلام الصباحي (${list.length} طلب بانتظار الاستلام)</h3></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>الأوردر</th><th>ASIN</th><th>المنتج</th><th>الكمية</th><th>قرار الاستلام</th></tr></thead>
          <tbody>
            ${
              list.length
                ? list
                    .map(
                      (o) => `<tr>
                        <td class="en">${esc(o.orderId)}</td>
                        <td class="en">${esc(o.asin)}</td>
                        <td>${esc(o.productName)}</td>
                        <td class="num">${esc(o.qty)}</td>
                        <td class="actions-row">
                          <button class="btn btn-sm btn-primary" data-rcv="تم الاستلام بالمخزن" data-id="${esc(o.id)}">✓ استلام سليم</button>
                          <button class="btn btn-sm btn-danger" data-rcv="مطلوب شراء" data-id="${esc(o.id)}">↩ إرجاع للشراء</button>
                        </td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="5" style="color:var(--muted);">لا توجد أصناف بانتظار الاستلام.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelectorAll('[data-rcv]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/amazon/orders/${encodeURIComponent(b.dataset.id)}/decision`, { method: 'PATCH', body: { status: b.dataset.rcv } });
      toast('تم تحديث حالة الاستلام ✅');
      renderReceiving(root);
    };
  });
}

export async function renderWarehouse(root) {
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
            ${
              data.products.length
                ? data.products
                    .map(
                      (p) => `<tr>
                        <td class="en"><strong>${esc(p.sku)}</strong><br/><span style="color:var(--muted);">${esc(p.barcode || p.asin)}</span></td>
                        <td>${esc(p.nameAr)}</td>
                        <td class="en">${esc(p.shelf)}</td>
                        <td class="num"><strong>${esc(p.stock)}</strong></td>
                        <td><span class="badge ${p.status === 'متوفر' ? 'b-green' : p.status === 'منخفض' ? 'b-amber' : 'b-red'}">${esc(p.status)}</span></td>
                        <td class="actions-row" style="white-space:nowrap;">
                          <button class="btn btn-sm btn-primary" data-mv="IN" data-sku="${esc(p.sku)}">+1</button>
                          <button class="btn btn-sm" data-mv="OUT" data-sku="${esc(p.sku)}">-1</button>
                        </td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" style="color:var(--muted);">لا توجد أصناف بالمخزن بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  root.querySelector('#btn-add-wh').onclick = () => {
    openModal(`
      <div class="card-head"><h3 class="card-title">إضافة صنف للمخزن</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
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
      await api('/api/amazon/warehouse/products', {
        method: 'POST',
        body: Object.fromEntries(new FormData(ev.target).entries()),
      });
      closeModal();
      toast('تم حفظ الصنف ✅');
      renderWarehouse(root);
    };
  };
  root.querySelectorAll('[data-mv]').forEach((b) => {
    b.onclick = async () => {
      await api('/api/amazon/warehouse/move', {
        method: 'POST',
        body: { sku: b.dataset.sku, action: b.dataset.mv, qty: 1 },
      });
      toast('تم تحديث الرصيد ✅');
      renderWarehouse(root);
    };
  });
}

export async function renderPickup(root) {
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

export async function renderMgmt2027(root) {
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
      ${tabs
        .map(
          ([k, lbl]) =>
            `<button class="tab-btn ${STATE.mgmtTab === k ? 'active' : ''}" data-mt="${k}">${lbl} (${(data.tabs[k] || []).length})</button>`
        )
        .join('')}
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
            ${
              rows.length
                ? rows
                    .map(
                      (r) => `<tr>
                        <td class="en">${esc(r.orderId)}</td>
                        <td class="en">${esc(r.claimId)}</td>
                        <td class="en"><input type="date" value="${esc(r.date)}" data-st-date="${esc(r.id)}" style="width:140px;" /></td>
                        <td class="num"><strong>${esc(r.daysLeft)}</strong></td>
                        <td>
                          <select data-st-sel="${esc(r.id)}" style="width:145px;">
                            ${['Open', 'Action Required', 'Under Review', 'Granted', 'Denied']
                              .map((s) => `<option value="${s}" ${r.status === s ? 'selected' : ''}>${s}</option>`)
                              .join('')}
                          </select>
                        </td>
                        <td>${
                          r.claimId
                            ? `<a class="btn btn-sm" href="https://sellercentral.amazon.eg/safet-claims/claim/${encodeURIComponent(r.claimId)}" target="_blank" rel="noopener">🔗</a>`
                            : '—'
                        }</td>
                      </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" style="color:var(--muted);">لا توجد مطالبات Safe-T.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    body.querySelectorAll('[data-st-sel]').forEach((s) => {
      s.onchange = async () => {
        await api(`/api/amazon/mgmt2027/${encodeURIComponent(s.dataset.stSel)}`, { method: 'PATCH', body: { status: s.value } });
        toast('تم تحديث حالة Safe-T ومزامنة المهام ✅');
        renderMgmt2027(root);
      };
    });
    body.querySelectorAll('[data-st-date]').forEach((inp) => {
      inp.onchange = async () => {
        await api(`/api/amazon/mgmt2027/${encodeURIComponent(inp.dataset.stDate)}`, { method: 'PATCH', body: { date: inp.value } });
        toast('تم تحديث التاريخ والتحويل تلقائياً إلى Under Review ✅');
        renderMgmt2027(root);
      };
    });
    body.querySelector('#btn-add-m27').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إضافة مطالبة Safe-T</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="m27-form" class="grid-2">
          <div class="field"><label>Order ID</label><input name="orderId" required /></div>
          <div class="field"><label>Claim ID</label><input name="claimId" /></div>
          <div class="field" style="grid-column:1/-1;"><label>السبب / ملاحظة</label><input name="note" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ (تاريخ المتابعة +2 يوم)</button>
        </form>
      `);
      document.getElementById('m27-form').onsubmit = async (ev) => {
        ev.preventDefault();
        await api('/api/amazon/mgmt2027/safet', {
          method: 'POST',
          body: Object.fromEntries(new FormData(ev.target).entries()),
        });
        closeModal();
        toast('تم فتح مطالبة Safe-T وإنشاء مهمة المتابعة ✅');
        renderMgmt2027(root);
      };
    };
  } else if (STATE.mgmtTab === 'returns') {
    const q = STATE.returnSearch.trim().toLowerCase();
    const visible = q
      ? rows.filter((r) => String(r.orderId || '').toLowerCase().includes(q))
      : rows.filter((r) => !r.confirmed);
    body.innerHTML = `
      <div class="card-head">
        <h3 class="card-title">المرتجعات (${visible.length})</h3>
        <div class="actions-row">
          <input id="ret-q" placeholder="بحث برقم الأوردر (يظهر المؤكد أيضاً)" value="${esc(STATE.returnSearch)}" style="width:220px;" />
          <button class="btn btn-primary btn-sm" id="btn-add-ret">+ مرتجع</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>Order ID</th><th>الحالة</th><th>تأكيد</th></tr></thead>
          <tbody>
            ${
              visible.length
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
                : '<tr><td colspan="4" style="color:var(--muted);">لا توجد مرتجعات مطابقة.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    body.querySelector('#ret-q').oninput = (ev) => {
      STATE.returnSearch = ev.target.value;
      renderMgmt2027(root);
    };
    body.querySelectorAll('[data-rc]').forEach((b) => {
      b.onclick = async () => {
        await api(`/api/amazon/mgmt2027/${encodeURIComponent(b.dataset.rc)}`, { method: 'PATCH', body: { confirmed: true } });
        toast('تم تأكيد المرتجع وإغلاق مهمة المتابعة ✅');
        renderMgmt2027(root);
      };
    });
    body.querySelector('#btn-add-ret').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">إضافة مرتجع</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="ret-form" class="grid-2">
          <div class="field"><label>Order ID</label><input name="orderId" required /></div>
          <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(STATE.bootstrap?.today || '')}" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ</button>
        </form>
      `);
      document.getElementById('ret-form').onsubmit = async (ev) => {
        ev.preventDefault();
        await api('/api/amazon/mgmt2027/returns', {
          method: 'POST',
          body: Object.fromEntries(new FormData(ev.target).entries()),
        });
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
            ${
              rows.length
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
                : '<tr><td colspan="5" style="color:var(--muted);">لا توجد خصومات.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
    body.querySelector('#btn-add-ded').onclick = () => {
      openModal(`
        <div class="card-head"><h3 class="card-title">تسجيل خصم (Deduction)</h3><button type="button" class="btn btn-sm" data-close-modal="1">إغلاق</button></div>
        <form id="ded-form" class="grid-2">
          <div class="field"><label>Order ID</label><input name="orderId" required /></div>
          <div class="field"><label>التاريخ</label><input name="date" type="date" value="${esc(STATE.bootstrap?.today || '')}" /></div>
          <div class="field" style="grid-column:1/-1;"><label>Refund Reason</label><input name="refundReason" value="Refused Delivery" /></div>
          <button class="btn btn-primary" style="grid-column:1/-1; justify-content:center;" type="submit">حفظ (ينشئ مهمة 21 يوم تلقائياً)</button>
        </form>
      `);
      document.getElementById('ded-form').onsubmit = async (ev) => {
        ev.preventDefault();
        await api('/api/amazon/mgmt2027/deduction', {
          method: 'POST',
          body: Object.fromEntries(new FormData(ev.target).entries()),
        });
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
            ${
              rows.length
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
                : '<tr><td colspan="7" style="color:var(--muted);">لا توجد سجلات بعد.</td></tr>'
            }
          </tbody>
        </table>
      </div>`;
  }
}
