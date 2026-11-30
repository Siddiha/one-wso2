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

import { describe, expect, it, vi } from "vitest";
import { saveBlob } from "@utils/saveFile";
import { buildExpenseReportCsv, downloadExpenseReportCsv } from "./exportExpenseReportCsv";
import {
  ALL_CATEGORIES,
  ALL_EMPLOYEES,
  ALL_ENTITIES,
  ALL_REGIONS,
  ALL_STATUSES,
  type ExpenseDashboardFilterSelection,
} from "./expenseDashboardUtils";

import type { ExpenseClaimsReport } from "../expenseTypes";

/** Nothing narrowed: every filter sits on its "All ..." sentinel. */
const filters = (over: Partial<ExpenseDashboardFilterSelection> = {}): ExpenseDashboardFilterSelection => ({
  period: "All Time",
  entity: ALL_ENTITIES,
  region: ALL_REGIONS,
  category: ALL_CATEGORIES,
  employee: ALL_EMPLOYEES,
  status: ALL_STATUSES,
  startDate: "",
  endDate: "",
  ...over,
});

const report = (over: Partial<ExpenseClaimsReport> = {}): ExpenseClaimsReport => ({
  reportingCurrency: "USD",
  current: { claimCount: 10, totalValue: 1000, averageClaimValue: 100 },
  prior: { claimCount: 8, totalValue: 800, averageClaimValue: 100 },
  claimCountChangePercentage: 25,
  totalValueChangePercentage: 25,
  averageClaimValueChangePercentage: 0,
  statusBreakdown: [{ status: "APPROVED", count: 10, averageDaysPending: 2 }],
  entityBreakdown: [
    {
      businessEntity: "EXAMPLE-LK",
      legalName: "Example Entity Ltd",
      claimCount: 10,
      totalValue: 1000,
      averageClaimValue: 100,
      totalValueChangePercentage: 25,
    },
  ],
  expenseTypeColumns: ["Travel", "Meals"],
  monthlyBreakdown: [
    {
      month: "2026-07",
      label: "Jul 2026",
      amounts: [
        { expenseType: "Travel", amount: 600 },
        { expenseType: "Meals", amount: 400 },
      ],
      total: 1000,
      percentageOfTotal: 100,
    },
  ],
  employeeBreakdown: [
    {
      employeeEmail: "employee@example.com",
      employeeName: "Test Employee",
      claimCount: 10,
      pendingCount: 1,
      claimsPerMonth: 2.5,
      totalValue: 1000,
    },
  ],
  availableSalesRegions: ["APAC"],
  availableEmployees: [{ employeeEmail: "other@example.com", employeeName: "Other Employee" }],
  ...over,
});

vi.mock("@utils/saveFile", () => ({ saveBlob: vi.fn() }));

describe("downloadExpenseReportCsv", () => {
  it("puts the range in the filename for a custom period", () => {
    downloadExpenseReportCsv(
      report(),
      filters({ period: "Custom", startDate: "2026-01-01", endDate: "2026-03-31" }),
      "Monthly",
    );

    expect(saveBlob).toHaveBeenLastCalledWith(
      expect.anything(),
      "expense-claims-monthly-custom-2026-01-01-to-2026-03-31.csv",
    );
  });

  it("names a preset period directly", () => {
    downloadExpenseReportCsv(report(), filters({ period: "Quarterly" }), "Employee");

    expect(saveBlob).toHaveBeenLastCalledWith(expect.anything(), "expense-claims-employee-quarterly.csv");
  });
});

describe("buildExpenseReportCsv", () => {
  it("names the period and currency above the table", () => {
    const csv = buildExpenseReportCsv(report(), filters(), "Employee");

    expect(csv).toContain("Period,All Time");
    expect(csv).toContain("Reporting currency,USD");
  });


  // A file read months later has to say what produced it: the same period
  // with two different filters is otherwise two identical-looking headers.
  it("records each narrowed filter in the header", () => {
    const csv = buildExpenseReportCsv(
      report(),
      filters({
        period: "Quarterly",
        entity: "Example Entity Ltd",
        region: "APAC",
        category: "Travel",
        employee: "employee@example.com",
        status: "APPROVED",
      }),
      "Employee",
    );

    expect(csv).toContain("Period,Quarterly");
    expect(csv).toContain("Business entity,Example Entity Ltd");
    expect(csv).toContain("Sales region,APAC");
    expect(csv).toContain("Category,Travel");
    expect(csv).toContain("Employee,employee@example.com");
    // The filter bar's wording, not the raw enum.
    expect(csv).not.toContain("Status,APPROVED");
    expect(csv).toMatch(/^Status,.+$/m);
  });

  // An unset filter narrows nothing, so writing "Business entity,All entities"
  // would read as a filter that was applied.
  it("leaves an unnarrowed filter out of the header entirely", () => {
    const csv = buildExpenseReportCsv(report(), filters(), "Employee");

    expect(csv).toContain("Period,All Time");
    expect(csv).not.toContain("Business entity");
    expect(csv).not.toContain("Sales region");
    expect(csv).not.toContain("Status,");
    expect(csv).not.toContain(ALL_ENTITIES);
  });

  // "Custom" names no dates on its own, so the row carries the range.
  it("writes the range a custom period stands for", () => {
    const csv = buildExpenseReportCsv(
      report(),
      filters({ period: "Custom", startDate: "2026-01-01", endDate: "2026-03-31" }),
      "Employee",
    );

    expect(csv).toContain("Period,2026-01-01 to 2026-03-31");
  });

  // One tab is one download. Finance asked for the breakdown they are looking
  // at, so a file carrying the other two makes them find the right table in it.
  it("writes the Employee breakdown alone when that tab is on screen", () => {
    const csv = buildExpenseReportCsv(report(), filters(), "Employee");

    expect(csv).toContain("CLAIMS BY EMPLOYEE");
    expect(csv).toContain("Test Employee,employee@example.com,10,1,2.5,1000");
    expect(csv).not.toContain("CLAIMS BY BUSINESS ENTITY");
    expect(csv).not.toContain("MONTHLY BREAKDOWN BY EXPENSE TYPE");
  });

  it("writes the Business Entity breakdown alone when that tab is on screen", () => {
    const csv = buildExpenseReportCsv(report(), filters(), "Business Entity");

    expect(csv).toContain("CLAIMS BY BUSINESS ENTITY");
    expect(csv).toContain("Example Entity Ltd,10,1000,100,25%");
    expect(csv).not.toContain("CLAIMS BY EMPLOYEE");
    expect(csv).not.toContain("MONTHLY BREAKDOWN BY EXPENSE TYPE");
  });

  it("writes the Monthly breakdown alone when that tab is on screen", () => {
    const csv = buildExpenseReportCsv(report(), filters(), "Monthly");

    expect(csv).toContain("MONTHLY BREAKDOWN BY EXPENSE TYPE");
    expect(csv).not.toContain("CLAIMS BY EMPLOYEE");
    expect(csv).not.toContain("CLAIMS BY BUSINESS ENTITY");
  });

  // The same rule for each entity row: an open-ended period has no prior
  // period, so the row's change is absent too and must not print "undefined%".
  it("marks an entity's missing comparison as n/a, not undefined%", () => {
    const base = report();
    const entity = { ...base.entityBreakdown[0], totalValueChangePercentage: undefined };
    const csv = buildExpenseReportCsv(report({ entityBreakdown: [entity] }), filters(), "Business Entity");

    expect(csv).not.toContain("undefined");
    expect(csv).toContain(`${entity.legalName}`);
    expect(csv).toMatch(/,n\/a\n/);
  });

  // A value starting with =, +, - or @ is how a spreadsheet cell becomes a
  // live formula — an employee named "=1+1" must not execute as one.
  it("guards a formula-looking value with a leading quote", () => {
    const csv = buildExpenseReportCsv(
      report({
        employeeBreakdown: [
          {
            employeeEmail: "first@example.com",
            employeeName: "=SUM(A1:A10)",
            claimCount: 1,
            pendingCount: 0,
            claimsPerMonth: 1,
            totalValue: 50,
          },
        ],
      }),
      filters(),
      "Employee",
    );

    expect(csv).toContain("'=SUM(A1:A10)");
  });

  // Negative numbers and generated percentages are ours, not user text, so
  // they must not pick up the formula-guard quote (Excel would show it).
  it("leaves negative numbers and percentages unguarded", () => {
    const csv = buildExpenseReportCsv(
      report({
        employeeBreakdown: [
          {
            employeeEmail: "first@example.com",
            employeeName: "Third Employee",
            claimCount: 1,
            pendingCount: 0,
            claimsPerMonth: -1,
            totalValue: -50,
          },
        ],
      }),
      filters(),
      "Employee",
    );

    expect(csv).toContain("Third Employee,first@example.com,1,0,-1,-50");
    expect(csv).not.toContain("'-");
  });

  // Tab and carriage return can start a formula in spreadsheet software too,
  // and a carriage return inside a cell must not break the row apart.
  it("guards tab- and carriage-return-led values and quotes ones with a line break", () => {
    const csv = buildExpenseReportCsv(
      report({
        employeeBreakdown: [
          {
            employeeEmail: "first@example.com",
            employeeName: "\t=cmd",
            claimCount: 1,
            pendingCount: 0,
            claimsPerMonth: 1,
            totalValue: 50,
          },
          {
            employeeEmail: "second@example.com",
            employeeName: "Line\rBreak",
            claimCount: 1,
            pendingCount: 0,
            claimsPerMonth: 1,
            totalValue: 50,
          },
        ],
      }),
      filters(),
      "Employee",
    );

    expect(csv).toContain("'\t=cmd");
    expect(csv).toContain('"Line\rBreak"');
  });

  // A month missing one of the report's expense-type columns must still leave
  // every category on its own row, rather than shifting a later month's amount
  // into the gap.
  it("leaves a category absent from a month at zero, not shifted", () => {
    const csv = buildExpenseReportCsv(
      report({
        monthlyBreakdown: [
          {
            month: "2026-07",
            label: "Jul 2026",
            // Only "Meals" present — "Travel" is missing from this month.
            amounts: [{ expenseType: "Meals", amount: 400 }],
            total: 400,
            percentageOfTotal: 100,
          },
        ],
      }),
      filters(),
      "Monthly",
    );

    expect(csv).toContain("Travel,0,0,0%");
    expect(csv).toContain("Meals,400,400,100%");
  });

  // Every category reads 0% when the period has no value, so a footer fixed
  // at 100% would be the one percentage in the file that disagrees.
  it("writes the footer at 0% when the period has no value", () => {
    const csv = buildExpenseReportCsv(
      report({
        monthlyBreakdown: [
          {
            month: "2026-07",
            label: "Jul 2026",
            amounts: [
              { expenseType: "Travel", amount: 0 },
              { expenseType: "Meals", amount: 0 },
            ],
            total: 0,
            percentageOfTotal: 0,
          },
        ],
      }),
      filters(),
      "Monthly",
    );

    expect(csv).toContain("Travel,0,0,0%");
    expect(csv).toContain("Total,0,0,0%");
    expect(csv).not.toContain("100%");
  });

  it("writes the breakdown with categories as rows and months as columns", () => {
    const csv = buildExpenseReportCsv(
      report({
        monthlyBreakdown: [
          {
            month: "2026-07",
            label: "Jul 2026",
            amounts: [
              { expenseType: "Travel", amount: 600 },
              { expenseType: "Meals", amount: 400 },
            ],
            total: 1000,
            percentageOfTotal: 50,
          },
          {
            month: "2026-08",
            label: "Aug 2026",
            amounts: [
              { expenseType: "Travel", amount: 150 },
              { expenseType: "Meals", amount: 850 },
            ],
            total: 1000,
            percentageOfTotal: 50,
          },
        ],
      }),
      filters(),
      "Monthly",
    );

    expect(csv).toContain("Category,Jul 2026,Aug 2026,Total (USD),% of Total");
    expect(csv).toContain("Travel,600,150,750,37.5%");
    expect(csv).toContain("Meals,400,850,1250,62.5%");
    // The footer row, so a reader can reconcile either axis against the period.
    expect(csv).toContain("Total,1000,1000,2000,100%");
  });
});
