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
import type { ImportAction } from "./masterDataTransfer";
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
 */
export async function fetchAllInvoiceAccountMappings(
  token: string,
  filter: InvoiceAccountMappingFilter = {},
): Promise<InvoiceAccountMapping[]> {
  const rows: InvoiceAccountMapping[] = [];
  for (;;) {
    const page = await authedPost<InvoiceAccountMappingPage>(
      financeMasterDataServiceUrls.searchInvoiceAccountMappings,
      token,
      { ...filter, limit: MAPPING_EXPORT_PAGE, offset: rows.length },
    );
    const got = page?.mappings ?? [];
    rows.push(...got);
    // A short page is the last one, whatever the total says — which also
    // stops this looping if the table changes size while it is being read.
    if (got.length < MAPPING_EXPORT_PAGE || rows.length >= (page?.totalCount ?? 0)) return rows;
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
}

/**
 * Writes the planned creates and updates, one request at a time.
 *
 * In file order and one at a time rather than in parallel: the backend audits
 * each write, and a run of a few hundred rows should read in that trail in
 * the order the sheet listed them. A refusal is recorded and the run carries
 * on, so one bad row does not strand the ones after it half-imported. The
 * caches are dropped once at the end, not once per row.
 */
export function useRunImport(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  const invalidate = useInvalidateTab(tab);
  return useCallback(
    async (
      actions: ImportAction[],
      onProgress: (done: number, total: number) => void,
    ): Promise<ImportOutcome> => {
      const writes = actions.filter((a) => a.kind === "create" || a.kind === "update");
      const outcome: ImportOutcome = { created: 0, updated: 0, failures: [] };
      try {
        for (let i = 0; i < writes.length; i++) {
          const action = writes[i];
          onProgress(i, writes.length);
          try {
            // Fetched per request: a long run can outlive one access token.
            const token = await getAccessToken();
            if (action.kind === "create") {
              await authedPost(
                financeMasterDataServiceUrls.collection(MASTER_DATA_ENDPOINTS[tab]),
                token,
                action.payload,
              );
              outcome.created++;
            } else if (action.kind === "update") {
              await authedPatch(
                financeMasterDataServiceUrls.item(MASTER_DATA_ENDPOINTS[tab], action.id),
                token,
                action.patch,
              );
              outcome.updated++;
            }
          } catch (error) {
            const generic =
              action.kind === "update"
                ? describeUpdateError(error, action.patch)
                : MASTER_DATA_SNACK.error.adding;
            outcome.failures.push({
              line: action.line,
              label: action.label,
              message: backendReason(error) ?? generic,
            });
          }
        }
        onProgress(writes.length, writes.length);
      } finally {
        if (outcome.created + outcome.updated > 0) await invalidate();
      }
      return outcome;
    },
    [getAccessToken, invalidate, tab],
  );
}
