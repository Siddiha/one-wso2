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
import {
  Button,
  CircularProgress,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
} from "@wso2/oxygen-ui";
import {
  ChevronDownIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  UploadIcon,
} from "@wso2/oxygen-ui-icons-react";
import { useNotifications } from "@context/notifications/NotificationsContext";
import MasterDataImportDialog from "./MasterDataImportDialog";
import {
  importTemplate,
  saveFile,
  toCsv,
  toTransferSheet,
  toXlsx,
  transferFileName,
  type ImportLookups,
} from "./masterDataTransfer";
import { MASTER_DATA_TRANSFER_COPY as COPY } from "./masterDataUiText";
import { MASTER_DATA_LABELS, type MasterDataRow, type MasterDataTab } from "./masterDataTypes";

type ExportKind = "xlsx" | "csv" | "template";

/**
 * Export and Import, beside "Add New …".
 *
 * Export writes every column of every row the table is showing — the GL
 * code's internal ID and account name, a type's description — which the
 * grid's own CSV export left out because they live in tooltips rather than
 * columns. Import takes that same file back.
 */
export default function MasterDataTransferButtons({
  tab,
  rows,
  disabled,
  exportRows,
  lookups,
}: {
  tab: MasterDataTab;
  /** What the table holds — exported as is unless `exportRows` is given. */
  rows: MasterDataRow[];
  /** While the rows are loading or failed to. */
  disabled?: boolean;
  /**
   * Where the table holds only a page, the rows to export instead: every page
   * the current filter matches.
   */
  exportRows?: () => Promise<MasterDataRow[]>;
  lookups: Omit<ImportLookups, "existing" | "countries">;
}) {
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const { showError } = useNotifications();

  const handleExport = async (kind: ExportKind) => {
    setMenuAnchor(null);
    setExporting(true);
    try {
      const label = MASTER_DATA_LABELS[tab];
      if (kind === "template") {
        saveFile(await toXlsx(importTemplate(tab), label), transferFileName(tab, "xlsx", "-template"));
        return;
      }
      const sheet = toTransferSheet(tab, exportRows ? await exportRows() : rows);
      if (kind === "csv") {
        saveFile(new Blob([toCsv(sheet)], { type: "text/csv;charset=utf-8" }), transferFileName(tab, "csv"));
      } else {
        saveFile(await toXlsx(sheet, label), transferFileName(tab, "xlsx"));
      }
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
        endIcon={<ChevronDownIcon size={16} />}
        disabled={disabled || exporting}
        aria-haspopup="menu"
        aria-expanded={menuAnchor ? "true" : undefined}
        onClick={(e) => setMenuAnchor(e.currentTarget)}
      >
        {COPY.exportButton}
      </Button>
      <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
        <MenuItem onClick={() => void handleExport("xlsx")}>
          <ListItemIcon>
            <FileSpreadsheetIcon size={16} />
          </ListItemIcon>
          <ListItemText>{COPY.exportXlsx}</ListItemText>
        </MenuItem>
        <MenuItem onClick={() => void handleExport("csv")}>
          <ListItemIcon>
            <FileTextIcon size={16} />
          </ListItemIcon>
          <ListItemText>{COPY.exportCsv}</ListItemText>
        </MenuItem>
        <MenuItem onClick={() => void handleExport("template")}>
          <ListItemIcon>
            <DownloadIcon size={16} />
          </ListItemIcon>
          <ListItemText>{COPY.template}</ListItemText>
        </MenuItem>
      </Menu>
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
        <MasterDataImportDialog tab={tab} lookups={lookups} onClose={() => setImporting(false)} />
      )}
    </>
  );
}
