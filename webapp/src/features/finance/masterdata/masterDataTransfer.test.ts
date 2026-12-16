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
import {
  MasterDataFileError,
  cellText,
  importTemplate,
  missingLookups,
  planImport,
  readTransferFile,
  toCsv,
  toTransferSheet,
  toXlsx,
  type ImportLookups,
} from "./masterDataTransfer";
import type {
  CreditCard,
  ExpenseType,
  ExpenseTypeAutoComplete,
  GlCode,
  InvoiceAccountMapping,
  InvoiceCostType,
} from "./masterDataTypes";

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

const autoComplete: ExpenseTypeAutoComplete = {
  expenseCategoryIds: [
    { id: 1, label: "CC-Infra" },
    { id: 2, label: "Travel" },
  ],
  glCodeIds: [
    { id: 11, label: "62001-004" },
    { id: 12, label: "61033-003" },
  ],
  expenseTypes: [],
  engagementCodes: [],
  engagementCodeSuffixes: [],
};

const expenseLookups = (existing: ExpenseType[] = [lucid]): ImportLookups => ({ existing, autoComplete });

/** The export of `rows`, as the grid an import reads. */
function exported(rows: ExpenseType[]): string[][] {
  const sheet = toTransferSheet("expenseTypes", rows);
  return [sheet.headers, ...sheet.rows];
}

describe("export", () => {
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

  it("quotes CSV cells and defuses values a spreadsheet would run as formulas", () => {
    const csv = toCsv({ headers: ["A", "B"], rows: [["=SUM(1)", 'say "hi", twice']] });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const parsed = Papa.parse<string[]>(csv.slice(1), { skipEmptyLines: true }).data;
    expect(parsed[1]).toEqual(["'=SUM(1)", 'say "hi", twice']);
  });

  it("writes an xlsx whose cells read back as the same text", async () => {
    const blob = await toXlsx(toTransferSheet("expenseTypes", [lucid]), "Expense Types");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await blob.arrayBuffer());
    const ws = wb.worksheets[0];
    expect(cellText(ws.getCell("A2").value)).toBe("7");
    expect(cellText(ws.getCell("C2").value)).toBe("62001-004");
  });

  it("reads its own xlsx export back as a file with nothing to change", async () => {
    const blob = await toXlsx(toTransferSheet("expenseTypes", [lucid]), "Expense Types");
    const file = new File([await blob.arrayBuffer()], "expense-types.xlsx");
    const plan = planImport("expenseTypes", await readTransferFile(file), expenseLookups());
    expect(plan.counts).toEqual({ create: 0, update: 0, unchanged: 1, invalid: 0 });
  });

  it("reads its own CSV export back, formula guard and all", async () => {
    const formulaLike = { ...lucid, expenseTypeDescription: "=cmd" };
    const csv = toCsv(toTransferSheet("expenseTypes", [formulaLike]));
    const file = new File([csv], "expense-types.csv");
    const plan = planImport("expenseTypes", await readTransferFile(file), expenseLookups([formulaLike]));
    expect(plan.counts.unchanged).toBe(1);
  });

  it("refuses a file it cannot read before reading it", async () => {
    await expect(readTransferFile(new File(["x"], "old.xls"))).rejects.toThrow(/\.xlsx/);
    await expect(readTransferFile(new File(["x"], "notes.pdf"))).rejects.toThrow(MasterDataFileError);
    await expect(readTransferFile(new File(['a,"b\n1,2'], "bad.csv"))).rejects.toThrow(/never closes/);
  });

  it("reads hyperlink, rich-text and formula cells as their text", () => {
    expect(cellText({ text: "a@wso2.com", hyperlink: "mailto:a@wso2.com" })).toBe("a@wso2.com");
    expect(cellText({ richText: [{ text: "Light" }, { text: "house" }] })).toBe("Lighthouse");
    expect(cellText({ formula: "A1", result: 42 })).toBe("42");
    expect(cellText(null)).toBe("");
  });
});

describe("planImport — expense types", () => {
  it("finds nothing to do in an untouched export", () => {
    const plan = planImport("expenseTypes", exported([lucid]), expenseLookups());
    expect(plan.counts).toEqual({ create: 0, update: 0, unchanged: 1, invalid: 0 });
  });

  it("patches only the fields that changed, resolving names to ids", () => {
    const grid = exported([lucid]);
    const h = grid[0];
    grid[1][h.indexOf("GL Code")] = "61033-003";
    grid[1][h.indexOf("Status")] = "INACTIVE";
    const [action] = planImport("expenseTypes", grid, expenseLookups()).actions;
    expect(action).toMatchObject({
      kind: "update",
      id: 7,
      line: 2,
      patch: { glCodeId: 12, status: "inactive" },
      fields: ["GL Code", "Status"],
    });
  });

  it("compares lists as sets and reads semicolons as separators", () => {
    const grid = exported([lucid]);
    grid[1][grid[0].indexOf("Engagement Codes")] = "RND-GEN; SAL-GEN";
    expect(planImport("expenseTypes", grid, expenseLookups()).counts.unchanged).toBe(1);
  });

  it("leaves a field alone when its column is not in the file", () => {
    const plan = planImport("expenseTypes", [["ID", "Status"], ["7", "inactive"]], expenseLookups());
    expect(plan.actions[0]).toMatchObject({ kind: "update", patch: { status: "inactive" } });
    expect(Object.keys((plan.actions[0] as { patch: object }).patch)).toEqual(["status"]);
  });

  it("adds a row without an ID, created active with no status sent", () => {
    const grid = [
      ["Expense Category", "GL Code", "Expense Type", "Engagement Codes", "Status"],
      ["travel", "61033-003", "Taxi", "SAL-GEN", "active"],
    ];
    const [action] = planImport("expenseTypes", grid, expenseLookups()).actions;
    expect(action).toMatchObject({
      kind: "create",
      payload: {
        expenseCategoryId: 2,
        glCodeId: 12,
        expenseType: "Taxi",
        expenseTypeDescription: "",
        engagementCodes: ["SAL-GEN"],
        engagementCodeSuffixes: [],
      },
      warnings: [],
    });
    expect("status" in (action as { payload: object }).payload).toBe(false);
  });

  it("says what is wrong with a row, in the sheet's words", () => {
    const grid = [
      ["ID", "Expense Category", "GL Code", "Expense Type", "Engagement Codes", "Status"],
      ["99", "", "", "", "", ""],
      ["", "Nope", "62001-004", "X", "", ""],
      ["", "Travel", "62001-004", "", "SAL GEN", ""],
      ["", "Travel", "62001-004", "Y", "SAL-GEN", "inactive"],
    ];
    const { actions, counts } = planImport("expenseTypes", grid, expenseLookups());
    expect(counts.invalid).toBe(4);
    const errors = (line: number) =>
      (actions.find((a) => a.line === line) as { errors: string[] }).errors.join(" ");
    expect(errors(2)).toMatch(/No record with ID "99"/);
    expect(errors(3)).toMatch(/Expense category "Nope" is not one on file/);
    expect(errors(4)).toMatch(/Expense Type is required/);
    expect(errors(4)).toMatch(/SAL GEN/);
    expect(errors(5)).toMatch(/always added as active/);
  });

  it("refuses the same ID twice", () => {
    const grid = [["ID", "Status"], ["7", "inactive"], ["7", "active"]];
    const { actions } = planImport("expenseTypes", grid, expenseLookups());
    expect(actions[1]).toMatchObject({ kind: "invalid", line: 3 });
  });

  it("warns when a new row looks like a record already on file", () => {
    const grid = exported([lucid]);
    grid[1][0] = "";
    const [action] = planImport("expenseTypes", grid, expenseLookups()).actions;
    expect(action.kind).toBe("create");
    expect((action as { warnings: string[] }).warnings[0]).toMatch(/ID 7/);
  });

  it("keeps a GL code that is no longer in the active list when it was not changed", () => {
    const retired = { ...autoComplete, glCodeIds: [] };
    const plan = planImport("expenseTypes", exported([lucid]), { existing: [lucid], autoComplete: retired });
    expect(plan.counts.unchanged).toBe(1);
  });

  it("refuses a file whose headers belong to no column of the table", () => {
    expect(() => planImport("expenseTypes", [["Foo", "Bar"], ["1", "2"]], expenseLookups())).toThrow(
      MasterDataFileError,
    );
    expect(() => planImport("expenseTypes", [["ID", "Status"]], expenseLookups())).toThrow(/no rows/);
  });

  it("matches headers regardless of case and punctuation, and numbers rows as Excel does", () => {
    const grid = [[], ["id", "STATUS"], [], ["7", "inactive"]];
    const [action] = planImport("expenseTypes", grid, expenseLookups()).actions;
    expect(action).toMatchObject({ kind: "update", line: 4 });
  });
});

describe("planImport — other tabs", () => {
  const glCodes: GlCode[] = [
    { id: 12, internalId: 351, glCode: "61033-003", glAccountName: "Travel - Air Ticket", costCenter: "Engineering" },
  ];
  const costTypes: InvoiceCostType[] = [{ id: 1, name: "Air Ticket" }];

  it("fills a mapping's account fields from its GL code, as the form does", () => {
    const grid = [
      ["GL Code", "Cost Type", "Engagement Codes", "Engagement Code Suffixes"],
      ["61033-003", "air ticket", "", "RND-CON"],
    ];
    const [action] = planImport("invoiceAccountMappings", grid, { existing: [], glCodes, costTypes }).actions;
    expect(action).toMatchObject({
      kind: "create",
      payload: {
        accountNumber: "61033-003",
        accountClassification: "Travel - Air Ticket",
        internalId: "351",
        department: "Engineering",
        invCostTypeId: 1,
        engagementCodeSuffixes: ["RND-CON"],
      },
    });
  });

  it("leaves a mapping's derived account fields alone when its GL code is unchanged", () => {
    const mapping: InvoiceAccountMapping = {
      id: 14,
      internalId: "999",
      accountNumber: "70000-001",
      accountClassification: "Legacy",
      engagementCodes: ["RND-GEN-INT"],
      engagementCodeSuffixes: [],
      invCostTypeId: 1,
      costType: "Air Ticket",
      department: null,
      status: "Active",
    };
    const sheet = toTransferSheet("invoiceAccountMappings", [mapping]);
    const plan = planImport("invoiceAccountMappings", [sheet.headers, ...sheet.rows], {
      existing: [mapping],
      glCodes,
      costTypes,
    });
    expect(plan.counts.unchanged).toBe(1);
  });

  it("checks a card number against its provider and emails against the directory", () => {
    const card: CreditCard = {
      id: 3,
      ccNumber: "1234-5678",
      ccProviderCode: "SVB",
      comment: null,
      employeeEmail: "a@wso2.com",
      leadEmails: ["b@wso2.com"],
      status: "active",
    };
    const grid = [
      ["ID", "CC Number", "CC Provider Code", "Employee Email", "Lead Emails"],
      ["3", "12345678", "svb", "A@wso2.com", "b@wso2.com"],
      ["", "123-45678", "amex", "c@wso2.com", "B@WSO2.COM, d@wso2.com"],
    ];
    const { actions } = planImport("creditCards", grid, {
      existing: [card],
      employeeEmails: ["a@wso2.com", "b@wso2.com", "c@wso2.com"],
    });
    expect((actions[0] as { errors: string[] }).errors.join(" ")).toMatch(/1234-5678 for SVB/);
    expect((actions[1] as { errors: string[] }).errors.join(" ")).toMatch(/not on file: d@wso2.com/);
  });

  it("names the option lists an import still has to wait for", () => {
    expect(missingLookups("invoiceAccountMappings", { glCodes })).toEqual(["cost types"]);
    expect(missingLookups("creditCards", {})).toEqual([]);
    expect(missingLookups("subsidiaries", {})).toEqual(["countries"]);
  });
});
