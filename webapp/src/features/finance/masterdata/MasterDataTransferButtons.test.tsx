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
 * The Export button: which rows it writes, where they go, and what the reader
 * is told when it fails. The CSV builder is real; the browser save is not.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MasterDataRow } from "./masterDataTypes";

const saveBlob = vi.fn();
vi.mock("@utils/saveFile", () => ({ saveBlob: (...args: unknown[]) => saveBlob(...args) }));

const { default: MasterDataTransferButtons } = await import("./MasterDataTransferButtons");
const { NotificationsProvider } = await import("@context/notifications/NotificationsContext");
const { MASTER_DATA_TRANSFER_COPY } = await import("./masterDataUiText");

const department = (id: number, name: string) =>
  ({
    id,
    employeeDepartment: name,
    engagementCode: "ENG-GEN",
    glCodeId: 1,
    glCode: "61000-001",
    glCodeInternalId: 9,
    glAccountName: "Salaries",
    costCenter: null,
  }) as MasterDataRow;

/** Renders the buttons with the given export props. */
function show(props: {
  rows?: MasterDataRow[];
  exportRows?: () => Promise<MasterDataRow[]>;
  exportDisabled?: boolean;
}) {
  render(
    <NotificationsProvider>
      <MasterDataTransferButtons tab="departments" rows={props.rows ?? []} lookups={{}} {...props} />
    </NotificationsProvider>,
  );
}

/** The text of the CSV handed to the browser on the given call. */
async function savedCsv(call = 0): Promise<string> {
  const blob = saveBlob.mock.calls[call][0] as Blob;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

describe("MasterDataTransferButtons — Export", () => {
  beforeEach(() => saveBlob.mockReset());

  it("writes the rows the page holds as a CSV", async () => {
    show({ rows: [department(1, "Engineering")] });
    await userEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(saveBlob.mock.calls[0][1]).toMatch(/^master-data-departments-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await savedCsv();
    expect(csv).toContain("ID,Employee Department,Engagement Code,GL Code");
    expect(csv).toContain("1,Engineering,ENG-GEN,61000-001");
  });

  it("writes every row exportRows reads, rather than the rows on screen", async () => {
    const exportRows = vi.fn().mockResolvedValue([department(1, "Engineering"), department(2, "Finance")]);
    show({ rows: [department(1, "Engineering")], exportRows });
    await userEvent.click(screen.getByRole("button", { name: "Export" }));

    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(exportRows).toHaveBeenCalledTimes(1);
    expect(await savedCsv()).toContain("2,Finance");
  });

  it("says so when the rows cannot be read, and saves nothing", async () => {
    show({ exportRows: vi.fn().mockRejectedValue(new Error("down")) });
    await userEvent.click(screen.getByRole("button", { name: "Export" }));

    expect(await screen.findByText(MASTER_DATA_TRANSFER_COPY.exportFailed)).toBeInTheDocument();
    expect(saveBlob).not.toHaveBeenCalled();
  });

  it("is disabled while the page cannot say which rows it would export", () => {
    show({ exportDisabled: true });
    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Import" })).toBeEnabled();
  });
});
