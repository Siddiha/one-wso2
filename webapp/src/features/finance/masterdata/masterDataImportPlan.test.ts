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

import { describe, expect, it } from "vitest";
import { missingLookups, planImport, type ImportAction, type ImportLookups } from "./masterDataImportPlan";
import { toTransferSheet } from "./masterDataTransferColumns";
import { MasterDataFileError, SheetCellError, type SheetCell, type SheetRow } from "./masterDataTransferFile";
import type {
  CreditCard,
  ExpenseType,
  ExpenseTypeAutoComplete,
  GlCode,
  InvoiceAccountMapping,
  InvoiceCostType,
  MasterDataRow,
  MasterDataTab,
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
  expenseTypeDescription: "Diagrams",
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

/** A grid as the reader hands it over: blank rows dropped, row numbers kept. */
function rows(grid: SheetCell[][]): SheetRow[] {
  return grid
    .map((cells, i) => ({ line: i + 1, cells }))
    .filter((r) => r.cells.some((c) => c instanceof SheetCellError || c !== ""));
}

/** The export of `records`, read back. */
function exported(tab: MasterDataTab, records: MasterDataRow[]): string[][] {
  const sheet = toTransferSheet(tab, records);
  return [sheet.headers, ...sheet.rows];
}

const plan = (tab: MasterDataTab, grid: SheetCell[][], lookups: ImportLookups) =>
  planImport(tab, rows(grid), lookups);

const errorsOn = (actions: ImportAction[], line: number) =>
  (actions.find((a) => a.line === line) as { errors: string[] }).errors.join(" ");

describe("planImport — expense types", () => {
  it("finds nothing to do in an untouched export", () => {
    const result = plan("expenseTypes", exported("expenseTypes", [lucid]), expenseLookups());
    expect(result.counts).toEqual({ create: 0, update: 0, unchanged: 1, invalid: 0 });
  });

  it("patches only the fields that changed, resolving names to ids", () => {
    const grid = exported("expenseTypes", [lucid]);
    const h = grid[0];
    grid[1][h.indexOf("GL Code")] = "61033-003";
    grid[1][h.indexOf("Status")] = "INACTIVE";
    const [action] = plan("expenseTypes", grid, expenseLookups()).actions;
    expect(action).toMatchObject({
      kind: "update",
      id: 7,
      line: 2,
      patch: { glCodeId: 12, status: "inactive" },
      fields: ["GL Code", "Status"],
    });
  });

  it("compares lists as sets and reads semicolons as separators", () => {
    const grid = exported("expenseTypes", [lucid]);
    grid[1][grid[0].indexOf("Engagement Codes")] = "RND-GEN; SAL-GEN";
    expect(plan("expenseTypes", grid, expenseLookups()).counts.unchanged).toBe(1);
  });

  it("leaves a field alone when its column is not in the file", () => {
    const result = plan("expenseTypes", [["ID", "Status"], ["7", "inactive"]], expenseLookups());
    expect(result.actions[0]).toMatchObject({ kind: "update", patch: { status: "inactive" } });
    expect(Object.keys((result.actions[0] as { patch: object }).patch)).toEqual(["status"]);
  });

  it("clears a field whose cell is blank", () => {
    const grid = [["ID", "Expense Type Description"], ["7", ""]];
    const [action] = plan("expenseTypes", grid, expenseLookups()).actions;
    expect(action).toMatchObject({ kind: "update", patch: { expenseTypeDescription: "" } });
  });

  it("refuses a row whose cell holds a spreadsheet error, rather than clearing the field", () => {
    const grid: SheetCell[][] = [["ID", "Expense Type Description"], ["7", new SheetCellError("#N/A")]];
    const result = plan("expenseTypes", grid, expenseLookups());
    expect(result.actions[0].kind).toBe("invalid");
    expect(errorsOn(result.actions, 2)).toMatch(/#N\/A in cell B2/);
  });

  it("refuses a row with too few or too many values rather than guessing its columns", () => {
    const result = planImport(
      "expenseTypes",
      [
        { line: 1, cells: ["ID", "Status", "Expense Type Description"] },
        { line: 2, cells: ["7", "inactive"], widthMismatch: "short" },
        { line: 3, cells: ["7", "inactive", "Travel", " meals"], widthMismatch: "long" },
      ],
      expenseLookups(),
    );
    expect(result.counts.invalid).toBe(2);
    expect(errorsOn(result.actions, 2)).toMatch(/fewer values than the header/);
    expect(errorsOn(result.actions, 3)).toMatch(/needs quotes/);
  });

  it("adds a row without an ID, created active with no status sent", () => {
    const grid = [
      ["Expense Category", "GL Code", "Expense Type", "Engagement Codes", "Status"],
      ["travel", "61033-003", "Taxi", "SAL-GEN", "active"],
    ];
    const [action] = plan("expenseTypes", grid, expenseLookups()).actions;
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
    const { actions, counts } = plan("expenseTypes", grid, expenseLookups());
    expect(counts.invalid).toBe(4);
    expect(errorsOn(actions, 2)).toMatch(/No record with ID "99"/);
    expect(errorsOn(actions, 3)).toMatch(/Expense category "Nope" is not one on file/);
    expect(errorsOn(actions, 4)).toMatch(/Expense Type is required/);
    expect(errorsOn(actions, 5)).toMatch(/always added as active/);
  });

  it("refuses an ID too large to be held exactly, instead of rounding it onto another record", () => {
    const rounded = { ...lucid, id: 9007199254740992 };
    const grid = [["ID", "Status"], ["9007199254740993", "inactive"]];
    const result = plan("expenseTypes", grid, expenseLookups([rounded]));
    expect(result.actions[0].kind).toBe("invalid");
  });

  it("refuses the same ID twice", () => {
    const { actions } = plan("expenseTypes", [["ID", "Status"], ["7", "inactive"], ["7", "active"]], expenseLookups());
    expect(actions[1]).toMatchObject({ kind: "invalid", line: 3 });
  });

  it("keeps the actions in file order, whatever their kind", () => {
    const grid = [
      ["ID", "Expense Category", "GL Code", "Expense Type", "Engagement Codes", "Status"],
      ["7", "CC-Infra", "62001-004", "Lucidchart", "SAL-GEN", "inactive"],
      ["", "Travel", "61033-003", "Taxi", "SAL-GEN", ""],
      ["", "Nope", "61033-003", "Bus", "SAL-GEN", ""],
    ];
    const { actions } = plan("expenseTypes", grid, expenseLookups());
    expect(actions.map((a) => [a.line, a.kind])).toEqual([
      [2, "update"],
      [3, "create"],
      [4, "invalid"],
    ]);
  });

  it("warns when a new row looks like a record already on file", () => {
    const grid = exported("expenseTypes", [lucid]);
    grid[1][0] = "";
    const [action] = plan("expenseTypes", grid, expenseLookups()).actions;
    expect(action.kind).toBe("create");
    expect((action as { warnings: string[] }).warnings[0]).toMatch(/ID 7/);
  });

  it("keeps a GL code that is no longer in the active list when it was not changed", () => {
    const retired = { ...autoComplete, glCodeIds: [] };
    const grid = exported("expenseTypes", [lucid]);
    const result = plan("expenseTypes", grid, { existing: [lucid], autoComplete: retired });
    expect(result.counts.unchanged).toBe(1);
  });

  it("matches headers regardless of case and punctuation, and keeps the sheet's row numbers", () => {
    const [action] = plan("expenseTypes", [[], ["id", "STATUS"], [], ["7", "inactive"]], expenseLookups()).actions;
    expect(action).toMatchObject({ kind: "update", line: 4 });
  });
});

describe("planImport — the file as a whole", () => {
  it("refuses a heading that is not one of this table's columns", () => {
    // An Expense Types export opened on the mappings tab: ID and GL Code would
    // still match, and quietly rewrite unrelated mappings.
    const grid = exported("expenseTypes", [lucid]);
    expect(() => plan("invoiceAccountMappings", grid, { existing: [] })).toThrow(
      /not part of Invoice Account Mappings: Expense Category/,
    );
    expect(() => plan("expenseTypes", [["ID", "Engagement Code Suffix"], ["7", "X"]], expenseLookups())).toThrow(
      /Engagement Code Suffix/,
    );
  });

  it("refuses a file with only an ID column, or with headers and no rows", () => {
    expect(() => plan("expenseTypes", [["ID"], ["7"]], expenseLookups())).toThrow(MasterDataFileError);
    expect(() => plan("expenseTypes", [["ID", "Status"]], expenseLookups())).toThrow(/no rows/);
  });
});

describe("planImport — other tabs", () => {
  const glCodes: GlCode[] = [
    { id: 12, internalId: 351, glCode: "61033-003", glAccountName: "Travel - Air Ticket", costCenter: "Engineering" },
  ];
  const costTypes: InvoiceCostType[] = [{ id: 1, name: "Air Ticket" }];

  it("refuses a tax ID that is not a safe positive whole number", () => {
    const grid = [["Subsidiary Legal Name", "Subsidiary Code", "Tax ID", "Tax Code", "Country"],
      ["WSO2 X", "X1", "99999999999999999999", "LK", "Sri Lanka"]];
    const result = plan("subsidiaries", grid, { existing: [], countries: { "Sri Lanka": "LKR" } });
    expect(errorsOn(result.actions, 2)).toMatch(/Tax ID must be a positive whole number/);
  });

  it("fills a mapping's account fields from its GL code, as the form does", () => {
    const grid = [
      ["GL Code", "Cost Type", "Engagement Codes", "Engagement Code Suffixes"],
      ["61033-003", "air ticket", "", "RND-CON"],
    ];
    const [action] = plan("invoiceAccountMappings", grid, { existing: [], glCodes, costTypes }).actions;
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

  it("checks engagement code characters on mappings, as the mapping form does, and not on expense types", () => {
    const mappingGrid = [
      ["GL Code", "Cost Type", "Engagement Codes"],
      ["61033-003", "Air Ticket", "RND GEN"],
    ];
    const mapping = plan("invoiceAccountMappings", mappingGrid, { existing: [], glCodes, costTypes });
    expect(errorsOn(mapping.actions, 2)).toMatch(/Cannot be saved as typed: RND GEN/);

    const typeGrid = [["ID", "Engagement Codes"], ["7", "SAL GEN"]];
    const [action] = plan("expenseTypes", typeGrid, expenseLookups()).actions;
    expect(action.kind).toBe("update");
  });

  it("lets a legacy mapping with blank account fields be retired, but not a new mapping be added without them", () => {
    const legacy: InvoiceAccountMapping = {
      id: 15,
      internalId: "",
      accountNumber: "70000-001",
      accountClassification: "",
      engagementCodes: ["RND-GEN-INT"],
      engagementCodeSuffixes: [],
      invCostTypeId: 1,
      costType: "Air Ticket",
      department: null,
      status: "active",
    };
    const retire = plan("invoiceAccountMappings", [["ID", "Status"], ["15", "inactive"]], {
      existing: [legacy],
      glCodes,
      costTypes,
    });
    expect(retire.actions[0]).toMatchObject({ kind: "update", patch: { status: "inactive" } });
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
    const result = plan("invoiceAccountMappings", exported("invoiceAccountMappings", [mapping]), {
      existing: [mapping],
      glCodes,
      costTypes,
    });
    expect(result.counts.unchanged).toBe(1);
  });

  describe("credit cards", () => {
    const card: CreditCard = {
      id: 3,
      ccNumber: "1234-5678",
      ccProviderCode: "SVB",
      comment: null,
      employeeEmail: "a@example.com",
      leadEmails: ["b@example.com"],
      status: "active",
    };
    const header = ["ID", "CC Number", "CC Provider Code", "Employee Email", "Lead Emails", "Status"];

    it("checks a card number against its provider and emails against the directory", () => {
      const grid = [
        header,
        ["3", "12345678", "svb", "A@example.com", "b@example.com", ""],
        ["", "123-45678", "amex", "c@example.com", "B@EXAMPLE.COM, d@example.com", ""],
      ];
      const { actions } = plan("creditCards", grid, {
        existing: [card],
        employeeEmails: ["a@example.com", "b@example.com", "c@example.com"],
      });
      expect(errorsOn(actions, 2)).toMatch(/1234-5678 for SVB/);
      expect(errorsOn(actions, 3)).toMatch(/not on file: d@example.com/);
    });

    it("accepts no new address without the directory, but still allows an unchanged one", () => {
      const grid = [
        header,
        ["3", "1234-5678", "SVB", "a@example.com", "b@example.com", "inactive"],
        ["3", "1234-5678", "SVB", "z@example.com", "b@example.com", ""],
      ];
      const { actions } = plan("creditCards", [grid[0], grid[1]], { existing: [card] });
      expect(actions[0]).toMatchObject({ kind: "update", patch: { status: "inactive" } });
      const changed = plan("creditCards", [grid[0], grid[2]], { existing: [card] });
      expect(errorsOn(changed.actions, 2)).toMatch(/"z@example.com" is not an employee on file/);
    });
  });

  it("names the option lists an import still has to wait for", () => {
    expect(missingLookups("invoiceAccountMappings", { glCodes })).toEqual(["cost types"]);
    expect(missingLookups("creditCards", {})).toEqual(["employee emails"]);
    expect(missingLookups("subsidiaries", {})).toEqual(["countries"]);
  });
});
