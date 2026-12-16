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

import { useEffect, useMemo, useRef, useState } from "react";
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
  LOOKUP_NAMES,
  missingLookups,
  planImport,
  type ImportAction,
  type ImportLookups,
  type ImportPlan,
  type LookupName,
} from "./masterDataImportPlan";
import { MasterDataFileError, readCsvFile } from "./masterDataTransferFile";
import { MASTER_DATA_TRANSFER_COPY as COPY } from "./masterDataUiText";
import { useCountries } from "./useMasterData";
import { useFetchWholeTable, useRunImport, type ImportOutcome } from "./useMasterDataTransfer";
import { MASTER_DATA_LABELS, type MasterDataTab } from "./masterDataTypes";

/** Where the dialog is: choosing a file, reading it, reviewing the plan, writing it, or done. */
type Step =
  | { name: "choose"; error?: string }
  | { name: "reading" }
  | { name: "review"; plan: ImportPlan; fileName: string }
  | { name: "running"; plan: ImportPlan; done: number; total: number; stopping?: boolean }
  | { name: "done"; outcome: ImportOutcome };

/** Invalid rows first — they are what the reader has to act on — then the writes. */
const REVIEW_ORDER: Record<ImportAction["kind"], number> = { invalid: 0, create: 1, update: 2, unchanged: 3 };

/** The chip each kind of row is marked with in the review list. */
const ACTION_CHIP: Record<
  Exclude<ImportAction["kind"], "unchanged">,
  { label: string; color: "success" | "info" | "warning" | "error" }
> = {
  create: { label: "Add", color: "success" },
  update: { label: "Update", color: "info" },
  invalid: { label: "Error", color: "error" },
};

/** What the review list says about one row. */
function reviewDetails(action: ImportAction): string[] {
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
 * Upload a CSV, see what it would do, then do it.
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
  failedLookups = [],
  onRetryLookups,
  onClose,
}: {
  /** The table the file is imported into. */
  tab: MasterDataTab;
  /** The option lists the page already holds. `existing` is read fresh here. */
  lookups: Omit<ImportLookups, "existing" | "countries">;
  /** Option lists the page tried and failed to load. */
  failedLookups?: LookupName[];
  /** Asks the page to load its failed option lists again. */
  onRetryLookups?: () => void;
  /** Closes the dialog. */
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>({ name: "choose" });
  const inputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<AbortController | null>(null);
  // Leaving the page mid-import — Back, or another link — unmounts the dialog
  // and its Stop button with it, so the run is stopped here rather than left
  // writing rows nobody can see or stop. A request already sent may still land.
  useEffect(() => () => stopRef.current?.abort(), []);
  const { showSuccess, showError } = useNotifications();
  // Only the subsidiary sheet carries a country to check.
  const countries = useCountries(tab === "subsidiaries");
  const fetchWholeTable = useFetchWholeTable(tab);
  const runImport = useRunImport(tab);

  const allLookups = { ...lookups, countries: countries.data };
  const missingLookupNames = missingLookups(tab, allLookups);
  // A failed lookup never arrives, so waiting on it would leave the dialog
  // saying "Waiting…" for good. Said as a failure instead.
  const failedLookupNames = [...failedLookups, ...(countries.isError ? [LOOKUP_NAMES.countries] : [])].filter(
    (name) => missingLookupNames.includes(name),
  );
  /** Asks for the failed option lists again: the page's, and the dialog's own countries. */
  const retryLookups = () => {
    onRetryLookups?.();
    if (countries.isError) void countries.refetch();
  };
  const busy = step.name === "reading" || step.name === "running";

  /** Reads the chosen file and the current records, and plans the import. */
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setStep({ name: "reading" });
    try {
      const [rows, existing] = await Promise.all([
        readCsvFile(file),
        fetchWholeTable().catch(() => {
          throw new MasterDataFileError(COPY.loadFailed);
        }),
      ]);
      const plan = planImport(tab, rows, { ...allLookups, existing });
      setStep({ name: "review", plan, fileName: file.name });
    } catch (error) {
      setStep({
        name: "choose",
        error: error instanceof MasterDataFileError ? error.message : COPY.loadFailed,
      });
    }
  };

  /** Writes the plan, then shows what came of it. */
  const handleImport = async (plan: ImportPlan) => {
    const total = plan.counts.create + plan.counts.update;
    const controller = new AbortController();
    stopRef.current = controller;
    setStep({ name: "running", plan, done: 0, total });
    // `plan.actions` is in file order, which is the order the rows are written.
    const outcome = await runImport(plan.actions, {
      signal: controller.signal,
      onProgress: (done, all) =>
        setStep((prev) => ({
          name: "running",
          plan,
          done,
          total: all,
          stopping: prev.name === "running" && prev.stopping,
        })),
    });
    stopRef.current = null;
    const saved = outcome.created + outcome.updated;
    const clean =
      outcome.failures.length === 0 && outcome.uncertain.length === 0 && !outcome.unconfirmed && outcome.notRun === 0;
    if (clean) showSuccess(COPY.done(outcome.created, outcome.updated));
    else if (saved === 0 && outcome.failures.length > 0) showError(COPY.doneWithFailures(outcome.failures.length));
    setStep({ name: "done", outcome });
  };

  /** Stops a running import after the row in flight. */
  const handleStop = () => {
    stopRef.current?.abort();
    setStep((prev) => (prev.name === "running" ? { ...prev, stopping: true } : prev));
  };

  /** Opens the file picker. */
  const pickAnother = () => {
    // Cleared so picking the same file again — after fixing it — still fires.
    if (inputRef.current) inputRef.current.value = "";
    inputRef.current?.click();
  };

  /** The hidden file input the Choose File buttons open. */
  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      hidden
      accept=".csv,text/csv"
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
            {failedLookupNames.length > 0 ? (
              <Alert
                severity="error"
                action={
                  <Button color="inherit" size="small" onClick={retryLookups}>
                    {COPY.retry}
                  </Button>
                }
              >
                {COPY.lookupsFailed(failedLookupNames.join(" and "))}
              </Alert>
            ) : (
              missingLookupNames.length > 0 && (
                <Alert severity="info">{COPY.waiting(missingLookupNames.join(" and "))}</Alert>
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
            <Alert
              severity={
                step.outcome.failures.length ||
                step.outcome.uncertain.length ||
                step.outcome.unconfirmed ||
                step.outcome.notRun
                  ? "warning"
                  : "success"
              }
            >
              {COPY.done(step.outcome.created, step.outcome.updated)}
            </Alert>
            {step.outcome.unconfirmed && (
              <Alert severity="warning">
                {COPY.unconfirmed(step.outcome.unconfirmed.line, step.outcome.unconfirmed.label)}
              </Alert>
            )}
            {step.outcome.notRun > 0 && <Alert severity="info">{COPY.notRun(step.outcome.notRun)}</Alert>}
            {step.outcome.uncertain.length > 0 && (
              <>
                <Typography variant="body2">{COPY.uncertain(step.outcome.uncertain.length)}</Typography>
                <RowTable
                  rows={step.outcome.uncertain.map((f) => ({
                    line: f.line,
                    label: f.label,
                    chip: { label: COPY.checkChip, color: "warning" as const },
                    lines: [f.message],
                  }))}
                />
              </>
            )}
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
            {step.name === "running" ? (
              <Button color="inherit" onClick={handleStop} disabled={step.stopping}>
                {step.stopping ? COPY.stopping : COPY.stop}
              </Button>
            ) : (
              <Button color="inherit" onClick={onClose} disabled={busy}>
                {COPY.cancel}
              </Button>
            )}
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
                disabled={busy || missingLookupNames.length > 0}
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
  /** The plan being reviewed or written. */
  plan: ImportPlan;
  /** The uploaded file's name, shown while reviewing. */
  fileName?: string;
  /** How far the write has got, while it runs. */
  progress?: { done: number; total: number };
}) {
  const { counts } = plan;
  const writes = counts.create + counts.update;
  // Sorted for reading only — a copy, so the plan's own file order, which is
  // the order the rows are written in, is left alone.
  const listed = useMemo(
    () =>
      plan.actions
        .filter((a) => a.kind !== "unchanged")
        .sort((a, b) => REVIEW_ORDER[a.kind] - REVIEW_ORDER[b.kind] || a.line - b.line),
    [plan.actions],
  );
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
            lines: reviewDetails(a),
            warn: a.kind === "create" && a.warnings.length > 0,
          }))}
        />
      )}
    </Stack>
  );
}

/** Red for a refusal, amber for a warning on a new row, muted otherwise. */
function detailColor(r: RowTableRow): string {
  if (r.chip.color === "error") return "error.main";
  return r.warn ? "warning.main" : "text.secondary";
}

/** One line of the review or failure list. */
interface RowTableRow {
  /** The row's line number in the file. */
  line: number;
  /** What a person calls the record. */
  label: string;
  /** What happens to the row. */
  chip: { label: string; color: "success" | "info" | "warning" | "error" };
  /** Why, one sentence per line. */
  lines: string[];
  /** A new row that looks like a record already on file. */
  warn?: boolean;
}

/** Row number, record, what happens to it, and why. */
function RowTable({ rows }: { /** The lines to list. */ rows: RowTableRow[] }) {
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
