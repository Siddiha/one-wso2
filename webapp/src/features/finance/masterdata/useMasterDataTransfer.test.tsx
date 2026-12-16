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
 * Running an import against the backend, and reading a paged table whole.
 * The requests are stood in for; the order, the bookkeeping and the stop are
 * the real code.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ImportAction } from "./masterDataImportPlan";
import { MASTER_DATA_SNACK } from "./masterDataUiText";

const authedPost = vi.fn();
const createRecord = vi.fn();
const updateRecord = vi.fn();
const invalidate = vi.fn();

vi.mock("@api/http", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@api/http")>()),
  authedPost: (...args: unknown[]) => authedPost(...args),
}));
const getToken = vi.fn();
vi.mock("@hooks/useAccessToken", () => ({ useAccessToken: () => getToken }));
vi.mock("./useMasterDataMutations", () => ({
  createMasterDataRecord: (...args: unknown[]) => createRecord(...args),
  updateMasterDataRecord: (...args: unknown[]) => updateRecord(...args),
  useInvalidateTab: () => invalidate,
  describeUpdateError: () => "Error updating data.",
}));

const { fetchAllInvoiceAccountMappings, useRunImport } = await import("./useMasterDataTransfer");
const { HttpError } = await import("@api/http");

/** A planned create on the given line. */
const create = (line: number): ImportAction => ({
  kind: "create",
  line,
  label: `new ${line}`,
  payload: { expenseType: `T${line}` } as never,
  warnings: [],
});

/** A planned update of record `id` on the given line. */
const update = (line: number, id: number): ImportAction => ({
  kind: "update",
  line,
  label: `upd ${line}`,
  id,
  patch: { status: "inactive" } as never,
  fields: ["Status"],
});

/** A row the plan refused. */
const invalid = (line: number): ImportAction => ({ kind: "invalid", line, label: "bad", errors: ["x"] });

/** The import runner, as a page would get it. */
const runner = () => renderHook(() => useRunImport("expenseTypes")).result.current;

/** Lets pending promise callbacks run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("useRunImport", () => {
  beforeEach(() => {
    createRecord.mockReset().mockResolvedValue(undefined);
    updateRecord.mockReset().mockResolvedValue(undefined);
    invalidate.mockReset().mockReturnValue(new Promise(() => {}));
    getToken.mockReset().mockResolvedValue("token");
  });

  it("writes in file order, skips invalid rows, and carries on past a refusal", async () => {
    const calls: string[] = [];
    updateRecord.mockImplementation(async (_tab: string, _token: string, id: number) => {
      calls.push(`update ${id}`);
    });
    createRecord.mockImplementation(async (_tab: string, _token: string, body: { expenseType: string }) => {
      calls.push(`create ${body.expenseType}`);
      if (body.expenseType === "T3") throw new HttpError("/expense-types", 400, "");
    });
    const progress = vi.fn();

    const outcome = await runner()([update(2, 7), create(3), invalid(4), create(5)], {
      onProgress: progress,
      signal: new AbortController().signal,
    });

    expect(calls).toEqual(["update 7", "create T3", "create T5"]);
    expect(outcome).toMatchObject({ created: 1, updated: 1, notRun: 0 });
    expect(outcome.failures).toEqual([{ line: 3, label: "new 3", message: MASTER_DATA_SNACK.error.adding }]);
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    // Started, not awaited — the outcome came back although this never settles.
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("stops without waiting on a write that never answers, and does not send it again", async () => {
    createRecord.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const outcome = await runner()([update(2, 7), create(3), create(4)], {
      onProgress: (done) => {
        if (done === 1) setTimeout(() => controller.abort(), 0);
      },
      signal: controller.signal,
    });

    expect(outcome).toMatchObject({ updated: 1, created: 0, unconfirmed: { line: 3 }, notRun: 1 });
    expect(createRecord).toHaveBeenCalledTimes(1);
  });

  it("refreshes the table at Stop, and again when the write left behind is saved after all", async () => {
    let save: () => void = () => {};
    createRecord.mockReturnValue(new Promise<void>((resolve) => (save = resolve)));
    const controller = new AbortController();
    const outcome = await runner()([create(2)], {
      onProgress: () => setTimeout(() => controller.abort(), 0),
      signal: controller.signal,
    });
    expect(outcome.unconfirmed).toEqual({ line: 2, label: "new 2" });
    expect(invalidate).toHaveBeenCalledTimes(1);

    save();
    await flush();
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("does not send a row stopped while its token was still being fetched", async () => {
    let giveToken: (t: string) => void = () => {};
    getToken.mockReturnValueOnce(new Promise<string>((resolve) => (giveToken = resolve)));
    const controller = new AbortController();
    const outcome = await runner()([create(2), create(3)], {
      onProgress: () => setTimeout(() => controller.abort(), 0),
      signal: controller.signal,
    });

    expect(outcome).toMatchObject({ created: 0, notRun: 2 });
    expect(outcome.unconfirmed).toBeUndefined();
    giveToken("token");
    await flush();
    expect(createRecord).not.toHaveBeenCalled();
  });

  it("reports a write with no answer as one to check, and a refusal as refused", async () => {
    createRecord
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new HttpError("/x", 504, ""))
      .mockRejectedValueOnce(new HttpError("/x", 400, ""));

    const outcome = await runner()([create(2), create(3), create(4)], {
      onProgress: vi.fn(),
      signal: new AbortController().signal,
    });

    expect(outcome.uncertain.map((f) => f.line)).toEqual([2, 3]);
    expect(outcome.failures.map((f) => f.line)).toEqual([4]);
    // Either uncertain row may be saved, so the table is refreshed.
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("invalidates nothing when nothing was written", async () => {
    await runner()([invalid(2)], { onProgress: vi.fn(), signal: new AbortController().signal });
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe("fetchAllInvoiceAccountMappings", () => {
  /** `n` mappings with ids from `start`. */
  const page = (n: number, start: number) => Array.from({ length: n }, (_, i) => ({ id: start + i }));

  beforeEach(() => authedPost.mockReset());

  it("reads every page, keeping the filter and replacing the paging", async () => {
    authedPost
      .mockResolvedValueOnce({ mappings: page(500, 0), totalCount: 501 })
      .mockResolvedValueOnce({ mappings: page(1, 500), totalCount: 501 });

    const rows = await fetchAllInvoiceAccountMappings("token", { status: ["active"], limit: 25, offset: 50 });

    expect(rows).toHaveLength(501);
    expect(authedPost.mock.calls.map((c) => c[2])).toEqual([
      { status: ["active"], limit: 500, offset: 0 },
      { status: ["active"], limit: 500, offset: 500 },
    ]);
  });

  it("fails rather than return part of the table when a page goes missing", async () => {
    authedPost.mockResolvedValueOnce({ mappings: page(500, 0), totalCount: 501 }).mockResolvedValueOnce(null);
    await expect(fetchAllInvoiceAccountMappings("token")).rejects.toThrow(/500 of 501/);
  });

  it("reads an empty table as empty", async () => {
    authedPost.mockResolvedValueOnce({ mappings: [], totalCount: 0 });
    expect(await fetchAllInvoiceAccountMappings("token")).toEqual([]);
  });
});
