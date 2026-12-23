/**
 * Copyright (c) 2026, WSO2 LLC. (https://www.wso2.com).
 *
 * WSO2 LLC. licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied. See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

import { saveBlob } from "@utils/saveFile";
import Papa from "papaparse";

/** The type a CSV file is saved as. */
export const CSV_MIME = "text/csv;charset=utf-8";

const BOM = "\uFEFF";
const BYTES_PER_MB = 1048576;

/** The error codes a spreadsheet writes in place of a value it couldn't work out. */
const SPREADSHEET_ERRORS = ["#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NULL!", "#NUM!", "#SPILL!"];

/** The leading characters `toCsv` guards: a formula's, or `'` so that a guard can always be undone. */
const GUARDED_LEAD = "['=+\\-@\\t\\r]";
/** A whole cell holding a spreadsheet error code, in any case, with any surrounding spaces. */
const ERROR_CODE = `\\s*(?:${SPREADSHEET_ERRORS.map(escapeRegExp).join("|")})\\s*`;

/** A cell that is a spreadsheet error code. */
const ERROR_CELL = new RegExp(`^${ERROR_CODE}$`, "i");
/**
 * A cell `toCsv` writes with a leading `'`: one a spreadsheet could read as a
 * formula or as an error code, or one that already starts with `'`, so the
 * guard can be undone on read.
 */
const NEEDS_GUARD = new RegExp(`^${GUARDED_LEAD}|^${ERROR_CODE}$`, "i");
/** A cell written with the guard. Its first character is the guard. */
const GUARDED_CELL = new RegExp(`^'(?:${GUARDED_LEAD}|${ERROR_CODE}$)`, "i");

/** One data row: its spreadsheet row number (header = 1) and its cells keyed by the names in `columns`. */
export interface CsvRow {
  /** The spreadsheet row number; the header is row 1. */
  rowNumber: number;
  /** The cells, keyed by the names in `columns`. A left-out optional column has no key. */
  values: Record<string, string>;
}

/** One non-blank record of a file: its spreadsheet row number and its cells, in file order. */
export interface CsvRecord {
  /** The spreadsheet row number; the first record of the file is row 1. */
  rowNumber: number;
  /** The cells as written, with the guard `toCsv` adds removed. */
  cells: string[];
  /**
   * Indexes into `cells` of the cells holding a spreadsheet error code, such as
   * `#N/A` from a broken lookup. A code `toCsv` wrote as text isn't one of them.
   */
  errorCells: number[];
}

/** A problem found in a CSV file, on a row or in the file as a whole. */
export interface CsvError {
  /** The spreadsheet row number, or null for a file-level error (file type, size, unreadable, empty). */
  rowNumber: number | null;
  /** What is wrong, for the reader. */
  message: string;
}

/** The records of a CSV file, header first, or every error found in it. */
export type CsvRecordsResult = { ok: true; records: CsvRecord[] } | { ok: false; errors: CsvError[] };

/** The rows of a CSV file, or every error found in it. */
export type CsvReadResult = { ok: true; rows: CsvRow[] } | { ok: false; errors: CsvError[] };

/** The text of a CSV file, or the error that stopped it being read. */
export type CsvTextResult = { ok: true; text: string } | { ok: false; errors: CsvError[] };

/** How `parseCsvRecords` splits a record into cells. */
export interface CsvRecordsOptions {
  /**
   * Work out the separator from the text: a comma, semicolon, tab or pipe.
   * Off by default, which reads commas only. Excel writes semicolons on a
   * plain CSV save in locales that use a decimal comma.
   */
  detectDelimiter?: boolean;
}

/** How `parseCsv` matches the header. */
export interface CsvParseOptions {
  /** Names in `columns`, in any case, that the file may leave out. */
  optionalColumns?: readonly string[];
}

/**
 * The CSV text for `header` and `rows`: a BOM, CRLF line endings, and a leading
 * `'` on any cell a spreadsheet could read as a formula or an error code, or
 * that starts with `'`.
 */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const body = Papa.unparse(
    { fields: [...header], data: rows.map((row) => [...row]) },
    { escapeFormulae: NEEDS_GUARD, newline: "\r\n" },
  );
  return BOM + body;
}

/** Saves the CSV text for `header` and `rows` to the reader's downloads as `filename`. */
export function downloadCsv(filename: string, header: readonly string[], rows: readonly (readonly string[])[]): void {
  saveBlob(new Blob([toCsv(header, rows)], { type: CSV_MIME }), filename);
}

/**
 * Whether `cell` is an error code a spreadsheet wrote in place of a value, such
 * as `#N/A`, ignoring case and surrounding spaces.
 */
export function isSpreadsheetError(cell: string): boolean {
  return ERROR_CELL.test(cell);
}

/**
 * The non-blank records of CSV `text`, header first, with the guard `toCsv`
 * adds removed from every cell. A cell holding a spreadsheet error code is
 * listed in its record's `errorCells`; one `toCsv` guarded isn't. Blank records are dropped but still
 * counted, so row numbers match a spreadsheet's. Fails on a misplaced or
 * unclosed quote, and on a file with no non-blank record. Cells are split on
 * commas unless `options.detectDelimiter` is set.
 */
export function parseCsvRecords(text: string, options: CsvRecordsOptions = {}): CsvRecordsResult {
  const parsed = Papa.parse<string[]>(text.startsWith(BOM) ? text.slice(BOM.length) : text, {
    // An empty delimiter has papaparse guess it.
    delimiter: options.detectDelimiter ? "" : ",",
    skipEmptyLines: false,
  });
  const errors = quoteErrors(parsed.errors);
  const records = parsed.data
    .map((cells, index) => toRecord(index + 1, cells))
    .filter((record) => record.cells.some((cell) => cell.trim() !== ""));

  if (records.length === 0) errors.push({ rowNumber: null, message: "The file is empty." });
  if (errors.length > 0) return { ok: false, errors: sortByRow(errors) };
  return { ok: true, records };
}

/**
 * Reads CSV `text` whose header holds `columns`, in any order and case. A column
 * in `optionalColumns` may be left out. Blank header cells are allowed, but a row
 * with a value under one is an error, as is a cell holding a spreadsheet error.
 * Values keep their spaces; only the formula guard `toCsv` adds is removed.
 */
export function parseCsv(text: string, columns: readonly string[], options: CsvParseOptions = {}): CsvReadResult {
  const parsed = parseCsvRecords(text);
  if (!parsed.ok) return parsed;
  const [header, ...dataRecords] = parsed.records;

  const headerColumns = matchHeader(header, columns, options.optionalColumns ?? []);
  const errors = [...headerColumns.errors];
  const rows: CsvRow[] = [];
  for (const record of dataRecords) {
    const messages = rowErrors(record, header.cells, headerColumns.names);
    if (messages.length > 0) {
      errors.push(...messages.map((message) => ({ rowNumber: record.rowNumber, message })));
      continue;
    }
    rows.push({ rowNumber: record.rowNumber, values: rowValues(record.cells, headerColumns.names) });
  }

  if (errors.length > 0) return { ok: false, errors: sortByRow(errors) };
  return { ok: true, rows };
}

/**
 * The text of a CSV `file`: UTF-8 when its bytes are valid UTF-8, Windows-1252
 * otherwise. A file whose name doesn't end in `.csv`, or that is larger than
 * `maxBytes`, is rejected without being read, and one the browser can't read
 * gives an error rather than a rejected promise.
 */
export async function readCsvText(file: File, options: { maxBytes?: number } = {}): Promise<CsvTextResult> {
  const { maxBytes } = options;
  if (!file.name.toLowerCase().endsWith(".csv")) return fileError("Only .csv files can be imported.");
  if (maxBytes !== undefined && file.size > maxBytes) {
    return fileError(`Files over ${maxBytes / BYTES_PER_MB} MB can't be imported.`);
  }
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return fileError("Couldn't read the file.");
  }
  return { ok: true, text: decodeCsv(bytes) };
}

/** Reads a CSV `file` with `readCsvText`, then `parseCsv`. */
export async function readCsvFile(
  file: File,
  options: { columns: readonly string[]; optionalColumns?: readonly string[]; maxBytes?: number },
): Promise<CsvReadResult> {
  const { columns, optionalColumns, maxBytes } = options;
  const read = await readCsvText(file, { maxBytes });
  if (!read.ok) return read;
  return parseCsv(read.text, columns, { optionalColumns });
}

/** A failed read with one file-level error. */
function fileError(message: string): { ok: false; errors: CsvError[] } {
  return { ok: false, errors: [{ rowNumber: null, message }] };
}

/**
 * The text of CSV `bytes`: UTF-8 when they are valid UTF-8, otherwise
 * Windows-1252, which Excel on Windows writes for a plain "CSV" save.
 */
function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * One error per row with a quote papaparse couldn't read: a quote after a
 * quoted value's closing quote, or else a quoted value that never closes.
 */
function quoteErrors(parseErrors: Papa.ParseError[]): CsvError[] {
  const messages = new Map<number, string>();
  for (const e of parseErrors) {
    if (e.row === undefined) continue;
    const rowNumber = e.row + 1;
    if (e.code === "InvalidQuotes") messages.set(rowNumber, "Misplaced quote.");
    else if (e.code === "MissingQuotes" && !messages.has(rowNumber)) messages.set(rowNumber, "Unclosed quote.");
  }
  return [...messages].map(([rowNumber, message]) => ({ rowNumber, message }));
}

/**
 * What is wrong with a data row: more cells than the header, a value under a
 * blank header cell, or a spreadsheet error under a named column.
 */
function rowErrors(record: CsvRecord, headerCells: string[], names: (string | null)[]): string[] {
  const { cells, errorCells } = record;
  if (cells.length > headerCells.length) return ["Row has more cells than the header."];
  const messages: string[] = [];
  if (cells.some((cell, i) => cell.trim() !== "" && headerCells[i].trim() === "")) {
    messages.push("Row has a cell with no column name.");
  }
  for (const i of errorCells) {
    const name = names[i];
    if (name) messages.push(`${name}: ${cells[i].trim()} is a spreadsheet error.`);
  }
  return messages;
}

/**
 * Matches the header's cells against `columns`, ignoring case and surrounding
 * spaces. `names[i]` is the column the header's cell `i` holds, or null for a
 * cell that is blank, unknown or repeated. Only `optionalColumns` may be left out.
 */
function matchHeader(
  header: CsvRecord,
  columns: readonly string[],
  optionalColumns: readonly string[],
): { names: (string | null)[]; errors: CsvError[] } {
  const byKey = new Map(columns.map((column) => [column.toLowerCase(), column]));
  const optionalKeys = new Set(optionalColumns.map((column) => column.toLowerCase()));
  const seen = new Set<string>();
  const repeated = new Set<string>();
  const errors: CsvError[] = [];
  const headerError = (message: string) => errors.push({ rowNumber: header.rowNumber, message });

  const names = header.cells.map((cell) => {
    const written = cell.trim();
    if (written === "") return null;
    const column = byKey.get(written.toLowerCase());
    if (!column) {
      headerError(`Unknown column: ${written}.`);
      return null;
    }
    if (seen.has(column)) {
      if (!repeated.has(column)) headerError(`Repeated column: ${column}.`);
      repeated.add(column);
      return null;
    }
    seen.add(column);
    return column;
  });

  for (const column of columns) {
    if (!seen.has(column) && !optionalKeys.has(column.toLowerCase())) headerError(`Missing column: ${column}.`);
  }
  return { names, errors };
}

/** The row's cells keyed by column name, with missing trailing cells as `""`. */
function rowValues(cells: string[], names: (string | null)[]): Record<string, string> {
  const values: Record<string, string> = {};
  names.forEach((name, i) => {
    if (name) values[name] = cells[i] ?? "";
  });
  return values;
}

/** The record for the raw `cells` on `rowNumber`: error codes found, then the guard removed. */
function toRecord(rowNumber: number, cells: string[]): CsvRecord {
  const errorCells = cells.flatMap((cell, i) => (ERROR_CELL.test(cell) ? [i] : []));
  return { rowNumber, cells: cells.map(unguard), errorCells };
}

/** The cell without the leading `'` that `toCsv` adds. */
function unguard(cell: string): string {
  return GUARDED_CELL.test(cell) ? cell.slice(1) : cell;
}

/** `text` with every character a regular expression treats as special escaped. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/** `errors` ordered by row number, file-level errors first, keeping the order within a row. */
function sortByRow(errors: CsvError[]): CsvError[] {
  return [...errors].sort((a, b) => (a.rowNumber ?? 0) - (b.rowNumber ?? 0));
}
