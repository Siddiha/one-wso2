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

/**
 * The import dialog's three steps: choose a file, review what it would do,
 * then do it. The planning itself is covered in masterDataTransfer.test.ts;
 * this is about nothing being written before the reader confirms.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ExpenseType } from "./masterDataTypes";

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
  engagementCodes: ["SAL-GEN"],
  engagementCodeSuffixes: [],
  status: "active",
};

/** What the "file" holds: one retire, one new type, one bad row. */
const grid = [
  ["ID", "Expense Category", "GL Code", "Expense Type", "Engagement Codes", "Status"],
  ["7", "CC-Infra", "62001-004", "Lucidchart", "SAL-GEN", "inactive"],
  ["", "CC-Infra", "62001-004", "Figma", "SAL-GEN", ""],
  ["", "Nope", "62001-004", "Miro", "SAL-GEN", ""],
];

const runImport = vi.fn();

// jsdom's File has no arrayBuffer(), so the read is stood in for; the
// planning it feeds stays real.
vi.mock("./masterDataTransfer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./masterDataTransfer")>()),
  readTransferFile: async () => grid,
}));
vi.mock("./useMasterData", () => ({
  useCountries: () => ({ data: undefined, isError: false }),
}));
vi.mock("./useMasterDataTransfer", () => ({
  useFetchWholeTable: () => async () => [lucid],
  useRunImport: () => runImport,
}));

const { default: MasterDataImportDialog } = await import("./MasterDataImportDialog");
const { NotificationsProvider } = await import("@context/notifications/NotificationsContext");

const autoComplete = {
  expenseCategoryIds: [{ id: 1, label: "CC-Infra" }],
  glCodeIds: [{ id: 11, label: "62001-004" }],
  expenseTypes: [],
  engagementCodes: [],
  engagementCodeSuffixes: [],
};

function show() {
  const onClose = vi.fn();
  render(
    <NotificationsProvider>
      <MasterDataImportDialog tab="expenseTypes" lookups={{ autoComplete }} onClose={onClose} />
    </NotificationsProvider>,
  );
  return { onClose };
}

async function upload() {
  const input = screen.getByLabelText("Choose File") as HTMLInputElement;
  await userEvent.upload(input, new File(["x"], "types.xlsx"));
}

describe("MasterDataImportDialog", () => {
  beforeEach(() => {
    runImport.mockReset();
    runImport.mockResolvedValue({ created: 1, updated: 1, failures: [] });
  });

  it("shows what the file would do and writes nothing until confirmed", async () => {
    show();
    await upload();

    expect(await screen.findByText("1 to add")).toBeInTheDocument();
    expect(screen.getByText("1 to update")).toBeInTheDocument();
    expect(screen.getByText("1 with errors")).toBeInTheDocument();
    expect(screen.getByText(/Expense category "Nope" is not one on file/)).toBeInTheDocument();
    expect(screen.getByText("Changes Status")).toBeInTheDocument();
    expect(runImport).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Import 2 changes" }));

    expect(runImport).toHaveBeenCalledTimes(1);
    const kinds = (runImport.mock.calls[0][0] as { kind: string }[]).map((a) => a.kind).sort();
    expect(kinds).toEqual(["create", "invalid", "update"]);
    // Said in the dialog and again in the snackbar.
    expect(await screen.findAllByText("Import finished: 1 added, 1 updated.")).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("lists the rows the server refused", async () => {
    runImport.mockResolvedValue({
      created: 0,
      updated: 1,
      failures: [{ line: 3, label: "Figma", message: "Duplicate expense type" }],
    });
    show();
    await upload();
    await userEvent.click(await screen.findByRole("button", { name: "Import 2 changes" }));

    expect(await screen.findByText("Duplicate expense type")).toBeInTheDocument();
    expect(screen.getByText(/1 row was refused by the server/)).toBeInTheDocument();
  });

  it("waits for the option lists a file is checked against", () => {
    const onClose = vi.fn();
    render(
      <NotificationsProvider>
        <MasterDataImportDialog tab="expenseTypes" lookups={{}} onClose={onClose} />
      </NotificationsProvider>,
    );
    expect(screen.getByText(/Waiting for expense categories and GL codes/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose File" })).toBeDisabled();
  });
});
