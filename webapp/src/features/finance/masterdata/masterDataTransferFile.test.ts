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
import Papa from "papaparse";
import { importHeadings, toTransferSheet } from "./masterDataTransferColumns";
import {
  MasterDataFileError,
  SheetCellError,
  csvFileName,
  escapeCsvText,
  readCsvFile,
  toCsv,
  unescapeCsvText,
} from "./masterDataTransferFile";
import type { ExpenseType } from "./masterDataTypes";

const BOM = String.fromCharCode(0xfeff);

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

describe("writing", () => {
  it.each(["=SUM(1)", "+1", "-1", "@cmd", "\tx", "'=notes", "'quoted", "plain"])(
    "escapes %j so a spreadsheet will not run it, and reads it back unchanged",
    (value) => {
      const escaped = escapeCsvText(value);
      expect(/^[=+\-@\t\r]/.test(escaped)).toBe(false);
      expect(unescapeCsvText(escaped)).toBe(value);
    },
  );

  it("quotes fields and starts with a BOM", () => {
    const csv = toCsv({ headers: ["A", "B"], rows: [["=SUM(1)", 'say "hi", twice']] });
    expect(csv.startsWith(BOM)).toBe(true);
    const parsed = Papa.parse<string[]>(csv.slice(1), { skipEmptyLines: true }).data;
    expect(parsed[1]).toEqual(["'=SUM(1)", 'say "hi", twice']);
  });

  it("names the file with the local date", () => {
    expect(csvFileName("expenseTypes", new Date(2026, 11, 16, 23, 30))).toBe(
      "master-data-expense-types-2026-12-16.csv",
    );
  });
});

describe("reading", () => {
  it("reads its own export back as written, apostrophes included", async () => {
    const sheet = { headers: ["ID", "Expense Type Description"], rows: [["7", "'=notes"], ["8", "=cmd"]] };
    const rows = await readCsvFile(csvFile(toCsv(sheet)));
    expect(rows.map((r) => r.cells)).toEqual([sheet.headers, ...sheet.rows]);
  });

  it("flags rows with fewer or more values than the header, keeping quoted commas whole", async () => {
    const csv = 'ID,Comment\n3,"Travel, meals"\n4,Travel, meals\n5\n6,\n\n7,ok\n';
    const rows = await readCsvFile(csvFile(csv));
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
    const rows = await readCsvFile(csvFile("ID,Expense Type Description\n7,#N/A\n8,\n"));
    expect(rows[1].cells[1]).toEqual(new SheetCellError("#N/A"));
    expect(rows[2].cells[1]).toBe("");
  });

  it("refuses an unclosed quote", async () => {
    await expect(readCsvFile(csvFile('a,"b\n1,2'))).rejects.toThrow(/never closes/);
  });

  it("refuses a file that is not a CSV before reading it", async () => {
    await expect(readCsvFile(csvFile("x", "types.xlsx"))).rejects.toThrow(MasterDataFileError);
  });
});
