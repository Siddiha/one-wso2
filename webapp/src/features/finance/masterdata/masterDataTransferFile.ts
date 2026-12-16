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

// Writing a master-data sheet as CSV, and reading one back, in the browser.
// Nothing here knows what the columns mean; see masterDataTransferColumns.ts
// for that and masterDataImportPlan.ts for what an imported row turns into.

import Papa from "papaparse";
import { MASTER_DATA_TRANSFER_COPY } from "./masterDataUiText";
import type { MasterDataTab } from "./masterDataTypes";
import type { TransferSheet } from "./masterDataTransferColumns";

/**
 * The largest file an import accepts, in bytes: 5 MB, well above any of these
 * tables as an export, so only a file that is not one is refused.
 */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

/** The byte-order mark that makes Excel open a CSV as UTF-8 rather than ANSI. */
const BOM = String.fromCharCode(0xfeff);

/** A refusal about the file as a whole, rather than one of its rows. */
export class MasterDataFileError extends Error {}

/**
 * A cell holding a spreadsheet error such as `#N/A` or `#REF!`.
 *
 * Kept apart from text so it can never read as an ordinary value — a sheet
 * saved from Excel writes a broken lookup as its error code, and importing
 * that code as a description would overwrite the real one.
 */
export class SheetCellError {
  /** @param code - The error code as the spreadsheet wrote it. */
  constructor(readonly code: string) {}
}

/** One cell as read: its text, or the error the spreadsheet wrote in it. */
export type SheetCell = string | SheetCellError;

/** One populated row of an uploaded file. */
export interface SheetRow {
  /** The row's line number in the file, as a spreadsheet shows it. */
  line: number;
  /** The row's cells, in column order. */
  cells: SheetCell[];
  /**
   * Set when the row has fewer or more values than the header row — a missing
   * or unquoted comma — so its cells cannot be trusted to belong to the
   * columns they would land in.
   */
  widthMismatch?: "short" | "long";
}

// ---- Writing ----------------------------------------------------------------

/** Leading characters a spreadsheet reads as the start of a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A value made safe to open in a spreadsheet, in a way the import can undo.
 *
 * A formula-looking value gets a leading apostrophe, which Excel shows as
 * plain text. A value that already starts with an apostrophe gets one too, so
 * on import exactly one leading apostrophe comes off either kind.
 */
export function escapeCsvText(value: string): string {
  return FORMULA_START.test(value) || value.startsWith("'") ? `'${value}` : value;
}

/** Reverses `escapeCsvText`. */
export function unescapeCsvText(value: string): string {
  const rest = value.slice(1);
  return value.startsWith("'") && (FORMULA_START.test(rest) || rest.startsWith("'")) ? rest : value;
}

/** One value as a CSV field: escaped, then quoted when it needs to be. */
function csvField(value: string): string {
  const safe = escapeCsvText(value);
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The sheet as RFC 4180 CSV text, starting with a byte-order mark. */
export function toCsv(sheet: TransferSheet): string {
  const lines = [sheet.headers, ...sheet.rows].map((r) => r.map(csvField).join(","));
  return `${BOM}${lines.join("\r\n")}\r\n`;
}

/**
 * The export's file name, such as `master-data-expense-types-2026-12-16.csv`.
 *
 * The date is the reader's local date, so an export made late in the evening
 * is not stamped with tomorrow.
 */
export function csvFileName(tab: MasterDataTab, now = new Date()): string {
  const slug = tab.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `master-data-${slug}-${stamp}.csv`;
}

// ---- Reading ----------------------------------------------------------------

/** The error codes a spreadsheet writes in place of a value it could not work out. */
const SPREADSHEET_ERRORS = new Set(["#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NULL!", "#NUM!", "#SPILL!"]);

/** UTF-8 when the bytes are valid UTF-8, otherwise what Excel on Windows writes. */
function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** One raw CSV field as the cell it stands for. */
function toSheetCell(raw: unknown): SheetCell {
  const text = String(raw ?? "");
  return SPREADSHEET_ERRORS.has(text.trim().toUpperCase()) ? new SheetCellError(text.trim()) : unescapeCsvText(text);
}

/** Whether every value in a row is empty. */
const isBlankRow = (cells: unknown[]) => cells.every((c) => String(c ?? "").trim() === "");

/** Refuse a file that cannot be read at all, before reading it. */
export function checkCsvFile(file: File): void {
  if (!file.name.toLowerCase().endsWith(".csv")) {
    throw new MasterDataFileError(MASTER_DATA_TRANSFER_COPY.file.notCsv);
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new MasterDataFileError(MASTER_DATA_TRANSFER_COPY.file.tooLarge(MAX_IMPORT_FILE_BYTES / (1024 * 1024)));
  }
}

/**
 * The populated rows of a CSV file, header row included.
 *
 * @throws MasterDataFileError for a file of the wrong type or size, or one
 *   with a quoted value that never closes.
 */
export async function readCsvFile(file: File): Promise<SheetRow[]> {
  checkCsvFile(file);
  const text = decodeText(await file.arrayBuffer()).replace(new RegExp(`^${BOM}`), "");
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
  // An unclosed quote folds every later line into one cell, so the rows after
  // it would silently become part of one value. Refused rather than guessed at.
  const quoting = parsed.errors.find((e) => e.type === "Quotes");
  if (quoting) {
    const row = quoting.row !== undefined ? quoting.row + 1 : undefined;
    throw new MasterDataFileError(MASTER_DATA_TRANSFER_COPY.file.unclosedQuote(row));
  }
  const rows: SheetRow[] = [];
  let width: number | undefined;
  parsed.data.forEach((raw, i) => {
    const values = Array.isArray(raw) ? raw : [];
    if (isBlankRow(values)) return;
    // The first populated row is the header, and every row after it should
    // carry as many values. A trailing comma keeps an empty last value, so
    // "7,inactive," is a full row of three and "7,inactive" is not.
    width ??= values.length;
    const widthMismatch = values.length < width ? "short" : values.length > width ? "long" : undefined;
    rows.push({ line: i + 1, cells: values.map(toSheetCell), ...(widthMismatch ? { widthMismatch } : {}) });
  });
  return rows;
}
