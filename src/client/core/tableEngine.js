import { icon } from './icons.js';
import { STATE } from './state.js';

function parseCellValue(text) {
  const s = String(text || '').trim();
  if (!s || s === '—' || s === '-') return { type: 'empty', val: '' };
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return { type: 'num', val: Date.parse(s.slice(0, 10)) || 0 };
  const numClean = s.replace(/ج\.?م\.?|EGP|%|,|×/gi, '').trim();
  if (/^-?\d+(\.\d+)?$/.test(numClean)) return { type: 'num', val: Number(numClean) };
  return { type: 'str', val: s.toLowerCase() };
}

function attachTableControls(wrap) {
  if (!wrap || wrap.dataset.tgEnhanced === '1') return;
  const table = wrap.querySelector(':scope > table');
  if (!table) return;
  const thead = table.querySelector('thead');
  const tbody = table.querySelector('tbody');
  if (!thead || !tbody) return;

  const allRows = Array.from(tbody.querySelectorAll(':scope > tr'));
  // Skip empty placeholder-only tables (single row with colspan)
  if (allRows.length === 1 && allRows[0].querySelector('td[colspan]')) {
    wrap.dataset.tgEnhanced = '1';
    return;
  }

  wrap.dataset.tgEnhanced = '1';
  const isEn = STATE.lang === 'en';
  let query = '';
  let sortCol = -1;
  let sortDir = 1; // 1 = asc, -1 = desc
  let pageSize = allRows.length > 25 ? 25 : 10;
  let page = 1;

  const toolbar = document.createElement('div');
  toolbar.className = 'dt-toolbar';
  toolbar.innerHTML = `
    <div class="dt-search-wrap">
      ${icon('search', 15)}
      <input type="search" class="dt-search" placeholder="${isEn ? 'Filter table rows...' : 'تصفية نتائج الجدول...'}" />
    </div>
    <div class="dt-size-wrap">
      <label class="dt-size-lbl">${isEn ? 'Rows:' : 'عدد النتائج:'}</label>
      <select class="dt-size">
        <option value="10" ${pageSize === 10 ? 'selected' : ''}>10</option>
        <option value="25" ${pageSize === 25 ? 'selected' : ''}>25</option>
        <option value="50">50</option>
        <option value="100">100</option>
        <option value="0">${isEn ? 'All' : 'الكل'}</option>
      </select>
    </div>
  `;

  const footer = document.createElement('div');
  footer.className = 'dt-footer';

  wrap.parentNode.insertBefore(toolbar, wrap);
  wrap.parentNode.insertBefore(footer, wrap.nextSibling);

  const headers = Array.from(thead.querySelectorAll('th'));
  headers.forEach((th, idx) => {
    const label = th.textContent.trim();
    if (!label || /صورة|إجراء|قرار|تأكيد|الإثبات|عرض/.test(label)) return;
    th.classList.add('dt-sortable');
    th.dataset.sortIdx = String(idx);
    const ind = document.createElement('span');
    ind.className = 'dt-sort-ind';
    ind.textContent = '⇅';
    th.appendChild(ind);
    th.addEventListener('click', () => {
      if (sortCol === idx) {
        sortDir *= -1;
      } else {
        sortCol = idx;
        sortDir = 1;
      }
      page = 1;
      headers.forEach((h) => {
        const s = h.querySelector('.dt-sort-ind');
        if (!s) return;
        if (Number(h.dataset.sortIdx) === sortCol) {
          h.classList.add('dt-sorted');
          s.textContent = sortDir === 1 ? '▲' : '▼';
        } else {
          h.classList.remove('dt-sorted');
          s.textContent = '⇅';
        }
      });
      render();
    });
  });

  const render = () => {
    const q = query.trim().toLowerCase();
    let rows = allRows.filter((tr) => !q || tr.textContent.toLowerCase().includes(q));

    if (sortCol >= 0) {
      rows = rows.slice().sort((a, b) => {
        const va = parseCellValue(a.children[sortCol]?.textContent);
        const vb = parseCellValue(b.children[sortCol]?.textContent);
        if (va.type === 'empty' && vb.type !== 'empty') return 1;
        if (vb.type === 'empty' && va.type !== 'empty') return -1;
        if (va.type === 'num' && vb.type === 'num') return (va.val - vb.val) * sortDir;
        return String(va.val).localeCompare(String(vb.val), 'ar') * sortDir;
      });
    }

    const total = rows.length;
    const effSize = pageSize > 0 ? pageSize : Math.max(1, total);
    const totalPages = Math.max(1, Math.ceil(total / effSize));
    if (page > totalPages) page = totalPages;
    const start = (page - 1) * effSize;
    const visible = rows.slice(start, start + effSize);

    tbody.innerHTML = '';
    if (!visible.length) {
      const emptyTr = document.createElement('tr');
      emptyTr.innerHTML = `<td colspan="${Math.max(1, headers.length)}" style="text-align:center; color:var(--muted); padding:18px;">${isEn ? 'No matching rows.' : 'لا توجد نتائج مطابقة للتصفية.'}</td>`;
      tbody.appendChild(emptyTr);
    } else {
      visible.forEach((tr) => tbody.appendChild(tr));
    }

    const fromIdx = total ? start + 1 : 0;
    const toIdx = Math.min(total, start + visible.length);
    footer.innerHTML = `
      <span class="dt-info">${isEn ? `Showing ${fromIdx}–${toIdx} of ${total}` : `عرض ${fromIdx}–${toIdx} من ${total}`}</span>
      <div class="dt-pager">
        <button type="button" class="btn btn-sm" data-dt-prev="1" ${page <= 1 ? 'disabled' : ''}>${isEn ? 'Prev' : 'السابق'}</button>
        <span class="dt-page-num en">${page} / ${totalPages}</span>
        <button type="button" class="btn btn-sm" data-dt-next="1" ${page >= totalPages ? 'disabled' : ''}>${isEn ? 'Next' : 'التالي'}</button>
      </div>
    `;
    footer.querySelector('[data-dt-prev]')?.addEventListener('click', () => {
      if (page > 1) {
        page -= 1;
        render();
      }
    });
    footer.querySelector('[data-dt-next]')?.addEventListener('click', () => {
      if (page < totalPages) {
        page += 1;
        render();
      }
    });
  };

  toolbar.querySelector('.dt-search').addEventListener('input', (ev) => {
    query = ev.target.value;
    page = 1;
    render();
  });
  toolbar.querySelector('.dt-size').addEventListener('change', (ev) => {
    pageSize = Number(ev.target.value);
    page = 1;
    render();
  });

  render();
}

export function enhanceTables(root = document.getElementById('app-content')) {
  if (!root) return;
  root.querySelectorAll('.table-wrap').forEach((wrap) => attachTableControls(wrap));
}

export function watchTables(root = document.getElementById('app-content')) {
  if (!root || root.dataset.tgTableObserver === '1') return;
  root.dataset.tgTableObserver = '1';
  let timer = null;
  const obs = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => enhanceTables(root), 30);
  });
  obs.observe(root, { childList: true, subtree: true });
}
