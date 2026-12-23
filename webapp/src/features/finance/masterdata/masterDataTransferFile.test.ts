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

// @vitest-environment node
// (jsdom's File and Blob have no text() or arrayBuffer(); Node's do.)

import { describe, expect, it } from "vitest";
import { toCsv } from "@utils/csv";
import { importHeadings, type TransferSheet, toTransferSheet } from "./masterDataTransferColumns";
import { MasterDataFileError, SheetCellError, csvFileName, readSheetRows } from "./masterDataTransferFile";
import type { ExpenseType } from "./masterDataTypes";

const BOM = String.fromCharCode(0xfeff);

/**
 * A sheet in the older export format: a BOM, CRLF line endings with a trailing
 * one, a leading `'` on values starting with a formula character or `'`, and
 * spreadsheet error codes left unguarded.
 */
function legacyCsv(sheet: TransferSheet): string {
  const escape = (v: string) => (/^[=+\-@\t\r]/.test(v) || v.startsWith("'") ? `'${v}` : v);
  const field = (v: string) => {
    const safe = escape(v);
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `${BOM}${[sheet.headers, ...sheet.rows].map((r) => r.map(field).join(",")).join("\r\n")}\r\n`;
}

const lucid: ExpenseType = {
  id: 7,
  expenseCategoryId: 1,
  expenseCategory: "CC-Infra",
  expenseDescription: null,
  glCodeId: 11,
  glCode: "62001-004",
  glCodeInternalId: 501,
  glAccountName: "Infra",
  costCenter: "Infra",
  expenseType: "Lucidchart",
  expenseTypeDescription: null,
  engagementCodes: ["SAL-GEN", "RND-GEN"],
  engagementCodeSuffixes: [],
  status: "Active",
};

/** A CSV upload with the given text. */
const csvFile = (text: string, name = "types.csv") => new File([text], name);

describe("columns", () => {
  it("writes the fields the grid keeps in tooltips, and lists as one cell", () => {
    const sheet = toTransferSheet("expenseTypes", [lucid]);
    expect(sheet.headers).toContain("GL Account Name");
    expect(sheet.rows[0][sheet.headers.indexOf("GL Internal ID")]).toBe("501");
    expect(sheet.rows[0][sheet.headers.indexOf("Engagement Codes")]).toBe("SAL-GEN, RND-GEN");
    // Lower-cased, the way every form compares it.
    expect(sheet.rows[0][sheet.headers.indexOf("Status")]).toBe("active");
  });

  it("lists only the columns an import reads", () => {
    const headings = importHeadings("expenseTypes");
    expect(headings).toContain("GL Code");
    expect(headings).not.toContain("GL Account Name");
  });
});

describe("file name", () => {
  it("names the file with the local date", () => {
    expect(csvFileName("expenseTypes", new Date(2026, 11, 16, 23, 30))).toBe(
      "master-data-expense-types-2026-12-16.csv",
    );
  });
});

describe("reading", () => {
  /** Values a guard or a list cell could get wrong on the way back in. */
  const tricky: TransferSheet = {
    headers: ["ID", "Expense Type Description", "Engagement Codes"],
    rows: [
      ["7", "'=notes", "SAL-GEN, RND-GEN"],
      ["8", "=cmd", ""],
      ["9", "+1", "MKT-REG_A\n  F-EVT"],
      ["10", "'quoted", "-x"],
      ["11", 'say "hi", twice', "@ref"],
      ["12", " trailing ", "\tx"],
      ["13", "#N/A", "plain"],
    ],
  };

  it("reads an export back as written, apostrophes and spreadsheet error text included", async () => {
    const rows = await readSheetRows(csvFile(toCsv(tricky.headers, tricky.rows)));
    expect(rows.map((r) => r.cells)).toEqual([tricky.headers, ...tricky.rows]);
  });

  it("reads a file exported before the move to @utils/csv the same way", async () => {
    const before = tricky.rows.filter(([id]) => id !== "13");
    const rows = await readSheetRows(csvFile(legacyCsv({ ...tricky, rows: before })));
    expect(rows.map((r) => r.cells)).toEqual([tricky.headers, ...before]);
    expect(rows.every((r) => !r.widthMismatch)).toBe(true);
  });

  it("keeps the spreadsheet's row numbers across blank lines", async () => {
    const rows = await readSheetRows(csvFile("ID,Comment\n\n3,a\n,\n\n4,b\n"));
    expect(rows.map((r) => r.line)).toEqual([1, 3, 6]);
  });

  it.each([
    ["commas", ","],
    ["semicolons", ";"],
    ["tabs", "\t"],
  ])("reads a file saved with %s as the same cells", async (_name, sep) => {
    const text = ["ID,Status,GL Code", "7,active,62001-004", '8,inactive,"62001-005"'].join("\r\n");
    const rows = await readSheetRows(csvFile(text.replaceAll(",", sep)));
    expect(rows.map((r) => r.cells)).toEqual([
      ["ID", "Status", "GL Code"],
      ["7", "active", "62001-004"],
      ["8", "inactive", "62001-005"],
    ]);
    expect(rows.every((r) => !r.widthMismatch)).toBe(true);
  });

  it("flags rows with fewer or more values than the header, keeping quoted commas whole", async () => {
    const csv = 'ID,Comment\n3,"Travel, meals"\n4,Travel, meals\n5\n6,\n\n7,ok\n';
    const rows = await readSheetRows(csvFile(csv));
    expect(rows.map((r) => [r.line, r.widthMismatch])).toEqual([
      [1, undefined],
      [2, undefined],
      [3, "long"],
      [4, "short"],
      [5, undefined],
      [7, undefined],
    ]);
    expect(rows[1].cells).toEqual(["3", "Travel, meals"]);
  });

  it("reads a spreadsheet error code as an error, not as text", async () => {
    const rows = await readSheetRows(csvFile("ID,Expense Type Description\n7,#N/A\n8,\n"));
    expect(rows[1].cells[1]).toEqual(new SheetCellError("#N/A"));
    expect(rows[2].cells[1]).toBe("");
  });

  it("refuses an unclosed quote", async () => {
    await expect(readSheetRows(csvFile('a,"b\n1,2'))).rejects.toThrow(/Row 1: Unclosed quote/);
  });

  it("gives no rows for an empty file, for the plan to say it has no data", async () => {
    expect(await readSheetRows(csvFile(`${BOM}\n,\n`))).toEqual([]);
  });

  it("refuses a file over the size limit before reading it", async () => {
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "types.csv");
    await expect(readSheetRows(big)).rejects.toThrow(MasterDataFileError);
  });

  it("refuses a file that is not a CSV before reading it", async () => {
    await expect(readSheetRows(csvFile("x", "types.xlsx"))).rejects.toThrow(MasterDataFileError);
  });
});
