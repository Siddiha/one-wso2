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

// Import and export for the master-data tables, entirely in the browser.
//
// There is no bulk endpoint, and none is needed: every option list a form
// resolves a name against (GL codes, expense categories, cost types,
// countries) is already pulled by the screens, so a spreadsheet row can be
// turned into exactly the payload the Add or Edit form would have sent and
// written through the same per-record endpoints. That keeps every rule the
// forms enforce — required fields, the engagement-code pair, card number
// formats, status only on edits — in force for an import as well.
//
// The layout is the export's own: export, edit in Excel, import. A row with an
// ID updates that record with only the fields that changed; a row without one
// adds a new record. A column left out of the file entirely leaves that field
// as it is, so a sheet of just "ID" and "Status" is a bulk retire.

import Papa from "papaparse";
import {
  changedFields,
  initialFormData,
  invalidEngagementCodes,
  isCreditCardNumberValid,
  isFormComplete,
} from "./masterDataForm";
import {
  CREDIT_CARD_PROVIDERS,
  MASTER_DATA_STATUS,
  type CreditCard,
  type CreditCardPayload,
  type Department,
  type DepartmentPayload,
  type ExpenseType,
  type ExpenseTypeAutoComplete,
  type ExpenseTypePayload,
  type GlCode,
  type InvoiceAccountMapping,
  type InvoiceAccountMappingPayload,
  type InvoiceCostType,
  type LabelledId,
  type MasterDataPayload,
  type MasterDataRow,
  type MasterDataTab,
  type Subsidiary,
  type SubsidiaryPayload,
} from "./masterDataTypes";

/** Rows one import may carry. Every change is its own request, in order. */
export const MAX_IMPORT_ROWS = 2000;

/** Larger than any of these tables will plausibly be exported as. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

/** How a list cell is written. Read back on commas, semicolons or line breaks. */
const LIST_SEPARATOR = ", ";

/** A refusal about the file as a whole, rather than one of its rows. */
export class MasterDataFileError extends Error {}

// ---- Columns ----------------------------------------------------------------

/**
 * One column of a tab's sheet.
 *
 * `field` names the payload key an import writes; a column without one is
 * exported for reference only (a GL code's account name, a subsidiary's
 * currency) and ignored when the file comes back, because it is derived from
 * another column rather than stored on the record.
 */
interface TransferColumn<R> {
  header: string;
  get: (row: R) => string;
  field?: string;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const list = (v: string[] | null | undefined) => (v ?? []).join(LIST_SEPARATOR);
const status = (v: string | null | undefined) => str(v).toLowerCase();

const ID_COLUMN = { header: "ID", get: (r: { id: number }) => str(r.id), field: "id" };

/**
 * Per-tab columns, in the order they are written.
 *
 * Headers are matched case- and punctuation-insensitively on the way back in,
 * so "GL Code", "Gl code" and "gl_code" are the same column.
 */
const TRANSFER_COLUMNS: { [T in MasterDataTab]: TransferColumn<RowOf<T>>[] } = {
  subsidiaries: [
    ID_COLUMN,
    { header: "Subsidiary Legal Name", get: (r) => str(r.legalName), field: "legalName" },
    { header: "Subsidiary Code", get: (r) => str(r.code), field: "code" },
    { header: "Tax ID", get: (r) => str(r.taxCodeInternalId), field: "taxCodeInternalId" },
    { header: "Tax Code", get: (r) => str(r.taxCode), field: "taxCode" },
    { header: "Country", get: (r) => str(r.country), field: "country" },
    { header: "Currency", get: (r) => str(r.currencyCode) },
  ],
  departments: [
    ID_COLUMN,
    { header: "Employee Department", get: (r) => str(r.employeeDepartment), field: "employeeDepartment" },
    { header: "Engagement Code", get: (r) => str(r.engagementCode), field: "engagementCode" },
    { header: "GL Code", get: (r) => str(r.glCode), field: "glCodeId" },
    { header: "GL Internal ID", get: (r) => str(r.glCodeInternalId) },
    { header: "GL Account Name", get: (r) => str(r.glAccountName) },
    { header: "Cost Center", get: (r) => str(r.costCenter) },
  ],
  expenseTypes: [
    ID_COLUMN,
    { header: "Expense Category", get: (r) => str(r.expenseCategory), field: "expenseCategoryId" },
    { header: "GL Code", get: (r) => str(r.glCode), field: "glCodeId" },
    { header: "GL Internal ID", get: (r) => str(r.glCodeInternalId) },
    { header: "GL Account Name", get: (r) => str(r.glAccountName) },
    { header: "Cost Center", get: (r) => str(r.costCenter) },
    { header: "Expense Type", get: (r) => str(r.expenseType), field: "expenseType" },
    {
      header: "Expense Type Description",
      get: (r) => str(r.expenseTypeDescription),
      field: "expenseTypeDescription",
    },
    { header: "Engagement Codes", get: (r) => list(r.engagementCodes), field: "engagementCodes" },
    {
      header: "Engagement Code Suffixes",
      get: (r) => list(r.engagementCodeSuffixes),
      field: "engagementCodeSuffixes",
    },
    { header: "Status", get: (r) => status(r.status), field: "status" },
  ],
  creditCards: [
    ID_COLUMN,
    { header: "CC Number", get: (r) => str(r.ccNumber), field: "ccNumber" },
    { header: "CC Provider Code", get: (r) => str(r.ccProviderCode), field: "ccProviderCode" },
    { header: "Employee Email", get: (r) => str(r.employeeEmail), field: "employeeEmail" },
    { header: "Lead Emails", get: (r) => list(r.leadEmails), field: "leadEmails" },
    { header: "Comment", get: (r) => str(r.comment), field: "comment" },
    { header: "Status", get: (r) => status(r.status), field: "status" },
  ],
  invoiceAccountMappings: [
    ID_COLUMN,
    { header: "GL Code", get: (r) => str(r.accountNumber), field: "accountNumber" },
    { header: "Account Name", get: (r) => str(r.accountClassification) },
    { header: "Internal ID", get: (r) => str(r.internalId) },
    { header: "Cost Type", get: (r) => str(r.costType), field: "invCostTypeId" },
    { header: "Engagement Codes", get: (r) => list(r.engagementCodes), field: "engagementCodes" },
    {
      header: "Engagement Code Suffixes",
      get: (r) => list(r.engagementCodeSuffixes),
      field: "engagementCodeSuffixes",
    },
    { header: "Department", get: (r) => str(r.department) },
    { header: "Status", get: (r) => status(r.status), field: "status" },
  ],
};

type RowOf<T extends MasterDataTab> = {
  subsidiaries: Subsidiary;
  departments: Department;
  expenseTypes: ExpenseType;
  creditCards: CreditCard;
  invoiceAccountMappings: InvoiceAccountMapping;
}[T];

function columnsFor(tab: MasterDataTab): TransferColumn<MasterDataRow>[] {
  return TRANSFER_COLUMNS[tab] as unknown as TransferColumn<MasterDataRow>[];
}

/** A header reduced to what identifies it: lower-case letters and digits. */
const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

// ---- Export -----------------------------------------------------------------

/** A sheet as plain strings: the header row, then one row per record. */
export interface TransferSheet {
  headers: string[];
  rows: string[][];
}

/** The rows as the sheet an export writes. */
export function toTransferSheet(tab: MasterDataTab, rows: MasterDataRow[]): TransferSheet {
  const columns = columnsFor(tab);
  return {
    headers: columns.map((c) => c.header),
    rows: rows.map((row) => columns.map((c) => c.get(row))),
  };
}

/** Only the columns an import reads, and no rows — a blank sheet to fill in. */
export function importTemplate(tab: MasterDataTab): TransferSheet {
  return { headers: columnsFor(tab).filter((c) => c.field).map((c) => c.header), rows: [] };
}

/**
 * Leading characters a spreadsheet reads as the start of a formula.
 *
 * Exported values are text typed by people, so one beginning `=` would run as
 * a formula the moment the CSV is opened. Written with a leading apostrophe,
 * which Excel shows as plain text, and taken off again on import.
 */
const FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** RFC 4180 CSV with a BOM, so Excel opens it as UTF-8 rather than ANSI. */
export function toCsv(sheet: TransferSheet): string {
  const lines = [sheet.headers, ...sheet.rows].map((r) => r.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * The same sheet as an .xlsx workbook.
 *
 * Every cell is written as text. Left to infer types, Excel turns a GL code
 * like 61015-10 into a date and a tax ID into a number, and the file that comes
 * back is no longer the one that went out.
 */
export async function toXlsx(sheet: TransferSheet, sheetName: string): Promise<Blob> {
  // Loaded on demand: exceljs is large and only an export or an import needs it.
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet(sheetName.slice(0, 31), {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  ws.addRow(sheet.headers);
  sheet.rows.forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((col, i) => {
    col.numFmt = "@";
    const longest = Math.max(
      sheet.headers[i]?.length ?? 0,
      ...sheet.rows.map((r) => Math.min(r[i]?.length ?? 0, 60)),
    );
    col.width = Math.max(10, longest + 2);
  });
  if (sheet.headers.length > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.headers.length } };
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/** `master-data-expense-types-2026-12-16.xlsx`. */
export function transferFileName(tab: MasterDataTab, ext: "csv" | "xlsx", suffix = ""): string {
  const slug = tab.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const stamp = new Date().toISOString().slice(0, 10);
  return `master-data-${slug}${suffix}-${stamp}.${ext}`;
}

/** Hand a file to the browser to save. */
export function saveFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---- Reading a file -----------------------------------------------------------

function extension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

/** UTF-8 when the bytes are valid UTF-8, otherwise what Excel on Windows writes. */
function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/**
 * One exceljs cell value as the text a person sees in it.
 *
 * An email typed into Excel becomes a hyperlink object, a formatted cell
 * becomes rich text, and a formula carries its last result — each of which
 * would otherwise read back as "[object Object]".
 */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  const v = value as Record<string, unknown>;
  if (Array.isArray(v.richText)) {
    return (v.richText as { text?: string }[]).map((p) => p.text ?? "").join("");
  }
  if ("text" in v) return cellText(v.text);
  if ("result" in v) return cellText(v.result);
  if ("error" in v) return "";
  return "";
}

async function readXlsx(file: File): Promise<string[][]> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new MasterDataFileError("That file could not be opened as a spreadsheet.");
  }
  // The first visible sheet: an export has exactly one, and a hidden one is
  // somebody's lookup table rather than the rows they meant to import.
  const ws = workbook.worksheets.find((s) => !s.state || s.state === "visible");
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values = (row.values as unknown[] | undefined) ?? [];
    const cells: string[] = [];
    for (let c = 1; c < values.length; c++) cells.push(cellText(values[c]));
    rows[rowNumber - 1] = cells;
  });
  return Array.from(rows, (r) => r ?? []);
}

async function readCsv(file: File): Promise<string[][]> {
  const text = decodeText(await file.arrayBuffer()).replace(/^\uFEFF/, "");
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: false });
  // An unclosed quote folds every later line into one cell, so the rows after
  // it would silently become part of one value. Refused rather than guessed at.
  const quoting = parsed.errors.find((e) => e.type === "Quotes");
  if (quoting) {
    throw new MasterDataFileError(
      `The CSV has a quoted value that never closes${quoting.row !== undefined ? ` (row ${quoting.row + 1})` : ""}. ` +
        "Fix the quotes, or save the file as .xlsx and upload that instead.",
    );
  }
  return parsed.data.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? "")) : []));
}

/** Refuse a file that cannot be read at all, before reading it. */
export function checkTransferFile(file: File): void {
  const ext = extension(file.name);
  if (ext === ".xls") {
    throw new MasterDataFileError("This is an old .xls file. Save it as .xlsx and upload it again.");
  }
  if (ext !== ".xlsx" && ext !== ".csv") {
    throw new MasterDataFileError("Upload an .xlsx or .csv file.");
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new MasterDataFileError(`The file is over ${MAX_IMPORT_FILE_BYTES / (1024 * 1024)} MB.`);
  }
}

/** The file's first sheet as a grid of strings, `[row][column]`. */
export async function readTransferFile(file: File): Promise<string[][]> {
  checkTransferFile(file);
  return extension(file.name) === ".csv" ? readCsv(file) : readXlsx(file);
}

// ---- Planning an import -------------------------------------------------------

/** Everything an import resolves names against. Absent = not loaded. */
export interface ImportLookups {
  /** Every record on the tab, not only the page or filter on screen. */
  existing: MasterDataRow[];
  glCodes?: GlCode[];
  autoComplete?: ExpenseTypeAutoComplete;
  costTypes?: InvoiceCostType[];
  /** Country name → currency. */
  countries?: Readonly<Record<string, string>>;
  employeeEmails?: string[];
}

interface ActionBase {
  /** The row's number in the spreadsheet, header included, as Excel shows it. */
  line: number;
  /** What a person would call the record: its expense type, card number, …. */
  label: string;
}

export type ImportAction =
  | (ActionBase & { kind: "create"; payload: MasterDataPayload; warnings: string[] })
  | (ActionBase & { kind: "update"; id: number; patch: Partial<MasterDataPayload>; fields: string[] })
  | (ActionBase & { kind: "unchanged"; id: number })
  | (ActionBase & { kind: "invalid"; errors: string[] });

export interface ImportPlan {
  actions: ImportAction[];
  counts: Record<ImportAction["kind"], number>;
}

/** Which header names each payload field, so a message can use the sheet's words. */
function headerOf(tab: MasterDataTab, field: string): string {
  return columnsFor(tab).find((c) => c.field === field)?.header ?? field;
}

/** A spreadsheet cell as the value it was meant to hold. */
function clean(raw: string | undefined): string {
  const v = (raw ?? "").trim();
  // The apostrophe `toCsv` put in front of a formula-looking value.
  return v.startsWith("'") && FORMULA_START.test(v.slice(1)) ? v.slice(1) : v;
}

function splitList(raw: string): string[] {
  const seen = new Set<string>();
  return raw
    .split(/[,;\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(s) && seen.add(s));
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * One name resolved to the id it stands for.
 *
 * The value already on the record wins without a lookup, so a row that leaves
 * its GL code alone still imports when that code has since been retired and
 * dropped out of the active list. Two options with the same name are refused
 * unless the record already points at one of them.
 */
function resolveId(
  text: string,
  options: LabelledId[],
  current: { id: number; label: string } | undefined,
  what: string,
): { id: number } | { error: string } {
  if (current && same(text, current.label)) return { id: current.id };
  const matches = options.filter((o) => same(o.label, text));
  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length > 1) {
    const kept = current && matches.find((m) => m.id === current.id);
    if (kept) return { id: kept.id };
    return { error: `${what} "${text}" matches more than one record. Set it from the form instead.` };
  }
  return { error: `${what} "${text}" is not one on file.` };
}

/**
 * Status, as the forms treat it: only an edit carries one.
 *
 * A new record is always created active by the backend, which refuses the
 * field outright on a create — so "inactive" on a new row is an error rather
 * than something silently dropped. A blank cell leaves the status as it is.
 */
function readStatus(raw: string, isCreate: boolean, errors: string[]): string | undefined {
  const v = raw.toLowerCase();
  if (v === "") return undefined;
  if (v !== MASTER_DATA_STATUS.active && v !== MASTER_DATA_STATUS.inactive) {
    errors.push(`Status must be "active" or "inactive", not "${raw}".`);
    return undefined;
  }
  if (isCreate && v === MASTER_DATA_STATUS.inactive) {
    errors.push("A new record is always added as active. Add it, then set it inactive.");
    return undefined;
  }
  return isCreate ? undefined : v;
}

/**
 * One row's cells laid over the form it would have been typed into.
 *
 * `cell(field)` is undefined for a column the file does not carry, which
 * leaves that field as `initialFormData` seeded it — the record's own value on
 * an update, blank on a create.
 */
function buildForm(
  tab: MasterDataTab,
  cell: (field: string) => string | undefined,
  row: MasterDataRow | undefined,
  lookups: ImportLookups,
  errors: string[],
): MasterDataPayload {
  const isCreate = !row;
  const form = initialFormData(tab, row) as unknown as Record<string, unknown>;
  const text = (field: string) => {
    const v = cell(field);
    if (v !== undefined) form[field] = v;
  };
  const items = (field: string) => {
    const v = cell(field);
    if (v !== undefined) form[field] = splitList(v);
  };
  const withStatus = () => {
    const v = cell("status");
    if (v === undefined) return;
    const s = readStatus(v, isCreate, errors);
    if (s !== undefined) form.status = s;
  };

  switch (tab) {
    case "subsidiaries": {
      ["legalName", "code", "taxCode"].forEach(text);
      const taxId = cell("taxCodeInternalId");
      if (taxId !== undefined) {
        if (taxId === "") form.taxCodeInternalId = 0;
        else if (/^\d+$/.test(taxId) && Number(taxId) > 0) form.taxCodeInternalId = Number(taxId);
        else errors.push(`${headerOf(tab, "taxCodeInternalId")} must be a whole number, not "${taxId}".`);
      }
      const country = cell("country");
      if (country !== undefined && country !== "") {
        const r = row as Subsidiary | undefined;
        const known = Object.keys(lookups.countries ?? {}).find((c) => same(c, country));
        if (known) form.country = known;
        else if (r && same(r.country, country)) form.country = r.country;
        else errors.push(`Country "${country}" is not one the subsidiary form offers.`);
      } else if (country === "") form.country = "";
      break;
    }
    case "departments": {
      ["employeeDepartment", "engagementCode"].forEach(text);
      const gl = cell("glCodeId");
      if (gl !== undefined) {
        const r = row as Department | undefined;
        if (gl === "") form.glCodeId = 0;
        else {
          const found = resolveId(
            gl,
            (lookups.glCodes ?? []).map((g) => ({ id: g.id, label: g.glCode })),
            r ? { id: r.glCodeId, label: r.glCode } : undefined,
            "GL code",
          );
          if ("id" in found) form.glCodeId = found.id;
          else errors.push(found.error);
        }
      }
      break;
    }
    case "expenseTypes": {
      const r = row as ExpenseType | undefined;
      ["expenseType", "expenseTypeDescription"].forEach(text);
      ["engagementCodes", "engagementCodeSuffixes"].forEach(items);
      const category = cell("expenseCategoryId");
      if (category !== undefined) {
        if (category === "") form.expenseCategoryId = 0;
        else {
          const found = resolveId(
            category,
            lookups.autoComplete?.expenseCategoryIds ?? [],
            r ? { id: r.expenseCategoryId, label: r.expenseCategory } : undefined,
            "Expense category",
          );
          if ("id" in found) form.expenseCategoryId = found.id;
          else errors.push(found.error);
        }
      }
      const gl = cell("glCodeId");
      if (gl !== undefined) {
        if (gl === "") form.glCodeId = 0;
        else {
          const found = resolveId(
            gl,
            lookups.autoComplete?.glCodeIds ?? [],
            r ? { id: r.glCodeId, label: r.glCode } : undefined,
            "GL code",
          );
          if ("id" in found) form.glCodeId = found.id;
          else errors.push(found.error);
        }
      }
      withStatus();
      break;
    }
    case "creditCards": {
      ["ccNumber", "comment"].forEach(text);
      const provider = cell("ccProviderCode");
      if (provider !== undefined) {
        const known = CREDIT_CARD_PROVIDERS.find((p) => same(p, provider));
        if (known) form.ccProviderCode = known;
        else if (provider === "") form.ccProviderCode = "";
        else errors.push(`CC Provider Code must be ${CREDIT_CARD_PROVIDERS.join(" or ")}, not "${provider}".`);
      }
      // Matched to the directory's own spelling when the directory is loaded,
      // since the pickers only ever submit one of those.
      const canonical = (email: string) =>
        lookups.employeeEmails?.find((e) => same(e, email)) ?? email;
      const known = (email: string) =>
        !lookups.employeeEmails || lookups.employeeEmails.some((e) => same(e, email));
      const employee = cell("employeeEmail");
      if (employee !== undefined) {
        const r = row as CreditCard | undefined;
        if (employee !== "" && !known(employee) && !(r && same(r.employeeEmail, employee))) {
          errors.push(`Employee Email "${employee}" is not an employee on file.`);
        }
        form.employeeEmail = r && same(r.employeeEmail, employee) ? r.employeeEmail : canonical(employee);
      }
      const leads = cell("leadEmails");
      if (leads !== undefined) {
        const r = row as CreditCard | undefined;
        const stored = r?.leadEmails ?? [];
        const values = splitList(leads).map(
          (e) => stored.find((s) => same(s, e)) ?? canonical(e),
        );
        const unknown = values.filter((e) => !stored.includes(e) && !known(e));
        if (unknown.length > 0) errors.push(`Lead Emails not on file: ${unknown.join(", ")}.`);
        form.leadEmails = values;
      }
      withStatus();
      break;
    }
    case "invoiceAccountMappings": {
      const r = row as InvoiceAccountMapping | undefined;
      ["engagementCodes", "engagementCodeSuffixes"].forEach(items);
      const gl = cell("accountNumber");
      if (gl !== undefined && !(r && same(r.accountNumber, gl))) {
        // As in the form, the account name, internal ID and department all
        // come with the GL code and cannot be set apart from it.
        if (gl === "") {
          Object.assign(form, { accountNumber: "", accountClassification: "", internalId: "", department: "" });
        } else {
          const matches = (lookups.glCodes ?? []).filter((g) => same(g.glCode, gl));
          if (matches.length === 1) {
            const g = matches[0];
            Object.assign(form, {
              accountNumber: g.glCode,
              accountClassification: g.glAccountName,
              internalId: String(g.internalId),
              department: g.costCenter ?? "",
            });
          } else if (matches.length > 1) {
            errors.push(`GL code "${gl}" matches more than one account. Set it from the form instead.`);
          } else {
            errors.push(`GL code "${gl}" is not one on file.`);
          }
        }
      }
      const costType = cell("invCostTypeId");
      if (costType !== undefined) {
        if (costType === "") form.invCostTypeId = 0;
        else {
          const found = resolveId(
            costType,
            (lookups.costTypes ?? []).map((c) => ({ id: c.id, label: c.name })),
            r ? { id: r.invCostTypeId, label: r.costType } : undefined,
            "Cost type",
          );
          if ("id" in found) form.invCostTypeId = found.id;
          else errors.push(found.error);
        }
      }
      withStatus();
      break;
    }
  }
  return form as unknown as MasterDataPayload;
}

/** Optional fields, and the pairs where one of two will do — as the forms have them. */
const OPTIONAL: Record<MasterDataTab, readonly string[]> = {
  subsidiaries: [],
  departments: [],
  expenseTypes: ["expenseTypeDescription", "status"],
  creditCards: ["comment", "status"],
  invoiceAccountMappings: ["department", "status", "internalId", "accountClassification"],
};
const EITHER_OR: Partial<Record<MasterDataTab, readonly string[]>> = {
  expenseTypes: ["engagementCodes", "engagementCodeSuffixes"],
  invoiceAccountMappings: ["engagementCodes", "engagementCodeSuffixes"],
};

const blank = (v: unknown) =>
  Array.isArray(v) ? v.length === 0 : typeof v === "number" ? v === 0 : String(v ?? "").trim() === "";

/** What is wrong with a finished form, in the sheet's own words. */
function formErrors(tab: MasterDataTab, form: MasterDataPayload, row: MasterDataRow | undefined): string[] {
  const errors: string[] = [];
  const f = form as unknown as Record<string, unknown>;
  const pair = EITHER_OR[tab];
  for (const [key, value] of Object.entries(f)) {
    if (OPTIONAL[tab].includes(key) || pair?.includes(key)) continue;
    if (blank(value)) errors.push(`${headerOf(tab, key)} is required.`);
  }
  if (pair && pair.every((k) => blank(f[k]))) {
    errors.push(`Fill in at least one of ${pair.map((k) => headerOf(tab, k)).join(" or ")}.`);
  }
  if (tab === "expenseTypes" || tab === "invoiceAccountMappings") {
    const bad = invalidEngagementCodes(form, row);
    if (bad.length > 0) {
      errors.push(
        `Cannot be saved as typed: ${bad.join(", ")}. Use letters, digits, hyphens, dots or underscores only.`,
      );
    }
  }
  if (tab === "creditCards") {
    const { ccProviderCode, ccNumber } = form as CreditCardPayload;
    if (ccProviderCode && ccNumber && !isCreditCardNumberValid(ccProviderCode, ccNumber)) {
      errors.push(
        ccProviderCode === "AMEX"
          ? `CC Number "${ccNumber}" must look like 123-45678 for AMEX.`
          : `CC Number "${ccNumber}" must look like 1234-5678 for SVB.`,
      );
    }
  }
  // The form's own check, as a backstop: nothing reaches the backend that the
  // Submit button would not have let through.
  if (errors.length === 0 && !isFormComplete(tab, form, row)) {
    errors.push("The row is incomplete.");
  }
  return errors;
}

/**
 * Payload fields that are filled in from another column rather than read
 * from their own, so a change to them is reported under that column.
 */
const DERIVED_FROM: Record<string, string> = {
  internalId: "accountNumber",
  accountClassification: "accountNumber",
  department: "accountNumber",
};

/** What a person calls a record, for the review list. */
function labelOf(tab: MasterDataTab, form: MasterDataPayload): string {
  switch (tab) {
    case "subsidiaries": {
      const f = form as SubsidiaryPayload;
      return f.legalName || f.code;
    }
    case "departments":
      return (form as DepartmentPayload).employeeDepartment;
    case "expenseTypes":
      return (form as ExpenseTypePayload).expenseType;
    case "creditCards": {
      const f = form as CreditCardPayload;
      return [f.ccProviderCode, f.ccNumber].filter(Boolean).join(" ");
    }
    case "invoiceAccountMappings": {
      const f = form as InvoiceAccountMappingPayload;
      return [f.accountNumber, ...f.engagementCodes].filter(Boolean).slice(0, 3).join(" · ");
    }
  }
}

/**
 * What would make a new row a second copy of a record already on file.
 *
 * Only a warning: some of these tables do hold two rows with the same name on
 * purpose. It is there for the common slip — an export imported back with the
 * ID column deleted, which would otherwise add the whole table a second time.
 */
function duplicateKey(tab: MasterDataTab, f: Record<string, unknown>): string | undefined {
  const k = (...parts: unknown[]) => parts.map((p) => String(p ?? "").trim().toLowerCase()).join("|");
  switch (tab) {
    case "subsidiaries":
      return k(f.code);
    case "departments":
      return k(f.employeeDepartment);
    case "expenseTypes":
      return k(f.expenseCategoryId, f.expenseType);
    case "creditCards":
      return k(f.ccProviderCode, f.ccNumber);
    case "invoiceAccountMappings":
      return undefined;
  }
}

/**
 * Which lookups a tab's import cannot do without.
 *
 * Planning against an option list that has not arrived would report every
 * GL code as "not on file", so the dialog waits for these instead.
 */
export function missingLookups(tab: MasterDataTab, lookups: Omit<ImportLookups, "existing">): string[] {
  const missing: string[] = [];
  if ((tab === "departments" || tab === "invoiceAccountMappings") && !lookups.glCodes) missing.push("GL codes");
  if (tab === "expenseTypes" && !lookups.autoComplete) missing.push("expense categories and GL codes");
  if (tab === "invoiceAccountMappings" && !lookups.costTypes) missing.push("cost types");
  if (tab === "subsidiaries" && !lookups.countries) missing.push("countries");
  return missing;
}

/**
 * Every row of the file, turned into what importing it would do.
 *
 * Nothing is sent here. The plan is shown first, and only the rows it marks
 * as a create or an update are written once the reader confirms.
 *
 * @throws MasterDataFileError when the file as a whole cannot be imported.
 */
export function planImport(tab: MasterDataTab, grid: string[][], lookups: ImportLookups): ImportPlan {
  const headerIndex = grid.findIndex((r) => r.some((c) => clean(c) !== ""));
  if (headerIndex < 0) throw new MasterDataFileError("The file has no data.");

  // Which column of the file each payload field is read from.
  const known = new Map(columnsFor(tab).map((c) => [headerKey(c.header), c]));
  const at = new Map<string, number>();
  const unknownHeaders: string[] = [];
  grid[headerIndex].forEach((h, i) => {
    const name = clean(h);
    if (!name) return;
    const col = known.get(headerKey(name));
    if (!col) unknownHeaders.push(name);
    else if (col.field) {
      if (at.has(col.field)) throw new MasterDataFileError(`The column "${col.header}" appears twice.`);
      at.set(col.field, i);
    }
  });
  const fieldColumns = [...at.keys()].filter((f) => f !== "id");
  if (fieldColumns.length === 0) {
    const expected = importTemplate(tab).headers.join(", ");
    throw new MasterDataFileError(
      `None of the columns match this table. The first row should be the headers: ${expected}.` +
        (unknownHeaders.length ? ` Found: ${unknownHeaders.slice(0, 6).join(", ")}.` : ""),
    );
  }

  const body = grid
    .map((cells, i) => ({ cells, line: i + 1 }))
    .slice(headerIndex + 1)
    .filter(({ cells }) => cells.some((c) => clean(c) !== ""));
  if (body.length === 0) throw new MasterDataFileError("The file has headers but no rows.");
  if (body.length > MAX_IMPORT_ROWS) {
    throw new MasterDataFileError(
      `The file has ${body.length.toLocaleString()} rows. ` +
        `Import at most ${MAX_IMPORT_ROWS.toLocaleString()} at a time.`,
    );
  }

  const byId = new Map(lookups.existing.map((r) => [r.id, r]));
  const existingKeys = new Map<string, number>();
  for (const r of lookups.existing) {
    const key = duplicateKey(tab, initialFormData(tab, r) as unknown as Record<string, unknown>);
    if (key) existingKeys.set(key, r.id);
  }
  const seenIds = new Map<number, number>();
  const newKeys = new Map<string, number>();
  // A column missing from the file is fine on an update, which keeps the
  // record's own value. A create starts from a blank form instead, so the
  // same missing column surfaces as "… is required" on that row.
  const actions: ImportAction[] = body.map(({ cells, line }): ImportAction => {
    const cell = (field: string) => {
      const i = at.get(field);
      return i === undefined ? undefined : clean(cells[i]);
    };
    const errors: string[] = [];
    const rawId = cell("id") ?? "";
    let row: MasterDataRow | undefined;
    if (rawId !== "") {
      const id = /^\d+$/.test(rawId) ? Number(rawId) : NaN;
      row = Number.isNaN(id) ? undefined : byId.get(id);
      if (!row) {
        return {
          kind: "invalid",
          line,
          label: rawId,
          errors: [`No record with ID "${rawId}". Leave the ID blank to add a new record.`],
        };
      }
      const earlier = seenIds.get(id);
      if (earlier !== undefined) {
        return {
          kind: "invalid",
          line,
          label: labelOf(tab, initialFormData(tab, row)),
          errors: [`ID ${id} is already on row ${earlier}. Each record can be changed once per import.`],
        };
      }
      seenIds.set(id, line);
    }

    const form = buildForm(tab, cell, row, lookups, errors);
    const label = labelOf(tab, form) || (row ? String(row.id) : `Row ${line}`);
    if (errors.length === 0) errors.push(...formErrors(tab, form, row));
    if (errors.length > 0) return { kind: "invalid", line, label, errors };

    if (row) {
      const patch = changedFields(row, form);
      const fields = Object.keys(patch);
      if (fields.length === 0) return { kind: "unchanged", line, label, id: row.id };
      return {
        kind: "update",
        line,
        label,
        id: row.id,
        patch,
        fields: [...new Set(fields.map((f) => headerOf(tab, DERIVED_FROM[f] ?? f)))],
      };
    }

    const warnings: string[] = [];
    const key = duplicateKey(tab, form as unknown as Record<string, unknown>);
    if (key) {
      const onFile = existingKeys.get(key);
      if (onFile !== undefined) {
        warnings.push(`Looks like ID ${onFile}, already on file. Put its ID in the row to update it instead.`);
      }
      const earlier = newKeys.get(key);
      if (earlier !== undefined) warnings.push(`Same as the new record on row ${earlier}.`);
      else newKeys.set(key, line);
    }
    return { kind: "create", line, label, payload: form, warnings };
  });

  const counts = { create: 0, update: 0, unchanged: 0, invalid: 0 };
  actions.forEach((a) => counts[a.kind]++);
  return { actions, counts };
}
