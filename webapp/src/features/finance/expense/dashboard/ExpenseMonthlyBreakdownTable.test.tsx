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

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ExpenseMonthlyBreakdownTable } from "./ExpenseMonthlyBreakdownTable";
import type { ExpenseReportMonthlyItem } from "../expenseTypes";

const COLUMNS = ["Air Ticket", "Accommodation"];

const ITEMS: ExpenseReportMonthlyItem[] = [
  {
    month: "2026-01",
    label: "Jan 2026",
    amounts: [
      { expenseType: "Air Ticket", amount: 300 },
      { expenseType: "Accommodation", amount: 100 },
    ],
    total: 400,
    percentageOfTotal: 40,
  },
  {
    month: "2026-02",
    label: "Feb 2026",
    amounts: [
      { expenseType: "Air Ticket", amount: 500 },
      { expenseType: "Accommodation", amount: 100 },
    ],
    total: 600,
    percentageOfTotal: 60,
  },
];

describe("ExpenseMonthlyBreakdownTable", () => {
  it("puts categories on rows and months across the header", () => {
    render(<ExpenseMonthlyBreakdownTable expenseTypeColumns={COLUMNS} items={ITEMS} currency="USD" />);

    const headers = screen.getAllByRole("columnheader").map((cell) => cell.textContent);
    expect(headers).toEqual(["Category", "Jan 2026", "Feb 2026", "Total", "%"]);
    expect(screen.getByText("Air Ticket")).toBeInTheDocument();
    expect(screen.getByText("Accommodation")).toBeInTheDocument();
  });

  it("shows the totals row at 0% when the period has no value", () => {
    const zero: ExpenseReportMonthlyItem[] = [
      { month: "2026-01", label: "Jan 2026", amounts: [], total: 0, percentageOfTotal: 0 },
    ];
    render(<ExpenseMonthlyBreakdownTable expenseTypeColumns={COLUMNS} items={zero} currency="USD" />);

    expect(screen.queryByText("100%")).not.toBeInTheDocument();
    expect(screen.getAllByText("0%").length).toBeGreaterThan(0);
  });

  it("says so rather than drawing an empty table when the period has no claims", () => {
    render(<ExpenseMonthlyBreakdownTable expenseTypeColumns={COLUMNS} items={[]} currency="USD" />);

    expect(screen.getByText("No claims in this period.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
