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

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { authedDelete, authedPatch, authedPost, HttpError } from "@api/http";
import { useAccessToken } from "@hooks/useAccessToken";
import { financeMasterDataServiceUrls } from "@config/apiConfig";
import { MASTER_DATA_SNACK } from "./masterDataUiText";
import {
  MASTER_DATA_ENDPOINTS,
  MASTER_DATA_STATUS,
  type MasterDataPayload,
  type MasterDataTab,
} from "./masterDataTypes";

// Create / update / delete for one tab. All three write the same collection,
// so they invalidate together — an edit that changes a GL code also changes
// what the expense-type filters should offer.
//
// Every success is a bare 200/201 with no body (the backend returns
// `http:OK` / `http:CREATED` constants), which `authedPost` and `authedPatch`
// already read as null rather than trying to parse.

/** Drops every cached query an edit on this tab can make stale. */
export function useInvalidateTab(tab: MasterDataTab) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["finance-master-data", tab] }),
      // The autocomplete lists are built from the same rows, so a new expense
      // type that is not offered by its own filter bar is a stale cache, not
      // a missing record.
      qc.invalidateQueries({ queryKey: ["finance-master-data", "expense-type-autocomplete"] }),
      // Same for the mapping lists, which the backend reads from the whole
      // table rather than from the page on screen — so a new department or
      // engagement code is offered by the filters only once this is dropped.
      // Only from its own tab: no other tab's record can change them.
      ...(tab === "invoiceAccountMappings"
        ? [
            qc.invalidateQueries({
              queryKey: ["finance-master-data", "invoice-account-mapping-autocomplete"],
            }),
          ]
        : []),
    ]);
}

/** POST /{collection} — creates one record on the given tab. */
export async function createMasterDataRecord(
  tab: MasterDataTab,
  token: string,
  payload: MasterDataPayload,
): Promise<void> {
  await authedPost(financeMasterDataServiceUrls.collection(MASTER_DATA_ENDPOINTS[tab]), token, payload);
}

/** PATCH /{collection}/{id} — writes the given fields of one record. */
export async function updateMasterDataRecord(
  tab: MasterDataTab,
  token: string,
  id: number,
  patch: Partial<MasterDataPayload>,
): Promise<void> {
  await authedPatch(financeMasterDataServiceUrls.item(MASTER_DATA_ENDPOINTS[tab], id), token, patch);
}

/** POST /{collection} — creates a new record on the given tab. */
export function useCreateMasterData(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  const invalidate = useInvalidateTab(tab);
  return useMutation<void, Error, MasterDataPayload>({
    mutationFn: async (payload) => createMasterDataRecord(tab, await getAccessToken(), payload),
    onSuccess: () => invalidate(),
  });
}

/**
 * PATCH /{collection}/{id}.
 *
 * The body is only the fields that changed; see `changedFields`.
 */
export function useUpdateMasterData(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  const invalidate = useInvalidateTab(tab);
  return useMutation<void, Error, { id: number; patch: Partial<MasterDataPayload> }>({
    mutationFn: async ({ id, patch }) => updateMasterDataRecord(tab, await getAccessToken(), id, patch),
    onSuccess: () => invalidate(),
  });
}

/** DELETE /{collection}/{id}. */
export function useDeleteMasterData(tab: MasterDataTab) {
  const getAccessToken = useAccessToken();
  const invalidate = useInvalidateTab(tab);
  return useMutation<void, Error, number>({
    mutationFn: async (id) => {
      await authedDelete(
        financeMasterDataServiceUrls.item(MASTER_DATA_ENDPOINTS[tab], id),
        await getAccessToken(),
      );
    },
    onSuccess: () => invalidate(),
  });
}

/**
 * Which sentence a failed delete should say.
 *
 * The backend answers 409 when the record is still referenced by another
 * table, and that is the one delete failure the reader can actually do
 * something about — so it gets its own wording naming the cause.
 */
export function describeDeleteError(error: unknown): string {
  if (error instanceof HttpError && error.status === 409) {
    return MASTER_DATA_SNACK.error.deleteConflict;
  }
  return MASTER_DATA_SNACK.error.deleting;
}

/**
 * Which sentence a failed update should say.
 *
 * A 409 is one of two opposite refusals: retiring a record something still
 * references, or reactivating an expense type whose Gl code is inactive. They
 * need opposite things from the reader, so the patch's own status picks the
 * sentence.
 */
export function describeUpdateError(error: unknown, patch?: Partial<MasterDataPayload>): string {
  if (error instanceof HttpError && error.status === 409) {
    // An edit that never touched status carries none, and the references
    // reading is the one that applies.
    const status = (patch as { status?: string } | undefined)?.status?.toLowerCase();
    return status === MASTER_DATA_STATUS.active
      ? MASTER_DATA_SNACK.error.reactivateConflict
      : MASTER_DATA_SNACK.error.deleteConflict;
  }
  return MASTER_DATA_SNACK.error.updating;
}
