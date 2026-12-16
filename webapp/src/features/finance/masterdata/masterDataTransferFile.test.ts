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
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { importTemplate, toTransferSheet } from "./masterDataTransferColumns";
import {
  MasterDataFileError,
  SheetCellError,
  cellText,
  escapeCsvText,
  readTransferFile,
  toCsv,
  toXlsx,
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

/** An .xlsx file built cell by cell, for shapes an export never writes. */
async function workbookFile(build: (ws: ExcelJS.Worksheet) => void): Promise<File> {
  const wb = new ExcelJS.Workbook();
  build(wb.addWorksheet("Sheet1"));
  return new File([await wb.xlsx.writeBuffer()], "sheet.xlsx");
}

describe("columns", () => {
  it("writes the fields the grid keeps in tooltips, and lists as one cell", () => {
    const sheet = toTransferSheet("expenseTypes", [lucid]);
    expect(sheet.headers).toContain("GL Account Name");
    expect(sheet.rows[0][sheet.headers.indexOf("GL Internal ID")]).toBe("501");
    expect(sheet.rows[0][sheet.headers.indexOf("Engagement Codes")]).toBe("SAL-GEN, RND-GEN");
    // Lower-cased, the way every form compares it.
    expect(sheet.rows[0][sheet.headers.indexOf("Status")]).toBe("active");
  });

  it("leaves the derived columns out of the template", () => {
    const { headers, rows } = importTemplate("expenseTypes");
    expect(headers).toContain("ID");
    expect(headers).toContain("GL Code");
    expect(headers).not.toContain("GL Account Name");
    expect(rows).toEqual([]);
  });
});

describe("CSV", () => {
  it.each(["=SUM(1)", "+1", "-1", "@cmd", "\tx", "'=notes", "'quoted", "plain"])(
    "escapes %j so a spreadsheet will not run it, and reads it back unchanged",
    (value) => {
      const escaped = escapeCsvText(value);
      expect(/^[=+\-@\t\r]/.test(escaped)).toBe(false);
      expect(unescapeCsvText(escaped)).toBe(value);
    },
  );

  it("quotes cells and starts with a BOM", () => {
    const csv = toCsv({ headers: ["A", "B"], rows: [["=SUM(1)", 'say "hi", twice']] });
    expect(csv.startsWith(BOM)).toBe(true);
    const parsed = Papa.parse<string[]>(csv.slice(1), { skipEmptyLines: true }).data;
    expect(parsed[1]).toEqual(["'=SUM(1)", 'say "hi", twice']);
  });

  it("reads its own export back as written, apostrophes included", async () => {
    const sheet = { headers: ["ID", "Expense Type Description"], rows: [["7", "'=notes"], ["8", "=cmd"]] };
    const rows = await readTransferFile(new File([toCsv(sheet)], "types.csv"));
    expect(rows.map((r) => r.cells)).toEqual([sheet.headers, ...sheet.rows]);
  });

  it("flags a row with fewer values than the header, but not one ending in an empty value", async () => {
    const csv = "ID,Status,Expense Type Description\n7,inactive\n8,inactive,\n\n9,active,x\n";
    const rows = await readTransferFile(new File([csv], "types.csv"));
    expect(rows.map((r) => [r.line, Boolean(r.short)])).toEqual([
      [1, false],
      [2, true],
      [3, false],
      [5, false],
    ]);
  });

  it("refuses an unclosed quote", async () => {
    await expect(readTransferFile(new File(['a,"b\n1,2'], "bad.csv"))).rejects.toThrow(/never closes/);
  });
});

describe("xlsx", () => {
  it("writes text cells that read back as the same text", async () => {
    const blob = await toXlsx(toTransferSheet("expenseTypes", [lucid]), "Expense Types");
    const rows = await readTransferFile(new File([await blob.arrayBuffer()], "types.xlsx"));
    expect(rows[1].cells[0]).toBe("7");
    expect(rows[1].cells[2]).toBe("62001-004");
  });

  it("keeps an apostrophe a person typed, since xlsx text needs no escaping", async () => {
    const blob = await toXlsx({ headers: ["ID", "Expense Type Description"], rows: [["7", "'=notes"]] }, "x");
    const rows = await readTransferFile(new File([await blob.arrayBuffer()], "types.xlsx"));
    expect(rows[1].cells[1]).toBe("'=notes");
  });

  it("reads only populated rows, each with its own row number", async () => {
    const file = await workbookFile((ws) => {
      ws.getCell("A1").value = "ID";
      ws.getCell("A5").value = "7";
      ws.getCell("A90000").value = "8";
    });
    const rows = await readTransferFile(file);
    expect(rows.map((r) => r.line)).toEqual([1, 5, 90000]);
  });

  it("keeps an error cell, alone or as a formula result, apart from a blank one", async () => {
    const file = await workbookFile((ws) => {
      ws.getCell("A1").value = { error: "#N/A" } as ExcelJS.CellErrorValue;
      ws.getCell("B1").value = { formula: "VLOOKUP(1,C:C,1)", result: { error: "#REF!" } } as ExcelJS.CellFormulaValue;
      ws.getCell("C1").value = "";
    });
    const [row] = await readTransferFile(file);
    expect(row.cells[0]).toEqual(new SheetCellError("#N/A"));
    expect(row.cells[1]).toEqual(new SheetCellError("#REF!"));
  });

  it("reads hyperlink, rich-text and formula cells as their text", () => {
    expect(cellText({ text: "a@example.com", hyperlink: "mailto:a@example.com" })).toBe("a@example.com");
    expect(cellText({ richText: [{ text: "Light" }, { text: "house" }] })).toBe("Lighthouse");
    expect(cellText({ formula: "A1", result: 42 })).toBe("42");
    expect(cellText(null)).toBe("");
  });
});

describe("checks before reading", () => {
  it("refuses a file it cannot read", async () => {
    await expect(readTransferFile(new File(["x"], "old.xls"))).rejects.toThrow(/\.xlsx/);
    await expect(readTransferFile(new File(["x"], "notes.pdf"))).rejects.toThrow(MasterDataFileError);
  });
});
