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

import { useState } from "react";
import { Button, CircularProgress } from "@wso2/oxygen-ui";
import { DownloadIcon, UploadIcon } from "@wso2/oxygen-ui-icons-react";
import { useNotifications } from "@context/notifications/NotificationsContext";
import { saveBlob } from "@utils/saveFile";
import MasterDataImportDialog from "./MasterDataImportDialog";
import type { ImportLookups, LookupName } from "./masterDataImportPlan";
import { toTransferSheet } from "./masterDataTransferColumns";
import { csvFileName, toCsv } from "./masterDataTransferFile";
import { MASTER_DATA_TRANSFER_COPY as COPY } from "./masterDataUiText";
import type { MasterDataRow, MasterDataTab } from "./masterDataTypes";

/** Export and Import, beside "Add New …": the records as a CSV, and that CSV back. */
export default function MasterDataTransferButtons({
  tab,
  rows,
  disabled,
  exportDisabled,
  exportRows,
  lookups,
  failedLookups,
  onRetryLookups,
}: {
  /** The table being exported or imported into. */
  tab: MasterDataTab;
  /** The records the page holds — exported as they are unless `exportRows` is given. */
  rows: MasterDataRow[];
  /** While the rows are loading or failed to. */
  disabled?: boolean;
  /** Export alone, while the page cannot yet say which rows it would export. */
  exportDisabled?: boolean;
  /** Where the page holds only a page of rows, every row its current filter matches. */
  exportRows?: () => Promise<MasterDataRow[]>;
  /** The option lists the page already holds, for the import to resolve names against. */
  lookups: Omit<ImportLookups, "existing" | "countries">;
  /** Option lists the page failed to load. */
  failedLookups?: LookupName[];
  /** Asks the page to load the failed option lists again. */
  onRetryLookups?: () => void;
}) {
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const { showError } = useNotifications();

  /** Saves the rows as a CSV, or says why it could not. */
  const handleExport = async () => {
    setExporting(true);
    try {
      const sheet = toTransferSheet(tab, exportRows ? await exportRows() : rows);
      saveBlob(new Blob([toCsv(sheet)], { type: "text/csv;charset=utf-8" }), csvFileName(tab));
    } catch {
      showError(COPY.exportFailed);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Button
        variant="outlined"
        startIcon={exporting ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon size={16} />}
        disabled={disabled || exportDisabled || exporting}
        onClick={() => void handleExport()}
      >
        {COPY.exportButton}
      </Button>
      <Button
        variant="outlined"
        startIcon={<UploadIcon size={16} />}
        disabled={disabled}
        onClick={() => setImporting(true)}
      >
        {COPY.importButton}
      </Button>
      {/* Mounted only while open, so the countries request and the whole-table
          read happen for an import and not on every visit to the page. */}
      {importing && (
        <MasterDataImportDialog
          tab={tab}
          lookups={lookups}
          failedLookups={failedLookups}
          onRetryLookups={onRetryLookups}
          onClose={() => setImporting(false)}
        />
      )}
    </>
  );
}
