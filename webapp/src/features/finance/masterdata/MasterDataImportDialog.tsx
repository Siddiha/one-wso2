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

import { useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@wso2/oxygen-ui";
import { UploadIcon } from "@wso2/oxygen-ui-icons-react";
import { useNotifications } from "@context/notifications/NotificationsContext";
import {
  MasterDataFileError,
  missingLookups,
  planImport,
  readTransferFile,
  type ImportAction,
  type ImportLookups,
  type ImportPlan,
} from "./masterDataTransfer";
import { MASTER_DATA_TRANSFER_COPY as COPY } from "./masterDataUiText";
import { useCountries } from "./useMasterData";
import { useFetchWholeTable, useRunImport, type ImportOutcome } from "./useMasterDataTransfer";
import { MASTER_DATA_LABELS, type MasterDataTab } from "./masterDataTypes";

type Step =
  | { name: "choose"; error?: string }
  | { name: "reading" }
  | { name: "review"; plan: ImportPlan; fileName: string }
  | { name: "running"; plan: ImportPlan; done: number; total: number }
  | { name: "done"; outcome: ImportOutcome };

/** Invalid rows first — they are what the reader has to act on — then the writes. */
const ORDER: Record<ImportAction["kind"], number> = { invalid: 0, create: 1, update: 2, unchanged: 3 };

const ACTION_CHIP: Record<
  Exclude<ImportAction["kind"], "unchanged">,
  { label: string; color: "success" | "info" | "error" }
> = {
  create: { label: "Add", color: "success" },
  update: { label: "Update", color: "info" },
  invalid: { label: "Error", color: "error" },
};

/** What the review list says about one row. */
function details(action: ImportAction): string[] {
  switch (action.kind) {
    case "invalid":
      return action.errors;
    case "update":
      return [`Changes ${action.fields.join(", ")}`];
    case "create":
      return action.warnings;
    case "unchanged":
      return [];
  }
}

/**
 * Upload a sheet, see what it would do, then do it.
 *
 * Three steps on purpose. Nothing is written until the reader has seen,
 * row by row, which records will be added, which updated and with which
 * columns, and which rows were refused and why — an import touches many
 * records at once, and the time to find a wrong GL code is before it is
 * saved on forty of them.
 */
export default function MasterDataImportDialog({
  tab,
  lookups,
  onClose,
}: {
  tab: MasterDataTab;
  /** The option lists the page already holds. `existing` is read fresh here. */
  lookups: Omit<ImportLookups, "existing" | "countries">;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>({ name: "choose" });
  const inputRef = useRef<HTMLInputElement>(null);
  const { showSuccess, showError } = useNotifications();
  // Only the subsidiary sheet carries a country to check.
  const countries = useCountries(tab === "subsidiaries");
  const fetchWholeTable = useFetchWholeTable(tab);
  const runImport = useRunImport(tab);

  const allLookups = { ...lookups, countries: countries.data };
  const missing = missingLookups(tab, allLookups);
  const busy = step.name === "reading" || step.name === "running";

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setStep({ name: "reading" });
    try {
      const [grid, existing] = await Promise.all([
        readTransferFile(file),
        fetchWholeTable().catch(() => {
          throw new MasterDataFileError(COPY.loadFailed);
        }),
      ]);
      const plan = planImport(tab, grid, { ...allLookups, existing });
      plan.actions.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.line - b.line);
      setStep({ name: "review", plan, fileName: file.name });
    } catch (error) {
      setStep({
        name: "choose",
        error: error instanceof MasterDataFileError ? error.message : COPY.loadFailed,
      });
    }
  };

  const handleImport = async (plan: ImportPlan) => {
    const total = plan.counts.create + plan.counts.update;
    setStep({ name: "running", plan, done: 0, total });
    const outcome = await runImport(plan.actions, (done, all) =>
      setStep({ name: "running", plan, done, total: all }),
    );
    const saved = outcome.created + outcome.updated;
    if (outcome.failures.length === 0) showSuccess(COPY.done(outcome.created, outcome.updated));
    else if (saved === 0) showError(COPY.doneWithFailures(outcome.failures.length));
    setStep({ name: "done", outcome });
  };

  const pickAnother = () => {
    // Cleared so picking the same file again — after fixing it — still fires.
    if (inputRef.current) inputRef.current.value = "";
    inputRef.current?.click();
  };

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      hidden
      accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
      aria-label={COPY.choose}
      onChange={(e) => void handleFile(e.target.files?.[0])}
    />
  );

  return (
    <Dialog
      open
      fullWidth
      maxWidth="md"
      onClose={busy ? undefined : onClose}
      aria-labelledby="master-data-import-title"
    >
      <DialogTitle id="master-data-import-title">{COPY.title(MASTER_DATA_LABELS[tab])}</DialogTitle>
      <DialogContent dividers>
        {fileInput}

        {(step.name === "choose" || step.name === "reading") && (
          <Stack gap={2}>
            <Typography variant="body2" color="text.secondary">
              {COPY.intro}
            </Typography>
            {step.name === "choose" && step.error && <Alert severity="error">{step.error}</Alert>}
            {tab === "subsidiaries" && countries.isError ? (
              <Alert severity="error">{COPY.lookupsFailed("countries")}</Alert>
            ) : (
              missing.length > 0 && (
                <Alert severity="info">{COPY.waiting(missing.join(" and "))}</Alert>
              )
            )}
            {step.name === "reading" && (
              <Stack direction="row" alignItems="center" gap={1.5}>
                <CircularProgress size={18} />
                <Typography variant="body2">{COPY.reading}</Typography>
              </Stack>
            )}
          </Stack>
        )}

        {(step.name === "review" || step.name === "running") && (
          <ReviewStep
            plan={step.plan}
            fileName={step.name === "review" ? step.fileName : undefined}
            progress={step.name === "running" ? { done: step.done, total: step.total } : undefined}
          />
        )}

        {step.name === "done" && (
          <Stack gap={2}>
            <Alert severity={step.outcome.failures.length ? "warning" : "success"}>
              {COPY.done(step.outcome.created, step.outcome.updated)}
            </Alert>
            {step.outcome.failures.length > 0 && (
              <>
                <Typography variant="body2">
                  {COPY.doneWithFailures(step.outcome.failures.length)}
                </Typography>
                <RowTable
                  rows={step.outcome.failures.map((f) => ({
                    line: f.line,
                    label: f.label,
                    chip: ACTION_CHIP.invalid,
                    lines: [f.message],
                  }))}
                />
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {step.name === "done" ? (
          <Button variant="contained" onClick={onClose}>
            {COPY.close}
          </Button>
        ) : (
          <>
            <Button color="inherit" onClick={onClose} disabled={busy}>
              {COPY.cancel}
            </Button>
            {step.name === "review" || step.name === "running" ? (
              <>
                <Button variant="outlined" onClick={pickAnother} disabled={busy}>
                  {COPY.chooseAnother}
                </Button>
                <Button
                  variant="contained"
                  disabled={busy || step.plan.counts.create + step.plan.counts.update === 0}
                  startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}
                  onClick={() => void handleImport(step.plan)}
                >
                  {COPY.confirm(step.plan.counts.create + step.plan.counts.update)}
                </Button>
              </>
            ) : (
              <Button
                variant="contained"
                startIcon={<UploadIcon size={16} />}
                onClick={pickAnother}
                disabled={busy || missing.length > 0}
              >
                {COPY.choose}
              </Button>
            )}
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}

/** The counts, what is wrong, and the list of rows that will change. */
function ReviewStep({
  plan,
  fileName,
  progress,
}: {
  plan: ImportPlan;
  fileName?: string;
  progress?: { done: number; total: number };
}) {
  const { counts } = plan;
  const writes = counts.create + counts.update;
  const listed = plan.actions.filter((a) => a.kind !== "unchanged");
  return (
    <Stack gap={2}>
      {fileName && (
        <Typography variant="body2" color="text.secondary" sx={{ wordBreak: "break-all" }}>
          {fileName}
        </Typography>
      )}
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Chip size="small" color="success" variant="outlined" label={`${counts.create} to add`} />
        <Chip size="small" color="info" variant="outlined" label={`${counts.update} to update`} />
        <Chip size="small" variant="outlined" label={`${counts.unchanged} unchanged`} />
        {counts.invalid > 0 && (
          <Chip size="small" color="error" variant="outlined" label={`${counts.invalid} with errors`} />
        )}
      </Stack>

      {progress ? (
        <Box>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {COPY.running(Math.min(progress.done + 1, progress.total), progress.total)}
          </Typography>
          <LinearProgress
            variant="determinate"
            value={progress.total ? (progress.done / progress.total) * 100 : 100}
          />
        </Box>
      ) : writes === 0 ? (
        <Alert severity={counts.invalid > 0 ? "error" : "info"}>
          {counts.invalid > 0 ? COPY.noWrites : COPY.allUnchanged}
        </Alert>
      ) : (
        counts.invalid > 0 && <Alert severity="warning">{COPY.someInvalid(counts.invalid)}</Alert>
      )}

      {listed.length > 0 && (
        <RowTable
          rows={listed.map((a) => ({
            line: a.line,
            label: a.label,
            chip: ACTION_CHIP[a.kind as keyof typeof ACTION_CHIP],
            lines: details(a),
            warn: a.kind === "create" && a.warnings.length > 0,
          }))}
        />
      )}
    </Stack>
  );
}

/** Red for a refusal, amber for a warning on a new row, muted otherwise. */
function detailColor(r: { chip: { color: string }; warn?: boolean }): string {
  if (r.chip.color === "error") return "error.main";
  return r.warn ? "warning.main" : "text.secondary";
}

/** Row number, record, what happens to it, and why. */
function RowTable({
  rows,
}: {
  rows: {
    line: number;
    label: string;
    chip: { label: string; color: "success" | "info" | "error" };
    lines: string[];
    warn?: boolean;
  }[];
}) {
  return (
    <TableContainer sx={{ maxHeight: 360, border: 1, borderColor: "divider", borderRadius: 1 }}>
      <Table size="small" stickyHeader>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 64 }}>Row</TableCell>
            <TableCell>Record</TableCell>
            <TableCell sx={{ width: 96 }}>Action</TableCell>
            <TableCell>Details</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={`${r.line}-${r.chip.label}`}>
              <TableCell>{r.line}</TableCell>
              <TableCell sx={{ wordBreak: "break-word" }}>{r.label}</TableCell>
              <TableCell>
                <Chip size="small" variant="outlined" color={r.chip.color} label={r.chip.label} />
              </TableCell>
              <TableCell>
                {r.lines.map((line) => (
                  <Typography
                    key={line}
                    variant="body2"
                    sx={{ fontSize: 12.5, color: detailColor(r) }}
                  >
                    {line}
                  </Typography>
                ))}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
