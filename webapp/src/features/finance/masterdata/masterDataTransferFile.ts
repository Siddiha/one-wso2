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

// The Master Data side of its CSV files: the export's file name, and an
// uploaded file's records as the rows the import plan reads. Writing and
// parsing CSV is @utils/csv's job; see masterDataTransferColumns.ts for what
// the columns mean and masterDataImportPlan.ts for what a row turns into.

import { type CsvError, parseCsvRecords, readCsvText } from "@utils/csv";
import { MASTER_DATA_TRANSFER_COPY } from "./masterDataUiText";
import type { MasterDataTab } from "./masterDataTypes";

/**
 * The largest file an import accepts, in bytes: 5 MB, well above any of these
 * tables as an export, so only a file that is not one is refused.
 */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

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

/** The first of `errors` as one message, with its row when it has one. */
function fileErrorMessage(errors: CsvError[]): string {
  const [first] = errors;
  if (first.rowNumber === null) return first.message;
  return MASTER_DATA_TRANSFER_COPY.file.badRow(first.rowNumber, first.message);
}

/**
 * The populated rows of a CSV file, header row included.
 *
 * Headings are returned as cells, unmatched. A file with no populated row
 * gives an empty array. The separator is worked out from the file, so one
 * saved with semicolons or tabs reads the same as one with commas.
 *
 * @throws MasterDataFileError for a file of the wrong type or size, one the
 *   browser cannot read, or one with a misplaced or unclosed quote.
 */
export async function readSheetRows(file: File): Promise<SheetRow[]> {
  const read = await readCsvText(file, { maxBytes: MAX_IMPORT_FILE_BYTES });
  if (!read.ok) throw new MasterDataFileError(fileErrorMessage(read.errors));
  const parsed = parseCsvRecords(read.text, { detectDelimiter: true });
  if (!parsed.ok) {
    // Quote errors carry their row; the only file-level one here is an empty file.
    const rowErrors = parsed.errors.filter((e) => e.rowNumber !== null);
    if (rowErrors.length === 0) return [];
    throw new MasterDataFileError(fileErrorMessage(rowErrors));
  }
  // The first populated row is the header, and every row after it should
  // carry as many values. A trailing comma keeps an empty last value, so
  // "7,inactive," is a full row of three and "7,inactive" is not.
  const width = parsed.records[0].cells.length;
  return parsed.records.map(({ rowNumber, cells, errorCells }) => {
    const widthMismatch = cells.length < width ? "short" : cells.length > width ? "long" : undefined;
    const isError = new Set(errorCells);
    const sheetCells = cells.map((c, i): SheetCell => (isError.has(i) ? new SheetCellError(c.trim()) : c));
    return { line: rowNumber, cells: sheetCells, ...(widthMismatch ? { widthMismatch } : {}) };
  });
}
