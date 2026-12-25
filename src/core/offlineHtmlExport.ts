import type { BackupPayload } from '../types/system';

/**
 * Generates a standalone offline HTML snapshot containing the user's current
 * Phase 0 backup data and identity configuration, usable offline in any browser.
 */
export function buildStandaloneOfflineHtml(backup: BackupPayload): string {
  const escapedName = (backup.settings.centerName || 'مركز التأهيل المتكامل')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const serializedBackup = JSON.stringify(backup).replace(/<\/script>/gi, '<\\/script>');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapedName} - نسخة أوفلاين</title>
  <style>
    :root { --primary: ${backup.settings.primaryColor}; --secondary: ${backup.settings.secondaryColor}; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif; }
    body { margin: 0; background: #f8fafc; color: #0f172a; }
    header { height: 44px; background: #fff; border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; }
    main { max-width: 960px; margin: 20px auto; padding: 0 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-bottom: 12px; }
    .btn { background: var(--primary); color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; cursor: pointer; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 8px; text-align: right; }
  </style>
</head>
<body>
  <header>
    <strong>${escapedName}</strong>
    <button class="btn" onclick="downloadJson()">تحميل نسخة JSON</button>
  </header>
  <main>
    <div class="card">
      <h2 style="margin-top:0">نسخة نظام إدارة مركز التأهيل (أوفلاين)</h2>
      <p>تاريخ التصدير: ${new Date(backup.exportedAt).toLocaleString('ar-EG')}</p>
      <p>إجمالي الجداول المهيأة: ${Object.keys(backup.tables).length} جدول</p>
    </div>
    <div class="card" id="tables-list"></div>
  </main>
  <footer style="text-align:center;font-size:11px;opacity:0.65;padding:18px 12px 24px;">
    حقوق الملكية محفوظة - تصميم وتطوير أسامه الصماد 01069579757
  </footer>
  <script>
    const BACKUP_DATA = ${serializedBackup};
    const container = document.getElementById('tables-list');
    const entries = Object.entries(BACKUP_DATA.tables || {});
    if (entries.length === 0) {
      container.textContent = 'لا توجد بيانات مسجلة بعد';
    } else {
      const rows = entries.map(([name, list]) => {
        const state = Array.isArray(list) && list.length > 0 ? list.length + ' سجل' : 'لا توجد بيانات مسجلة بعد';
        return '<tr><td>' + name + '</td><td>' + state + '</td></tr>';
      }).join('');
      container.innerHTML = '<table><thead><tr><th>الجدول</th><th>الحالة</th></tr></thead><tbody>' + rows + '</tbody></table>';
    }
    function downloadJson() {
      try {
        const blob = new Blob([JSON.stringify(BACKUP_DATA, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'rehab-center-backup.json';
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { if (a.parentNode) a.parentNode.removeChild(a); }, 1500);
        setTimeout(() => { URL.revokeObjectURL(url); }, 5000);
      } catch (e) {
        alert('تعذر تحميل الملف: ' + (e && e.message ? e.message : e));
      }
    }
  </script>
</body>
</html>`;
}
