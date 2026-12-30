function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCellContent(cell) {
  if (cell && Array.isArray(cell.lines)) {
    const cls = cell.mono ? 'stack-line mono' : 'stack-line';
    return `<div class="stack">${cell.lines
      .map((line) => `<div class="${cls}">${escapeHtml(line || '—')}</div>`)
      .join('')}</div>`;
  }
  if (cell && typeof cell === 'object') {
    const main = `<div class="${cell.mono ? 'mono' : ''}${cell.bold ? ' bold' : ''}">${escapeHtml(
      cell.text || '—'
    )}</div>`;
    const sub = cell.sub ? `<div class="sub">${escapeHtml(cell.sub)}</div>` : '';
    return `${main}${sub}`;
  }
  return escapeHtml(cell || '—');
}

/**
 * Generates a self-contained, print-ready A4 Landscape HTML document
 * for Electron's webContents.printToPDF().
 */
function buildRegistryPdfHtml({
  title = 'PrekladDesk',
  subtitle = '',
  exportedAt = '',
  pageSummary = '',
  filterSummary = '',
  columns = [],
  rows = []
}) {
  const theadCells = columns
    .map((col) => {
      const badge = col.badge ? `<span class="col-num">${escapeHtml(col.badge)}</span>` : '';
      const sub = col.sub ? `<span class="col-sub">${escapeHtml(col.sub)}</span>` : '';
      return `<th>${badge}<span class="col-label">${escapeHtml(col.label)}</span>${sub}</th>`;
    })
    .join('');

  const tbodyRows = rows
    .map((cells) => {
      const tds = cells
        .map((cell, idx) => {
          const col = columns[idx] || {};
          const cls = col.alignClass ? ` class="${escapeHtml(col.alignClass)}"` : '';
          return `<td${cls}>${renderCellContent(cell)}</td>`;
        })
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('');

  const filterBar = filterSummary
    ? `<div class="filter-bar">${escapeHtml(filterSummary)}</div>`
    : '';

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      color: #1b2420;
      font-size: 10.5px;
      line-height: 1.35;
      background: #ffffff;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2px solid #237a34;
      padding-bottom: 8px;
      margin-bottom: 10px;
      gap: 16px;
    }
    .doc-title {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
      color: #1b2420;
    }
    .doc-subtitle {
      margin: 2px 0 0;
      font-size: 10.5px;
      color: #4e5d56;
    }
    .doc-meta {
      text-align: right;
      font-size: 10px;
      color: #4e5d56;
      white-space: nowrap;
    }
    .doc-meta strong {
      color: #1b2420;
    }
    .filter-bar {
      margin-bottom: 8px;
      padding: 5px 8px;
      background: #f6f5f0;
      border: 1px solid #e3e0d7;
      border-radius: 4px;
      font-size: 9.5px;
      color: #4e5d56;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: auto;
    }
    thead {
      display: table-header-group;
    }
    tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    th {
      background: #f2f0e8;
      border: 1px solid #cfcbbd;
      padding: 5px 6px;
      text-align: left;
      vertical-align: bottom;
      font-weight: 700;
      color: #1b2420;
    }
    .col-num {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 8.5px;
      color: #8c6720;
      background: #f8f2e4;
      border: 1px solid #e2d1a8;
      border-radius: 3px;
      padding: 0 4px;
      margin-bottom: 2px;
    }
    .col-label {
      display: block;
      font-size: 10px;
      line-height: 1.2;
    }
    .col-sub {
      display: block;
      font-size: 8.5px;
      font-weight: 500;
      color: #6b7670;
      margin-top: 1px;
    }
    td {
      border: 1px solid #dedad0;
      padding: 5px 6px;
      vertical-align: top;
      word-break: break-word;
    }
    tbody tr:nth-child(even) {
      background: #fbfaf7;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .bold {
      font-weight: 700;
    }
    .sub {
      font-size: 9px;
      color: #6b7670;
      margin-top: 1px;
    }
    .stack {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .stack-line {
      line-height: 1.3;
    }
    .nowrap {
      white-space: nowrap;
    }
  </style>
</head>
<body>
  <header class="doc-header">
    <div>
      <h1 class="doc-title">${escapeHtml(title)}</h1>
      ${subtitle ? `<p class="doc-subtitle">${escapeHtml(subtitle)}</p>` : ''}
    </div>
    <div class="doc-meta">
      ${pageSummary ? `<div><strong>${escapeHtml(pageSummary)}</strong></div>` : ''}
      ${exportedAt ? `<div>${escapeHtml(exportedAt)}</div>` : ''}
    </div>
  </header>
  ${filterBar}
  <table>
    <thead>
      <tr>${theadCells}</tr>
    </thead>
    <tbody>
      ${tbodyRows}
    </tbody>
  </table>
</body>
</html>`;
}

module.exports = { buildRegistryPdfHtml, escapeHtml };
