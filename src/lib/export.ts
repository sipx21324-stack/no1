"use client";

import * as XLSX from "xlsx";
import { formatJalaliDateTime, toPersianDigits } from "./jalali";

export interface ExportColumn<T> {
  header: string;
  accessor: (row: T) => string | number | null | undefined;
}

export function exportToExcel<T>(
  filename: string,
  sheetName: string,
  rows: T[],
  columns: ExportColumn<T>[]
) {
  const headerRow = columns.map((c) => c.header);
  const dataRows = rows.map((r) =>
    columns.map((c) => {
      const v = c.accessor(r);
      return v === null || v === undefined ? "" : v;
    })
  );

  const ws = XLSX.utils.aoa_to_sheet([headerRow, ...dataRows]);
  ws["!views"] = [{ rightToLeft: true }];
  ws["!cols"] = columns.map((c) => ({
    wch: Math.max(c.header.length + 6, 16),
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const safeName = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, safeName);
}

export function exportToCsv<T>(
  filename: string,
  rows: T[],
  columns: ExportColumn<T>[]
) {
  const escape = (val: unknown) => {
    const str = String(val ?? "");
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    columns.map((c) => escape(c.header)).join(","),
    ...rows.map((r) => columns.map((c) => escape(c.accessor(r))).join(",")),
  ];

  // UTF-8 BOM for proper Persian encoding in Microsoft Excel
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToPrintablePdf<T>(
  title: string,
  subtitle: string,
  rows: T[],
  columns: ExportColumn<T>[],
  summaryFooter?: Array<{ label: string; value: string }>
) {
  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; font-family: Vazirmatn, Tahoma, Arial, sans-serif; }
    body { margin: 0; color: #111827; background: #fff; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #dc2626; padding-bottom: 10px; margin-bottom: 14px; }
    .brand { font-size: 18px; font-weight: 800; color: #111; }
    .brand span { color: #dc2626; }
    .meta { text-align: left; color: #4b5563; font-size: 10px; }
    h1 { font-size: 15px; margin: 0 0 4px 0; }
    p.sub { margin: 0; color: #4b5563; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: #18181b; color: #fff; font-weight: 700; text-align: right; padding: 7px 8px; border: 1px solid #27272a; }
    td { padding: 6px 8px; border: 1px solid #e5e7eb; text-align: right; }
    tr:nth-child(even) td { background: #f9fafb; }
    .summary { margin-top: 14px; display: flex; flex-wrap: wrap; gap: 12px; }
    .sum-box { border: 1px solid #e5e7eb; background: #fef2f2; padding: 8px 12px; border-radius: 6px; }
    .sum-label { color: #6b7280; font-size: 10px; }
    .sum-val { font-weight: 700; font-size: 12px; color: #991b1b; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">NO1 <span>TECH CLUB</span></div>
      <h1>${title}</h1>
      <p class="sub">${subtitle}</p>
    </div>
    <div class="meta">
      <div>تاریخ چاپ: ${formatJalaliDateTime(new Date())}</div>
      <div>تعداد ردیف: ${toPersianDigits(rows.length)}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        ${columns.map((c) => `<th>${c.header}</th>`).join("")}
      </tr>
    </thead>
    <tbody>
      ${rows
        .map(
          (r, idx) => `<tr>
            <td>${toPersianDigits(idx + 1)}</td>
            ${columns.map((c) => `<td>${toPersianDigits(String(c.accessor(r) ?? ""))}</td>`).join("")}
          </tr>`
        )
        .join("")}
    </tbody>
  </table>
  ${
    summaryFooter && summaryFooter.length > 0
      ? `<div class="summary">${summaryFooter
          .map(
            (s) =>
              `<div class="sum-box"><div class="sum-label">${s.label}</div><div class="sum-val">${toPersianDigits(s.value)}</div></div>`
          )
          .join("")}</div>`
      : ""
  }
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`;

  const w = window.open("", "_blank");
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}
