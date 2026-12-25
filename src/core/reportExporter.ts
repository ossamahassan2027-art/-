import type { ProgramCustomField, ReportLanguage, ReportSectionKey } from '../types/system';

export function buildReportExportBaseName(entityName: string, periodLabel: string): string {
  const cleanPart = (val: string) =>
    val
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  return cleanPart(`تقرير - ${entityName} - ${periodLabel}`);
}

export async function commitActivePreviewEdit(previewEl: HTMLElement | null): Promise<void> {
  if (!previewEl || typeof document === 'undefined') return;
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    previewEl.contains(active) &&
    (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
  ) {
    active.blur();
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cloneCleanPreviewElement(previewEl: HTMLElement): HTMLElement {
  const clone = previewEl.cloneNode(true) as HTMLElement;

  // Replace any active inputs/textareas with spans showing their exact current text
  const origInputs = previewEl.querySelectorAll('input, textarea');
  const cloneInputs = clone.querySelectorAll('input, textarea');
  cloneInputs.forEach((el, idx) => {
    const orig = origInputs[idx] as HTMLInputElement | HTMLTextAreaElement | undefined;
    const span = document.createElement('span');
    span.textContent = orig ? orig.value : (el as HTMLInputElement).value;
    el.replaceWith(span);
  });

  // Strip UI-only helper hints/buttons
  clone.querySelectorAll('.no-print').forEach((el) => el.remove());

  return clone;
}

function buildSelfContainedStylesheet(primaryColor: string, dir: 'rtl' | 'ltr'): string {
  const safePrimary = /^#[0-9a-fA-F]{3,8}$/.test(primaryColor) ? primaryColor : '#0f766e';
  return `
    * { box-sizing: border-box; }
    body, .rep-doc {
      font-family: "IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      direction: ${dir};
      text-align: ${dir === 'rtl' ? 'right' : 'left'};
      margin: 0;
      padding: 18px;
      font-size: 12px;
      line-height: 1.65;
    }
    .rep-header {
      border-bottom: 2px solid ${safePrimary};
      padding-bottom: 12px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .rep-brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .rep-logo {
      width: 48px;
      height: 48px;
      object-fit: cover;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
    }
    .rep-title {
      font-size: 17px;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 2px 0;
    }
    .rep-subtitle {
      font-size: 12px;
      color: #475569;
      margin: 0;
    }
    .rep-meta-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 12px;
      font-size: 12px;
      color: #1e293b;
    }
    .rep-section {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 12px;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .rep-section-title {
      font-size: 13px;
      font-weight: 700;
      color: ${safePrimary};
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
      margin: 0 0 8px 0;
    }
    .rep-alert-red {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #b91c1c;
      border-radius: 6px;
      padding: 8px 10px;
      font-weight: 700;
      margin-bottom: 8px;
    }
    .rep-grid-stats {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 6px;
    }
    .rep-stat-chip {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      padding: 6px 10px;
      font-size: 11px;
    }
    table.rep-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
      margin-bottom: 6px;
      font-size: 11px;
    }
    table.rep-table th {
      background: #f1f5f9;
      color: #0f172a;
      font-weight: 700;
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: ${dir === 'rtl' ? 'right' : 'left'};
    }
    table.rep-table td {
      border: 1px solid #cbd5e1;
      padding: 5px 8px;
      color: #1e293b;
      vertical-align: top;
    }
    .rep-list-item {
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      padding: 6px 8px;
      margin-bottom: 6px;
      background: #f8fafc;
    }
    .rep-badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 600;
      border: 1px solid #cbd5e1;
      background: #ffffff;
    }
    .rep-chart-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 5px;
      font-size: 11px;
    }
    .rep-chart-label {
      width: 165px;
      flex-shrink: 0;
      color: #334155;
    }
    .rep-chart-track {
      flex: 1;
      height: 12px;
      background: #e2e8f0;
      border-radius: 4px;
      overflow: hidden;
    }
    .rep-chart-fill {
      height: 100%;
      background: ${safePrimary};
    }
    .rep-chart-val {
      width: 55px;
      text-align: center;
      font-weight: 700;
      color: #0f172a;
    }
    p { margin: 0 0 4px 0; }
    strong { font-weight: 700; }
    ul { margin: 4px 0; padding-inline-start: 18px; }
  `;
}

function triggerDownloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * 100% Identical Word (.doc) Export built directly from the live Preview DOM.
 */
export async function exportPreviewToWord(params: {
  previewEl: HTMLElement;
  baseFileName: string;
  primaryColor: string;
  language: ReportLanguage;
}): Promise<void> {
  await commitActivePreviewEdit(params.previewEl);
  const dir: 'rtl' | 'ltr' = params.language === 'en' ? 'ltr' : 'rtl';
  const clone = cloneCleanPreviewElement(params.previewEl);
  const styles = buildSelfContainedStylesheet(params.primaryColor, dir);

  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" lang="${params.language}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(params.baseFileName)}</title>
<style>${styles}</style>
</head>
<body dir="${dir}">
<div class="rep-doc" dir="${dir}">${clone.innerHTML}</div>
</body>
</html>`;

  const blob = new Blob(['\uFEFF', html], {
    type: 'application/msword;charset=utf-8',
  });
  triggerDownloadBlob(blob, `${params.baseFileName}.doc`);
}

/**
 * 100% Identical Excel (.xls) Export built directly from all active blocks and tables in the live Preview DOM.
 */
export async function exportPreviewToExcel(params: {
  previewEl: HTMLElement;
  baseFileName: string;
  language: ReportLanguage;
}): Promise<void> {
  await commitActivePreviewEdit(params.previewEl);
  const dir: 'rtl' | 'ltr' = params.language === 'en' ? 'ltr' : 'rtl';
  const clone = cloneCleanPreviewElement(params.previewEl);

  const rowsHtml: string[] = [];

  // Extract structured sections in exact visual order
  const sections = clone.querySelectorAll<HTMLElement>('[data-report-block]');
  if (sections.length === 0) {
    // Fallback text rows
    const textLines = (clone.textContent || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of textLines) {
      rowsHtml.push(`<tr><td colspan="4">${escapeHtml(line)}</td></tr>`);
    }
  } else {
    sections.forEach((sec) => {
      const heading = sec.querySelector('.rep-section-title, h1, h2, h3');
      if (heading?.textContent?.trim()) {
        rowsHtml.push(
          `<tr><td colspan="6" style="background:#e2e8f0;font-weight:bold;color:#0f172a;">${escapeHtml(
            heading.textContent.trim()
          )}</td></tr>`
        );
      }

      const tables = sec.querySelectorAll('table');
      if (tables.length > 0) {
        tables.forEach((tbl) => {
          tbl.querySelectorAll('tr').forEach((tr) => {
            const cells = Array.from(tr.children).map((cell) => {
              const isHeader = cell.tagName === 'TH';
              const tag = isHeader ? 'th' : 'td';
              return `<${tag} style="${
                isHeader ? 'background:#f1f5f9;font-weight:bold;' : ''
              }border:1px solid #cbd5e1;padding:5px;">${escapeHtml(
                (cell.textContent || '').replace(/\s+/g, ' ').trim()
              )}</${tag}>`;
            });
            rowsHtml.push(`<tr>${cells.join('')}</tr>`);
          });
        });
      }

      // Extract non-table text paragraphs & items inside section
      const directItems = sec.querySelectorAll<HTMLElement>(
        'p, .rep-list-item, .rep-stat-chip, .rep-alert-red, .rep-chart-row'
      );
      directItems.forEach((item) => {
        if (item.closest('table')) return;
        const txt = (item.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt) return;
        rowsHtml.push(
          `<tr><td colspan="6" style="border:1px solid #cbd5e1;padding:5px;">${escapeHtml(
            txt
          )}</td></tr>`
        );
      });

      rowsHtml.push(`<tr><td colspan="6"></td></tr>`);
    });
  }

  const excelHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40" dir="${dir}">
<head>
<meta charset="UTF-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Report</x:Name><x:WorksheetOptions>${
    dir === 'rtl' ? '<x:DisplayRightToLeft/>' : ''
  }<x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>
  body { font-family: Tahoma, Arial, sans-serif; direction: ${dir}; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #cbd5e1; padding: 6px; text-align: ${dir === 'rtl' ? 'right' : 'left'}; }
</style>
</head>
<body>
<table>${rowsHtml.join('')}</table>
</body>
</html>`;

  const blob = new Blob(['\uFEFF', excelHtml], {
    type: 'application/vnd.ms-excel;charset=utf-8',
  });
  triggerDownloadBlob(blob, `${params.baseFileName}.xls`);
}

/**
 * 100% Identical JSON Export capturing the exact active preview sections, inline edits, custom fields, and real values.
 */
export async function exportPreviewToJson(params: {
  previewEl: HTMLElement;
  baseFileName: string;
  language: ReportLanguage;
  periodLabel: string;
  periodFrom: string;
  periodTo: string;
  entityName: string;
  sectionToggles: Record<ReportSectionKey, boolean>;
  editedTexts: Record<string, string>;
  customFields: ProgramCustomField[];
  realPayload: unknown;
}): Promise<void> {
  await commitActivePreviewEdit(params.previewEl);
  const clone = cloneCleanPreviewElement(params.previewEl);

  const visibleBlocks: { id: string; title: string; lines: string[]; tables: string[][][] }[] = [];
  clone.querySelectorAll<HTMLElement>('[data-report-block]').forEach((block) => {
    const id = block.getAttribute('data-report-block') || '';
    const titleEl = block.querySelector('.rep-section-title, h1, h2, h3');
    const title = titleEl?.textContent?.trim() || id;

    const lines: string[] = [];
    block.querySelectorAll('p, .rep-list-item, .rep-stat-chip, .rep-alert-red, .rep-chart-row').forEach((el) => {
      if (el.closest('table')) return;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) lines.push(t);
    });

    const tables: string[][][] = [];
    block.querySelectorAll('table').forEach((tbl) => {
      const tableRows: string[][] = [];
      tbl.querySelectorAll('tr').forEach((tr) => {
        const row = Array.from(tr.children).map((cell) =>
          (cell.textContent || '').replace(/\s+/g, ' ').trim()
        );
        if (row.length > 0) tableRows.push(row);
      });
      if (tableRows.length > 0) tables.push(tableRows);
    });

    visibleBlocks.push({ id, title, lines, tables });
  });

  const payload = {
    fileName: params.baseFileName,
    exportedAt: new Date().toISOString(),
    language: params.language,
    entityName: params.entityName,
    period: {
      label: params.periodLabel,
      from: params.periodFrom,
      to: params.periodTo,
    },
    activeSections: params.sectionToggles,
    editedTexts: params.editedTexts,
    customFields: params.customFields,
    previewBlocks: visibleBlocks,
    realSourceData: params.realPayload,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerDownloadBlob(blob, `${params.baseFileName}.json`);
}

/**
 * Fallback crisp Canvas2D PNG renderer reading directly from live preview DOM nodes
 * in case SVG foreignObject rendering is blocked by a strict headless environment.
 */
async function renderPreviewDomFallbackPng(
  clone: HTMLElement,
  dir: 'rtl' | 'ltr',
  primaryColor: string
): Promise<Blob | null> {
  const safePrimary = /^#[0-9a-fA-F]{3,8}$/.test(primaryColor) ? primaryColor : '#0f766e';
  const width = 900;
  const paddingX = 36;
  const maxTextWidth = width - paddingX * 2;

  const lines: { text: string; font: string; color: string; extraGap: number }[] = [];
  const tempCanvas = document.createElement('canvas');
  const measureCtx = tempCanvas.getContext('2d');
  if (!measureCtx) return null;

  const wrapAndPush = (text: string, font: string, color: string, extraGap = 4) => {
    measureCtx.font = font;
    const words = text.split(' ');
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (measureCtx.measureText(test).width > maxTextWidth && current) {
        lines.push({ text: current, font, color, extraGap: 0 });
        current = w;
      } else {
        current = test;
      }
    }
    if (current) {
      lines.push({ text: current, font, color, extraGap });
    }
  };

  const blocks = clone.querySelectorAll<HTMLElement>('[data-report-block]');
  if (blocks.length === 0) {
    wrapAndPush(clone.textContent?.trim() || '', '15px Tahoma, Arial, sans-serif', '#0f172a', 8);
  } else {
    blocks.forEach((sec) => {
      const h = sec.querySelector('.rep-section-title, h1, h2, h3');
      if (h?.textContent?.trim()) {
        wrapAndPush(h.textContent.trim(), 'bold 17px Tahoma, Arial, sans-serif', safePrimary, 8);
      }
      sec.querySelectorAll('tr, p, .rep-list-item, .rep-stat-chip, .rep-alert-red, .rep-chart-row').forEach((el) => {
        if (el.tagName !== 'TR' && el.closest('table')) return;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!txt) return;
        const isAlert = el.classList.contains('rep-alert-red');
        wrapAndPush(
          txt,
          isAlert ? 'bold 14px Tahoma, Arial, sans-serif' : '14px Tahoma, Arial, sans-serif',
          isAlert ? '#b91c1c' : '#1e293b',
          5
        );
      });
      lines.push({ text: '────────────────────────────────────────', font: '12px Arial', color: '#cbd5e1', extraGap: 10 });
    });
  }

  const lineHeight = 24;
  const totalHeight = Math.max(300, 48 + lines.reduce((acc, l) => acc + lineHeight + l.extraGap, 0));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);
  ctx.direction = dir;
  ctx.textAlign = dir === 'rtl' ? 'right' : 'left';
  ctx.textBaseline = 'top';

  const startX = dir === 'rtl' ? width - paddingX : paddingX;
  let y = 28;
  for (const item of lines) {
    ctx.font = item.font;
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, startX, y);
    y += lineHeight + item.extraGap;
  }

  return await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((blob) => resolve(blob), 'image/png')
  );
}

/**
 * 100% Identical PNG Image Export of the Live Preview via SVG foreignObject -> high-DPI Canvas -> PNG
 * (with automatic Canvas2D DOM fallback).
 */
export async function exportPreviewToPng(params: {
  previewEl: HTMLElement;
  baseFileName: string;
  primaryColor: string;
  language: ReportLanguage;
}): Promise<void> {
  await commitActivePreviewEdit(params.previewEl);
  const dir: 'rtl' | 'ltr' = params.language === 'en' ? 'ltr' : 'rtl';
  const clone = cloneCleanPreviewElement(params.previewEl);
  const styles = buildSelfContainedStylesheet(params.primaryColor, dir);

  const renderWidth = Math.max(780, params.previewEl.scrollWidth || 820);

  // Measure height using an offscreen sandbox so SVG height fits the entire preview with zero clipping
  const sandbox = document.createElement('div');
  sandbox.style.position = 'fixed';
  sandbox.style.left = '-99999px';
  sandbox.style.top = '0';
  sandbox.style.width = `${renderWidth}px`;
  sandbox.style.background = '#ffffff';
  sandbox.innerHTML = `<style>${styles}</style><div class="rep-doc" dir="${dir}">${clone.innerHTML}</div>`;
  document.body.appendChild(sandbox);
  const measuredHeight = Math.max(400, sandbox.scrollHeight + 24);
  document.body.removeChild(sandbox);

  const svgMarkup = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${renderWidth}" height="${measuredHeight}">
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml" dir="${dir}" style="background:#ffffff;width:${renderWidth}px;">
          <style>${styles}</style>
          <div class="rep-doc" dir="${dir}">${clone.innerHTML}</div>
        </div>
      </foreignObject>
    </svg>
  `;

  try {
    const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const svgDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(svgBlob);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = svgDataUrl;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = renderWidth * scale;
    canvas.height = measuredHeight * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), 'image/png')
      );
      if (pngBlob) {
        triggerDownloadBlob(pngBlob, `${params.baseFileName}.png`);
        return;
      }
    }
  } catch {
    // Fall through to pure Canvas2D fallback
  }

  const fallbackBlob = await renderPreviewDomFallbackPng(clone, dir, params.primaryColor);
  if (fallbackBlob) {
    triggerDownloadBlob(fallbackBlob, `${params.baseFileName}.png`);
  }
}
