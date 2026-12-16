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

// Writing a master-data sheet to .xlsx or .csv, and reading one back, in the
// browser. Nothing here knows what the columns mean; see
// masterDataTransferColumns.ts for that and masterDataImportPlan.ts for what
// an imported row turns into.

import Papa from "papaparse";
import type { MasterDataTab } from "./masterDataTypes";
import type { TransferSheet } from "./masterDataTransferColumns";

/** Larger than any of these tables will plausibly be exported as. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

/** A refusal about the file as a whole, rather than one of its rows. */
export class MasterDataFileError extends Error {}

/**
 * A cell holding a spreadsheet error such as `#N/A` or `#REF!`.
 *
 * Kept apart from text so it can never read as a blank cell — a blank clears
 * the field on import, and an error is a broken value, not a cleared one.
 */
export class SheetCellError {
  constructor(readonly code: string) {}
}

/** One cell as read: its text, or the error the spreadsheet holds in it. */
export type SheetCell = string | SheetCellError;

/** One populated row of an uploaded sheet. */
export interface SheetRow {
  /** The row's number in the sheet, as the spreadsheet shows it. */
  line: number;
  cells: SheetCell[];
  /**
   * A CSV row with fewer values than its header row. Such a row is missing
   * a separator rather than carrying blanks, so its later cells cannot be
   * trusted to belong to the columns they would land in.
   */
  short?: boolean;
}

// ---- Writing ----------------------------------------------------------------

/**
 * Leading characters a spreadsheet reads as the start of a formula.
 *
 * Exported values are text typed by people, so one beginning `=` would run as
 * a formula the moment the CSV is opened.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A CSV value made safe to open, in a way the importer can undo exactly.
 *
 * A formula-looking value gets a leading apostrophe, which Excel shows as
 * plain text. A value that already starts with an apostrophe gets one too, so
 * `'=notes` typed by a person comes back as `'=notes` rather than `=notes`:
 * on import exactly one leading apostrophe is removed from either kind.
 */
export function escapeCsvText(value: string): string {
  return FORMULA_START.test(value) || value.startsWith("'") ? `'${value}` : value;
}

/** Reverses `escapeCsvText`. */
export function unescapeCsvText(value: string): string {
  const rest = value.slice(1);
  return value.startsWith("'") && (FORMULA_START.test(rest) || rest.startsWith("'")) ? rest : value;
}

function csvCell(value: string): string {
  const safe = escapeCsvText(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** RFC 4180 CSV with a BOM, so Excel opens it as UTF-8 rather than ANSI. */
export function toCsv(sheet: TransferSheet): string {
  const lines = [sheet.headers, ...sheet.rows].map((r) => r.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** Widest a column is drawn, in characters, however long its longest value. */
const MAX_COLUMN_WIDTH = 60;

/**
 * The same sheet as an .xlsx workbook.
 *
 * Every cell is written as text. Left to infer types, Excel turns a GL code
 * like 61015-10 into a date and a tax ID into a number, and the file that comes
 * back is no longer the one that went out. Text cells are never run as
 * formulas, so no escaping is needed here.
 */
export async function toXlsx(sheet: TransferSheet, sheetName: string): Promise<Blob> {
  // Loaded on demand: exceljs is large and only an export or an import needs it.
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName.slice(0, 31), {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  ws.addRow(sheet.headers);
  sheet.rows.forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((col, i) => {
    col.numFmt = "@";
    const longest = Math.max(
      sheet.headers[i]?.length ?? 0,
      ...sheet.rows.map((r) => Math.min(r[i]?.length ?? 0, MAX_COLUMN_WIDTH)),
    );
    col.width = Math.max(10, longest + 2);
  });
  if (sheet.headers.length > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.headers.length } };
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** `master-data-expense-types-2026-12-16.xlsx`. */
export function transferFileName(tab: MasterDataTab, ext: "csv" | "xlsx", suffix = ""): string {
  const slug = tab.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const stamp = new Date().toISOString().slice(0, 10);
  return `master-data-${slug}${suffix}-${stamp}.${ext}`;
}

/** Hand a file to the browser to save. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---- Reading ----------------------------------------------------------------

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

/** UTF-8 when the bytes are valid UTF-8, otherwise what Excel on Windows writes. */
function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * One exceljs cell value as the text a person sees in it.
 *
 * An email typed into Excel becomes a hyperlink object, a formatted cell
 * becomes rich text, and a formula carries its last result — each of which
 * would otherwise read back as "[object Object]". An error, on its own or as
 * a formula's result, comes back as a `SheetCellError`.
 */
export function cellText(value: unknown): SheetCell {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  const v = value as Record<string, unknown>;
  if ("error" in v) return new SheetCellError(String(v.error ?? "#ERROR"));
  if (Array.isArray(v.richText)) {
    return (v.richText as { text?: string }[]).map((p) => p.text ?? "").join("");
  }
  if ("text" in v) return cellText(v.text);
  if ("result" in v) return cellText(v.result);
  return "";
}

async function readXlsx(file: File): Promise<SheetRow[]> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new MasterDataFileError("That file could not be opened as a spreadsheet.");
  }
  // The first visible sheet: an export has exactly one, and a hidden one is
  // somebody's lookup table rather than the rows they meant to import.
  const ws = workbook.worksheets.find((s) => !s.state || s.state === "visible");
  if (!ws) return [];
  // Populated rows only, each with its own row number. A stray value far down
  // the sheet must not make the reader walk every empty row before it.
  const rows: SheetRow[] = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const values = (row.values as unknown[] | undefined) ?? [];
    const cells: SheetCell[] = [];
    for (let c = 1; c < values.length; c++) cells.push(cellText(values[c]));
    rows.push({ line: rowNumber, cells });
  });
  return rows;
}

const isBlankRow = (cells: unknown[]) => cells.every((c) => String(c ?? "").trim() === "");

async function readCsv(file: File): Promise<SheetRow[]> {
  const text = decodeText(await file.arrayBuffer()).replace(/^\uFEFF/, "");
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
  // An unclosed quote folds every later line into one cell, so the rows after
  // it would silently become part of one value. Refused rather than guessed at.
  const quoting = parsed.errors.find((e) => e.type === "Quotes");
  if (quoting) {
    throw new MasterDataFileError(
      `The CSV has a quoted value that never closes${quoting.row !== undefined ? ` (row ${quoting.row + 1})` : ""}. ` +
        "Fix the quotes, or save the file as .xlsx and upload that instead.",
    );
  }
  const rows: SheetRow[] = [];
  let width: number | undefined;
  parsed.data.forEach((raw, i) => {
    const cells = (Array.isArray(raw) ? raw : []).map((c) => unescapeCsvText(String(c ?? "")));
    if (isBlankRow(cells)) return;
    // The first populated row is the header, and every row after it should
    // carry as many values. A trailing comma keeps an empty last value, so
    // "7,inactive," is a full row and "7,inactive" is not.
    if (width === undefined) width = cells.length;
    rows.push({ line: i + 1, cells, ...(cells.length < width ? { short: true } : {}) });
  });
  return rows;
}

/** Refuse a file that cannot be read at all, before reading it. */
export function checkTransferFile(file: File): void {
  const ext = extension(file.name);
  if (ext === ".xls") {
    throw new MasterDataFileError("This is an old .xls file. Save it as .xlsx and upload it again.");
  }
  if (ext !== ".xlsx" && ext !== ".csv") {
    throw new MasterDataFileError("Upload an .xlsx or .csv file.");
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new MasterDataFileError(`The file is over ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB.`);
  }
}

/** The populated rows of the file's first sheet, header row included. */
export async function readTransferFile(file: File): Promise<SheetRow[]> {
  checkTransferFile(file);
  return extension(file.name) === ".csv" ? readCsv(file) : readXlsx(file);
}
