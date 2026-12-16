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

import { useCallback } from "react";
import { authedGet, authedPatch, authedPost, HttpError } from "@api/http";
import { useAccessToken } from "@hooks/useAccessToken";
import { financeMasterDataServiceUrls } from "@config/apiConfig";
import type { ImportAction } from "./masterDataImportPlan";
import { MASTER_DATA_SNACK } from "./masterDataUiText";
import { describeUpdateError, useInvalidateTab } from "./useMasterDataMutations";
import {
  MASTER_DATA_ENDPOINTS,
  type ExpenseType,
  type InvoiceAccountMapping,
  type InvoiceAccountMappingFilter,
  type InvoiceAccountMappingPage,
  type MasterDataRow,
  type MasterDataTab,
} from "./masterDataTypes";

/** The largest page `invoice-account-mappings/search` will return. */
const MAPPING_EXPORT_PAGE = 500;

/**
 * Every invoice account mapping a filter matches, across all its pages.
 *
 * The screen only ever holds one page, so an export or an import that read
 * the rows on screen would quietly miss the rest of the table.
 *
 * @throws Error when a page goes missing before the reported total is read.
 *   A partial table returned as a whole one would drop rows from an export
 *   and make an import report real IDs as "no such record".
 */
export async function fetchAllInvoiceAccountMappings(
  token: string,
  filter: InvoiceAccountMappingFilter = {},
): Promise<InvoiceAccountMapping[]> {
  const rows: InvoiceAccountMapping[] = [];
  let total: number | undefined;
  for (;;) {
    const page = await authedPost<InvoiceAccountMappingPage>(
      financeMasterDataServiceUrls.searchInvoiceAccountMappings,
      token,
      { ...filter, limit: MAPPING_EXPORT_PAGE, offset: rows.length },
    );
    total ??= page?.totalCount ?? 0;
    const got = page?.mappings ?? [];
    rows.push(...got);
    if (rows.length >= total) return rows;
    if (!page || got.length < MAPPING_EXPORT_PAGE) {
      throw new Error(`Read ${rows.length} of ${total} invoice account mappings before a page came back short.`);
    }
  }
}

/** The whole expense-type catalogue: an empty filter is no WHERE clause at all. */
async function fetchAllExpenseTypes(token: string): Promise<ExpenseType[]> {
  return (await authedPost<ExpenseType[]>(financeMasterDataServiceUrls.searchExpenseTypes, token, {})) ?? [];
}

/**
 * Every record on a tab, read fresh — what an import compares its rows with.
 *
 * Fresh rather than taken from the screen: the expense types on screen may be
 * filtered and the mappings are one page, and an ID that is not in the
 * comparison set reads as "no such record".
 */
export function useFetchWholeTable(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  return useCallback(async (): Promise<MasterDataRow[]> => {
    const token = await getAccessToken();
    if (tab === "expenseTypes") return fetchAllExpenseTypes(token);
    if (tab === "invoiceAccountMappings") return fetchAllInvoiceAccountMappings(token);
    return (
      (await authedGet<MasterDataRow[]>(
        financeMasterDataServiceUrls.collection(MASTER_DATA_ENDPOINTS[tab]),
        token,
      )) ?? []
    );
  }, [getAccessToken, tab]);
}

/** The reason the backend gave, when it gave a short readable one. */
function backendReason(error: unknown): string | undefined {
  if (!(error instanceof HttpError) || !error.responseBody) return undefined;
  try {
    const body = JSON.parse(error.responseBody) as { message?: unknown };
    if (typeof body.message === "string" && body.message.length <= 200) return body.message;
  } catch {
    // Not JSON — an HTML error page or a stack trace, neither worth showing.
  }
  return undefined;
}

/** One row that the backend refused, and why. */
export interface ImportFailure {
  line: number;
  label: string;
  message: string;
}

/** What came of running an import. */
export interface ImportOutcome {
  created: number;
  updated: number;
  failures: ImportFailure[];
  /**
   * The row whose write was still waiting for an answer when the run was
   * stopped. It may or may not have been saved, so it is reported for the
   * reader to check rather than written again.
   */
  unconfirmed?: { line: number; label: string };
  /** Rows not attempted because the run was stopped first. */
  notRun: number;
}

/** Settles when `signal` aborts; never, while it does not. */
function whenAborted(signal: AbortSignal): Promise<"stopped"> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve("stopped");
    else signal.addEventListener("abort", () => resolve("stopped"), { once: true });
  });
}

/**
 * Writes the planned creates and updates, one request at a time.
 *
 * In file order and one at a time rather than in parallel: the backend audits
 * each write, and a run of a few hundred rows should read in that trail in
 * the order the sheet listed them. A refusal is recorded and the run carries
 * on, so one bad row does not strand the ones after it.
 *
 * `signal` stops the run. A write still in flight is not awaited — the server
 * may hold it open indefinitely — and is not retried, since it may already
 * have been saved; it is reported as unconfirmed instead. The caches are
 * dropped once at the end without waiting for the reload, so the outcome is
 * never held up by a slow list request.
 */
export function useRunImport(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  const invalidate = useInvalidateTab(tab);
  return useCallback(
    async (
      actions: ImportAction[],
      { onProgress, signal }: { onProgress: (done: number, total: number) => void; signal: AbortSignal },
    ): Promise<ImportOutcome> => {
      const writes = actions.filter(
        (a): a is Extract<ImportAction, { kind: "create" | "update" }> =>
          a.kind === "create" || a.kind === "update",
      );
      const outcome: ImportOutcome = { created: 0, updated: 0, failures: [], notRun: 0 };
      const stopped = whenAborted(signal);
      const write = async (action: (typeof writes)[number]) => {
        // Fetched per request: a long run can outlive one access token.
        const token = await getAccessToken();
        if (action.kind === "create") {
          await authedPost(
            financeMasterDataServiceUrls.collection(MASTER_DATA_ENDPOINTS[tab]),
            token,
            action.payload,
          );
        } else {
          await authedPatch(
            financeMasterDataServiceUrls.item(MASTER_DATA_ENDPOINTS[tab], action.id),
            token,
            action.patch,
          );
        }
      };

      for (let i = 0; i < writes.length; i++) {
        const action = writes[i];
        if (signal.aborted) {
          outcome.notRun = writes.length - i;
          break;
        }
        onProgress(i, writes.length);
        try {
          const result = await Promise.race([write(action).then(() => "saved" as const), stopped]);
          if (result === "stopped") {
            outcome.unconfirmed = { line: action.line, label: action.label };
            outcome.notRun = writes.length - i - 1;
            break;
          }
          if (action.kind === "create") outcome.created++;
          else outcome.updated++;
        } catch (error) {
          const generic =
            action.kind === "update" ? describeUpdateError(error, action.patch) : MASTER_DATA_SNACK.error.adding;
          outcome.failures.push({ line: action.line, label: action.label, message: backendReason(error) ?? generic });
        }
      }
      onProgress(writes.length - outcome.notRun, writes.length);
      if (outcome.created + outcome.updated > 0 || outcome.unconfirmed) void invalidate();
      return outcome;
    },
    [getAccessToken, invalidate, tab],
  );
}
