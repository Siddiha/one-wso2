// Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
//
// WSO2 LLC. licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.

import { saveBlob } from "@utils/saveFile";
import { expenseStatusMeta } from "../../components/FinanceChips";
import {
  ALL_CATEGORIES,
  ALL_EMPLOYEES,
  ALL_ENTITIES,
  ALL_REGIONS,
  ALL_STATUSES,
  getCategoryBreakdown,
  type BreakdownTab,
  type ExpenseDashboardFilterSelection,
} from "./expenseDashboardUtils";
import type { ExpenseClaimsReport } from "../expenseTypes";

// A leading =, +, -, @, tab or carriage return can make spreadsheet software
// treat the cell as a formula, so free-text values are prefixed with a quote
// before they reach the file. Numbers and generated percentages ("-12.5%") are
// exempt: they are ours, not user text, and the quote would show in Excel.
// Cells containing a quote, comma, or line break are wrapped in double quotes,
// with embedded quotes doubled.
const NUMERIC_LIKE = /^[-+]?\d+(\.\d+)?%?$/;

/**
 * One cell, guarded and quoted for CSV.
 *
 * @param value - The cell's value.
 * @returns The value as a CSV field.
 */
function escapeCell(value: string | number): string {
  const text = String(value ?? "");
  const guarded = !NUMERIC_LIKE.test(text) && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** One CSV line from `cells`, each escaped. */
const toRow = (cells: (string | number)[]): string => cells.map(escapeCell).join(",");

/**
 * One titled block: a heading, a header row, the body rows and a blank line.
 *
 * @param title - The block's heading.
 * @param header - The column names.
 * @param rows - The body rows.
 * @returns The block's lines.
 */
function section(title: string, header: string[], rows: (string | number)[][]): string[] {
  return [title, toRow(header), ...rows.map(toRow), ""];
}

/**
 * The applied filters, one row each, so a file read months later still says
 * what produced it. A filter left at its "All ..." sentinel narrows nothing,
 * so it is left out rather than written as a row saying "All".
 *
 * @param filters - The applied filters.
 * @returns A label/value row per narrowed filter, period first.
 */
function appliedFilterRows(filters: ExpenseDashboardFilterSelection): (string | number)[][] {
  const rows: (string | number)[][] = [
    [
      "Period",
      // A custom period's name says nothing on its own, so it carries the
      // range it stands for.
      filters.period === "Custom" ? `${filters.startDate} to ${filters.endDate}` : filters.period,
    ],
  ];

  const narrowed: [string, string, string][] = [
    ["Business entity", filters.entity, ALL_ENTITIES],
    ["Sales region", filters.region, ALL_REGIONS],
    ["Category", filters.category, ALL_CATEGORIES],
    ["Employee", filters.employee, ALL_EMPLOYEES],
  ];
  for (const [label, value, sentinel] of narrowed) {
    if (value !== sentinel) rows.push([label, value]);
  }
  if (filters.status !== ALL_STATUSES) {
    // The wording the filter bar shows, not the raw enum.
    rows.push(["Status", expenseStatusMeta(filters.status).label]);
  }

  return rows;
}

/**
 * The one breakdown `tab` names, as its own section.
 *
 * @param report - The report the dashboard is showing.
 * @param tab - The breakdown tab to write.
 * @returns That section's lines.
 */
function breakdownSection(report: ExpenseClaimsReport, tab: BreakdownTab): string[] {
  const currency = report.reportingCurrency;

  switch (tab) {
    case "Business Entity": {
      const change = (value?: number): string => (value === undefined ? "n/a" : `${value}%`);
      return section(
        "CLAIMS BY BUSINESS ENTITY",
        ["Business Entity", "Count", `Total Value (${currency})`, `Avg Value (${currency})`, "vs Prior Period"],
        report.entityBreakdown.map((item) => [
          item.legalName,
          item.claimCount,
          item.totalValue,
          item.averageClaimValue,
          change(item.totalValueChangePercentage),
        ]),
      );
    }

    case "Monthly": {
      // Grouped by the shared helper, so the file and the screen cannot
      // disagree about a figure.
      const breakdown = getCategoryBreakdown(report.expenseTypeColumns, report.monthlyBreakdown);
      return section(
        "MONTHLY BREAKDOWN BY EXPENSE TYPE",
        ["Category", ...report.monthlyBreakdown.map((item) => item.label), `Total (${currency})`, "% of Total"],
        [
          ...breakdown.rows.map((row) => [
            row.expenseType,
            ...row.amountsByMonth,
            row.total,
            `${row.percentageOfTotal}%`,
          ]),
          // The totals row, carried into the file so a reader can reconcile a
          // month's column against it without re-adding it.
          [
            "Total",
            ...breakdown.monthTotals,
            breakdown.periodTotal,
            `${breakdown.footerPercentage}%`,
          ],
        ],
      );
    }

    case "Employee":
      return section(
        "CLAIMS BY EMPLOYEE",
        ["Employee", "Email", "Claims", "Pending", "Claims / Month", `Total Value (${currency})`],
        report.employeeBreakdown.map((item) => [
          item.employeeName,
          item.employeeEmail,
          item.claimCount,
          item.pendingCount,
          item.claimsPerMonth,
          item.totalValue,
        ]),
      );

    default: {
      // A tab added to BREAKDOWN_TABS without a section here fails to compile
      // rather than silently exporting the wrong table.
      const exhaustive: never = tab;
      throw new Error(`No CSV section for breakdown tab: ${String(exhaustive)}`);
    }
  }
}

/**
 * The breakdown on screen, as a CSV under its own heading, above a header
 * naming the filters the figures were produced under and the currency they
 * are in.
 *
 * @param report - The report the dashboard is showing, already narrowed by the applied filters.
 * @param filters - The applied filters, recorded in the header.
 * @param tab - The breakdown tab on screen, and the only one written.
 * @returns The CSV's full text.
 */
export function buildExpenseReportCsv(
  report: ExpenseClaimsReport,
  filters: ExpenseDashboardFilterSelection,
  tab: BreakdownTab,
): string {
  const lines: string[] = [
    "Expense Claims Dashboard",
    ...appliedFilterRows(filters).map(toRow),
    toRow(["Reporting currency", report.reportingCurrency]),
    "",
    ...breakdownSection(report, tab),
  ];

  return lines.join("\n");
}

/** `text` lowercased with its spaces hyphenated, for use in a filename. */
const slug = (text: string): string => text.toLowerCase().replace(/\s+/g, "-");

/**
 * The period part of the filename. "Custom" names no dates, so every custom
 * export would otherwise be written as the same file.
 *
 * @param filters - The applied filters, read for the period and its range.
 * @returns A filename-safe fragment identifying the period.
 */
function periodSlug(filters: ExpenseDashboardFilterSelection): string {
  if (filters.period !== "Custom") return slug(filters.period);
  return `custom-${filters.startDate}-to-${filters.endDate}`;
}

/**
 * Saves the breakdown on screen as a CSV file named for its tab and period.
 *
 * @param report - The report the dashboard is showing.
 * @param filters - The applied filters, recorded in the header and the filename.
 * @param tab - The breakdown tab on screen, and the only one written.
 */
export function downloadExpenseReportCsv(
  report: ExpenseClaimsReport,
  filters: ExpenseDashboardFilterSelection,
  tab: BreakdownTab,
): void {
  // A leading BOM so Excel reads the file as UTF-8 rather than the local
  // codepage.
  const blob = new Blob(["﻿", buildExpenseReportCsv(report, filters, tab)], {
    type: "text/csv;charset=utf-8",
  });
  // The tab is in the name too, so two breakdowns of one period do not collide
  // in the downloads folder.
  saveBlob(blob, `expense-claims-${slug(tab)}-${periodSlug(filters)}.csv`);
}
