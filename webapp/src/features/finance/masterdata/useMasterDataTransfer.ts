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
import { serverMessage } from "@api/errors";
import { authedGet, authedPost, HttpError } from "@api/http";
import { useAccessToken } from "@hooks/useAccessToken";
import { financeMasterDataServiceUrls } from "@config/apiConfig";
import type { ImportAction } from "./masterDataImportPlan";
import { MASTER_DATA_SNACK } from "./masterDataUiText";
import {
  createMasterDataRecord,
  describeUpdateError,
  updateMasterDataRecord,
  useInvalidateTab,
} from "./useMasterDataMutations";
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
const MAPPING_PAGE_LIMIT = 500;

/** The longest server message shown against a refused row; longer ones fall back to our own. */
const MAX_SERVER_MESSAGE_CHARS = 200;

/**
 * Every invoice account mapping a filter matches, across all its pages.
 *
 * The screen only ever holds one page, so an export or an import that read
 * the rows on screen would quietly miss the rest of the table.
 *
 * @throws Error when a page comes back short before the reported total is read.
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
      { ...filter, limit: MAPPING_PAGE_LIMIT, offset: rows.length },
    );
    total ??= page?.totalCount ?? 0;
    const pageRows = page?.mappings ?? [];
    rows.push(...pageRows);
    if (rows.length >= total) return rows;
    if (!page || pageRows.length < MAPPING_PAGE_LIMIT) {
      throw new Error(`Read ${rows.length} of ${total} invoice account mappings before a page came back short.`);
    }
  }
}

/** The whole expense-type catalogue: an empty filter is no WHERE clause at all. */
async function fetchAllExpenseTypes(token: string): Promise<ExpenseType[]> {
  return (await authedPost<ExpenseType[]>(financeMasterDataServiceUrls.searchExpenseTypes, token, {})) ?? [];
}

/**
 * A function that reads every record on a tab fresh, for an import to compare
 * its rows with — the expense types on screen may be filtered and the
 * mappings are one page.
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

/** One row that the backend refused, and why. */
export interface ImportFailure {
  /** The row's line number in the file. */
  line: number;
  /** What a person calls the record. */
  label: string;
  /** Why it was refused. */
  message: string;
}

/** What came of running an import. */
export interface ImportOutcome {
  /** Records added. */
  created: number;
  /** Records updated. */
  updated: number;
  /** Rows the backend answered with a refusal, so not saved. */
  failures: ImportFailure[];
  /**
   * Rows whose request got no usable answer — the connection failed, or a
   * gateway gave up waiting. The backend may have saved them, so they are
   * reported for the reader to check rather than as refused or written again.
   */
  uncertain: ImportFailure[];
  /**
   * The row whose write was still waiting for an answer when the run was
   * stopped. It may or may not have been saved, so it is reported for the
   * reader to check rather than written again.
   */
  unconfirmed?: { line: number; label: string };
  /** Rows not attempted because the run was stopped first. */
  notRun: number;
}

/** The two kinds of action an import writes. */
type WriteAction = Extract<ImportAction, { kind: "create" | "update" }>;

/** Settles when `signal` aborts; never, while it does not. */
function whenAborted(signal: AbortSignal): Promise<"stopped"> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve("stopped");
    else signal.addEventListener("abort", () => resolve("stopped"), { once: true });
  });
}

/** Gateway answers that say the backend was not heard from, not that it refused. */
const NO_BACKEND_ANSWER_STATUSES = new Set([502, 504]);

/** Whether a failed write may still have been saved: it never got the backend's own answer. */
function isOutcomeUnknown(error: unknown): boolean {
  return !(error instanceof HttpError) || NO_BACKEND_ANSWER_STATUSES.has(error.status);
}

/** Why a write failed, in the server's words when it gave short ones. */
function failureMessage(action: WriteAction, error: unknown): string {
  const fromServer = serverMessage(error);
  if (fromServer && fromServer.length <= MAX_SERVER_MESSAGE_CHARS) return fromServer;
  return action.kind === "update" ? describeUpdateError(error, action.patch) : MASTER_DATA_SNACK.error.adding;
}

/**
 * A function that writes the planned creates and updates, one request at a
 * time, in file order.
 *
 * One at a time so the backend's audit trail reads in the order the sheet
 * listed them. A refusal is recorded and the run carries on.
 *
 * A write that got no usable answer is reported as uncertain rather than
 * refused, since the backend may have saved it.
 *
 * `signal` stops the run. A write still in flight is not awaited — the server
 * may hold it open indefinitely — and is not retried, since it may already
 * have been saved; it is reported as unconfirmed, and the caches are dropped
 * again if it later succeeds. The caches are dropped without waiting for the
 * reload, so the outcome is never held up by a slow list request.
 */
export function useRunImport(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  const invalidate = useInvalidateTab(tab);
  return useCallback(
    async (
      actions: ImportAction[],
      { onProgress, signal }: { onProgress: (done: number, total: number) => void; signal: AbortSignal },
    ): Promise<ImportOutcome> => {
      const writes = actions.filter((a): a is WriteAction => a.kind === "create" || a.kind === "update");
      const outcome: ImportOutcome = { created: 0, updated: 0, failures: [], uncertain: [], notRun: 0 };
      const stopSignalled = whenAborted(signal);
      /** Whether the row in flight has had its request sent, so Stop can tell sent from unsent. */
      let requestSent = false;
      /**
       * Sends one row's request, with a token fetched per row: a long run can
       * outlive one. Stop is checked again once the token arrives, so a row
       * stopped while waiting for it is never sent.
       */
      const sendRow = async (action: WriteAction): Promise<"saved" | "notSent"> => {
        requestSent = false;
        const token = await getAccessToken();
        if (signal.aborted) return "notSent";
        requestSent = true;
        if (action.kind === "create") await createMasterDataRecord(tab, token, action.payload);
        else await updateMasterDataRecord(tab, token, action.id, action.patch);
        return "saved";
      };

      for (let i = 0; i < writes.length; i++) {
        const action = writes[i];
        if (signal.aborted) {
          outcome.notRun = writes.length - i;
          break;
        }
        onProgress(i, writes.length);
        const inFlight = sendRow(action);
        try {
          const result = await Promise.race([inFlight, stopSignalled]);
          if (result !== "saved") {
            if (requestSent) {
              outcome.unconfirmed = { line: action.line, label: action.label };
              outcome.notRun = writes.length - i - 1;
              // If the server does save it after all, show it.
              inFlight.then((r) => r === "saved" && void invalidate()).catch(() => {});
            } else {
              outcome.notRun = writes.length - i;
            }
            break;
          }
          if (action.kind === "create") outcome.created++;
          else outcome.updated++;
        } catch (error) {
          const failure = { line: action.line, label: action.label, message: failureMessage(action, error) };
          if (isOutcomeUnknown(error)) outcome.uncertain.push(failure);
          else outcome.failures.push(failure);
        }
      }
      onProgress(writes.length - outcome.notRun, writes.length);
      // An unconfirmed or uncertain row may already be saved, so it refreshes the table too.
      if (outcome.created + outcome.updated > 0 || outcome.unconfirmed || outcome.uncertain.length > 0) {
        void invalidate();
      }
      return outcome;
    },
    [getAccessToken, invalidate, tab],
  );
}
