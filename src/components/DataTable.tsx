"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Printer,
  Search,
} from "lucide-react";
import { toPersianDigits } from "@/lib/jalali";
import {
  exportToCsv,
  exportToExcel,
  exportToPrintablePdf,
  ExportColumn,
} from "@/lib/export";

export interface TableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  exportValue?: (row: T) => string | number | null | undefined;
  render: (row: T, index: number) => React.ReactNode;
  className?: string;
}

interface DataTableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  exportFilename?: string;
  exportTitle?: string;
  exportSubtitle?: string;
  pageSizeDefault?: number;
  emptyMessage?: string;
  toolbarExtra?: React.ReactNode;
  footerSummary?: Array<{ label: string; value: string }>;
}

export function DataTable<T>({
  data,
  columns,
  searchPlaceholder = "جستجو در جدول...",
  searchFilter,
  exportFilename = "no1-report",
  exportTitle = "گزارش سیستم No1 Tech Club",
  exportSubtitle = "",
  pageSizeDefault = 15,
  emptyMessage = "موردی برای نمایش یافت نشد.",
  toolbarExtra,
  footerSummary,
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizeDefault);

  const filtered = useMemo(() => {
    if (!query.trim()) return data;
    const q = query.trim().toLowerCase();
    if (searchFilter) return data.filter((r) => searchFilter(r, q));
    return data.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [data, query, searchFilter]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return filtered;
    const getter = col.sortValue;
    return [...filtered].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (typeof va === "number" && typeof vb === "number") {
        return sortDir === "asc" ? va - vb : vb - va;
      }
      return sortDir === "asc"
        ? String(va).localeCompare(String(vb), "fa")
        : String(vb).localeCompare(String(va), "fa");
    });
  }, [filtered, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sorted.slice(start, start + pageSize);
  }, [sorted, safePage, pageSize]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
    setPage(1);
  };

  const exportCols: ExportColumn<T>[] = columns
    .filter((c) => c.exportValue)
    .map((c) => ({
      header: c.header,
      accessor: c.exportValue!,
    }));

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] py-2 pr-9 pl-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-red-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toolbarExtra}
          {exportCols.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => exportToExcel(exportFilename, "Report", sorted, exportCols)}
                className="flex items-center gap-1.5 rounded-xl border border-emerald-600/30 bg-emerald-600/10 px-3 py-2 text-xs font-bold text-emerald-400 transition hover:bg-emerald-600/20"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                اکسل
              </button>
              <button
                type="button"
                onClick={() => exportToCsv(exportFilename, sorted, exportCols)}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] transition hover:border-red-500/50"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() =>
                  exportToPrintablePdf(
                    exportTitle,
                    exportSubtitle,
                    sorted,
                    exportCols,
                    footerSummary
                  )
                }
                className="flex items-center gap-1.5 rounded-xl border border-red-600/30 bg-red-600/10 px-3 py-2 text-xs font-bold text-red-400 transition hover:bg-red-600/20"
              >
                <Printer className="h-3.5 w-3.5" />
                چاپ / PDF
              </button>
            </>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]">
        <table className="w-full border-collapse text-right text-sm">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-bold text-[var(--text-secondary)]">
              <th className="px-3 py-3 whitespace-nowrap">#</th>
              {columns.map((c) => (
                <th key={c.key} className={`px-3 py-3 whitespace-nowrap ${c.className ?? ""}`}>
                  {c.sortable && c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    >
                      <span>{c.header}</span>
                      <ArrowUpDown
                        className={`h-3 w-3 ${
                          sortKey === c.key ? "text-red-500" : "opacity-50"
                        }`}
                      />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {paged.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length + 1}
                  className="px-4 py-10 text-center text-sm text-[var(--text-secondary)]"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paged.map((row, idx) => (
                <tr
                  key={idx}
                  className="transition hover:bg-[var(--bg-elevated)]/60"
                >
                  <td className="px-3 py-2.5 text-xs text-[var(--text-secondary)]">
                    {toPersianDigits((safePage - 1) * pageSize + idx + 1)}
                  </td>
                  {columns.map((c) => (
                    <td key={c.key} className={`px-3 py-2.5 ${c.className ?? ""}`}>
                      {c.render(row, (safePage - 1) * pageSize + idx)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-2">
          <span>
            نمایش {toPersianDigits(paged.length)} از {toPersianDigits(sorted.length)} رکورد
          </span>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs text-[var(--text-primary)]"
          >
            {[10, 15, 25, 50, 100].map((sz) => (
              <option key={sz} value={sz}>
                {toPersianDigits(sz)} ردیف
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 disabled:opacity-40 hover:border-red-500/50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="px-2 font-medium text-[var(--text-primary)]">
            صفحه {toPersianDigits(safePage)} از {toPersianDigits(totalPages)}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 disabled:opacity-40 hover:border-red-500/50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
