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

// What importing a CSV into a master-data table would do, row by row.
//
// There is no bulk endpoint. Every option list a form resolves a name against
// is already loaded by the screens, so a row is turned into exactly the
// payload the Add or Edit form would have sent, and written through the same
// per-record endpoints with the same rules.
//
// A row with an ID updates that record with only the fields that changed; a
// row without one adds a new record. A column left out of the file leaves that
// field as it is, so a sheet of just "ID" and "Status" is a bulk retire.

import { changedFields, formProblems, initialFormData, type FormProblem } from "./masterDataForm";
import { columnsFor, headingKey, headingOf, importHeadings } from "./masterDataTransferColumns";
import { MasterDataFileError, SheetCellError, type SheetRow } from "./masterDataTransferFile";
import { MASTER_DATA_TRANSFER_COPY } from "./masterDataUiText";
import {
  CREDIT_CARD_PROVIDERS,
  MASTER_DATA_LABELS,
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

/** The messages a file or a row is refused with. */
const FILE_COPY = MASTER_DATA_TRANSFER_COPY.file;
const ROW_COPY = MASTER_DATA_TRANSFER_COPY.row;

/** Rows one import may carry. Every change is its own request, in order. */
export const MAX_IMPORT_ROWS = 2000;

/** Unknown headings named in the refusal; the rest are left out so it stays readable. */
const MAX_UNKNOWN_HEADINGS_LISTED = 6;

/** Fields joined into a mapping's label in the review list. */
const MAX_LABEL_PARTS = 3;

/** Everything an import resolves names against. Absent = not loaded. */
export interface ImportLookups {
  /** Every record on the tab, not only the page or filter on screen. */
  existing: MasterDataRow[];
  /** The GL code list, for departments and mappings. */
  glCodes?: GlCode[];
  /** Expense categories and GL codes, for expense types. */
  autoComplete?: ExpenseTypeAutoComplete;
  /** Cost types, for mappings. */
  costTypes?: InvoiceCostType[];
  /** Country name → currency, for subsidiaries. */
  countries?: Readonly<Record<string, string>>;
  /** The employee directory, for credit cards. */
  employeeEmails?: string[];
}

/** What every import action carries. */
interface ActionBase {
  /** The row's line number in the file. */
  line: number;
  /** What a person would call the record: its expense type, card number, …. */
  label: string;
}

/** A row without an ID, to be added as a new record. */
export interface CreateAction extends ActionBase {
  kind: "create";
  /** The body of the POST, as the Add form would send it. */
  payload: MasterDataPayload;
  /** Reasons to look twice that do not stop the row, such as a likely duplicate. */
  warnings: string[];
}

/** A row whose ID names a record it changes. */
export interface UpdateAction extends ActionBase {
  kind: "update";
  /** The record the PATCH is addressed to. */
  id: number;
  /** Only the fields that differ from the record. */
  patch: Partial<MasterDataPayload>;
  /** The headings of the changed columns, for the review list. */
  fields: string[];
}

/** A row whose ID names a record it already matches. */
export interface UnchangedAction extends ActionBase {
  kind: "unchanged";
  /** The record the row matches. */
  id: number;
}

/** A row that cannot be imported. */
export interface InvalidAction extends ActionBase {
  kind: "invalid";
  /** Why, one sentence each, in the sheet's own words. */
  errors: string[];
}

/** What importing one row would do. */
export type ImportAction = CreateAction | UpdateAction | UnchangedAction | InvalidAction;

/** Every row's action, in file order, and how many there are of each kind. */
export interface ImportPlan {
  /** One action per row, in file order — the order they are written in. */
  actions: ImportAction[];
  /** How many actions there are of each kind. */
  counts: Record<ImportAction["kind"], number>;
}

/** Each lookup an import can wait on, under the name the dialog shows. */
export const LOOKUP_NAMES = {
  glCodes: "GL codes",
  expenseOptions: "expense categories and GL codes",
  costTypes: "cost types",
  countries: "countries",
  employeeEmails: "employee emails",
} as const;

/** One of the `LOOKUP_NAMES`. */
export type LookupName = (typeof LOOKUP_NAMES)[keyof typeof LOOKUP_NAMES];

/**
 * The lookups a tab's import cannot be planned without that have not arrived.
 *
 * Planning against a missing option list would report every GL code as "not
 * on file", or could not tell a real employee address from a typo.
 */
export function missingLookups(tab: MasterDataTab, lookups: Omit<ImportLookups, "existing">): LookupName[] {
  const missing: LookupName[] = [];
  if ((tab === "departments" || tab === "invoiceAccountMappings") && !lookups.glCodes) {
    missing.push(LOOKUP_NAMES.glCodes);
  }
  if (tab === "expenseTypes" && !lookups.autoComplete) missing.push(LOOKUP_NAMES.expenseOptions);
  if (tab === "invoiceAccountMappings" && !lookups.costTypes) missing.push(LOOKUP_NAMES.costTypes);
  if (tab === "subsidiaries" && !lookups.countries) missing.push(LOOKUP_NAMES.countries);
  if (tab === "creditCards" && !lookups.employeeEmails) missing.push(LOOKUP_NAMES.employeeEmails);
  return missing;
}

// ---- Lookups, indexed once per file ---------------------------------------------

/** A name as it is matched: trimmed and lower-cased. */
const nameKey = (name: string) => name.trim().toLowerCase();

/** Groups items by the name key of their label, keeping every item that shares one. */
function indexByName<T>(items: readonly T[], labelOf: (item: T) => string): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const key = nameKey(labelOf(item));
    index.set(key, [...(index.get(key) ?? []), item]);
  }
  return index;
}

/** The lookups as maps by name, built once rather than scanned for every row. */
interface IndexedLookups {
  /** GL codes by code, for mappings, which take the whole account. */
  glCodes: Map<string, GlCode[]>;
  /** GL code ids by code, for departments. */
  glCodeIds: Map<string, LabelledId[]>;
  /** Expense categories by name. */
  expenseCategories: Map<string, LabelledId[]>;
  /** Expense-type GL codes by code. */
  expenseGlCodes: Map<string, LabelledId[]>;
  /** Cost types by name. */
  costTypes: Map<string, LabelledId[]>;
  /** Country names by name key, in the spelling the form offers. */
  countries: Map<string, string>;
  /** Employee addresses by name key, in the directory's spelling. */
  employeeEmails: Map<string, string>;
}

/** Builds the `IndexedLookups` for one import. */
function indexLookups(lookups: ImportLookups): IndexedLookups {
  return {
    glCodes: indexByName(lookups.glCodes ?? [], (g) => g.glCode),
    glCodeIds: indexByName(
      (lookups.glCodes ?? []).map((g) => ({ id: g.id, label: g.glCode })),
      (o) => o.label,
    ),
    expenseCategories: indexByName(lookups.autoComplete?.expenseCategoryIds ?? [], (o) => o.label),
    expenseGlCodes: indexByName(lookups.autoComplete?.glCodeIds ?? [], (o) => o.label),
    costTypes: indexByName(
      (lookups.costTypes ?? []).map((c) => ({ id: c.id, label: c.name })),
      (o) => o.label,
    ),
    countries: new Map(Object.keys(lookups.countries ?? {}).map((c) => [nameKey(c), c])),
    employeeEmails: new Map((lookups.employeeEmails ?? []).map((e) => [nameKey(e), e])),
  };
}

// ---- Reading one cell ---------------------------------------------------------

/** A spreadsheet's column letter: "A", …, "Z", "AA" for a 0-based index. */
function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * A positive whole number, or undefined when the text is not one that a
 * JavaScript number holds exactly — a digit string past 2^53 would round to a
 * neighbouring value and could address the wrong record.
 */
function parsePositiveInteger(text: string): number | undefined {
  if (!/^\d+$/.test(text)) return undefined;
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

/** A list cell split into its values, trimmed and without repeats. */
function splitListCell(raw: string): string[] {
  const seen = new Set<string>();
  return raw
    .split(/[,;\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(s) && seen.add(s));
}

/** Whether two names are the same, ignoring case and surrounding spaces. */
const sameIgnoringCase = (a: string, b: string) => nameKey(a) === nameKey(b);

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
  optionsByName: Map<string, LabelledId[]>,
  current: { id: number; label: string } | undefined,
  what: string,
): { id: number } | { error: string } {
  if (current && sameIgnoringCase(text, current.label)) return { id: current.id };
  const matches = optionsByName.get(nameKey(text)) ?? [];
  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length > 1) {
    const kept = current && matches.find((m) => m.id === current.id);
    if (kept) return { id: kept.id };
    return { error: ROW_COPY.ambiguous(what, text) };
  }
  return { error: ROW_COPY.notOnFile(what, text) };
}

/**
 * The status an edit should carry, or undefined to leave it as it is.
 *
 * Only an edit carries one: a new record is always created active, and the
 * backend refuses the field on a create, so "inactive" on a new row is an
 * error rather than something silently dropped.
 */
function parseStatus(raw: string, isCreate: boolean, errors: string[]): string | undefined {
  const v = raw.toLowerCase();
  if (v === "") return undefined;
  if (v !== MASTER_DATA_STATUS.active && v !== MASTER_DATA_STATUS.inactive) {
    errors.push(ROW_COPY.badStatus(raw));
    return undefined;
  }
  if (isCreate && v === MASTER_DATA_STATUS.inactive) {
    errors.push(ROW_COPY.newIsActive);
    return undefined;
  }
  return isCreate ? undefined : v;
}

// ---- One row → one form ---------------------------------------------------------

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
  lookups: IndexedLookups,
  errors: string[],
): MasterDataPayload {
  const isCreate = !row;
  const form = initialFormData(tab, row) as unknown as Record<string, unknown>;
  /** Copies a text cell into its field. */
  const setText = (field: string) => {
    const v = cell(field);
    if (v !== undefined) form[field] = v;
  };
  /** Copies a list cell into its field. */
  const setList = (field: string) => {
    const v = cell(field);
    if (v !== undefined) form[field] = splitListCell(v);
  };
  /** Resolves a name cell to its id field; blank clears it to "nothing chosen". */
  const setResolvedId = (
    field: string,
    what: string,
    optionsByName: Map<string, LabelledId[]>,
    current: { id: number; label: string } | undefined,
  ) => {
    const v = cell(field);
    if (v === undefined) return;
    if (v === "") {
      form[field] = 0;
      return;
    }
    const found = resolveId(v, optionsByName, current, what);
    if ("id" in found) form[field] = found.id;
    else errors.push(found.error);
  };
  /** Copies the Status cell, when the row may carry one. */
  const setStatus = () => {
    const v = cell("status");
    if (v === undefined) return;
    const s = parseStatus(v, isCreate, errors);
    if (s !== undefined) form.status = s;
  };

  switch (tab) {
    case "subsidiaries": {
      const r = row as Subsidiary | undefined;
      ["legalName", "code", "taxCode"].forEach(setText);
      const taxId = cell("taxCodeInternalId");
      if (taxId !== undefined) {
        const n = parsePositiveInteger(taxId);
        if (taxId === "") form.taxCodeInternalId = 0;
        else if (n !== undefined) form.taxCodeInternalId = n;
        else errors.push(ROW_COPY.notPositiveInteger(headingOf(tab, "taxCodeInternalId"), taxId));
      }
      const country = cell("country");
      if (country === "") form.country = "";
      else if (country !== undefined) {
        const known = lookups.countries.get(nameKey(country));
        if (known) form.country = known;
        else if (r && sameIgnoringCase(r.country, country)) form.country = r.country;
        else errors.push(ROW_COPY.unknownCountry(country));
      }
      break;
    }
    case "departments": {
      const r = row as Department | undefined;
      ["employeeDepartment", "engagementCode"].forEach(setText);
      setResolvedId("glCodeId", "GL code", lookups.glCodeIds, r ? { id: r.glCodeId, label: r.glCode } : undefined);
      break;
    }
    case "expenseTypes": {
      const r = row as ExpenseType | undefined;
      ["expenseType", "expenseTypeDescription"].forEach(setText);
      ["engagementCodes", "engagementCodeSuffixes"].forEach(setList);
      setResolvedId(
        "expenseCategoryId",
        "Expense category",
        lookups.expenseCategories,
        r ? { id: r.expenseCategoryId, label: r.expenseCategory } : undefined,
      );
      setResolvedId(
        "glCodeId",
        "GL code",
        lookups.expenseGlCodes,
        r ? { id: r.glCodeId, label: r.glCode } : undefined,
      );
      setStatus();
      break;
    }
    case "creditCards": {
      const r = row as CreditCard | undefined;
      ["ccNumber", "comment"].forEach(setText);
      const provider = cell("ccProviderCode");
      if (provider !== undefined) {
        const known = CREDIT_CARD_PROVIDERS.find((p) => sameIgnoringCase(p, provider));
        if (known) form.ccProviderCode = known;
        else if (provider === "") form.ccProviderCode = "";
        else errors.push(ROW_COPY.badProvider(CREDIT_CARD_PROVIDERS, provider));
      }
      const employee = cell("employeeEmail");
      if (employee !== undefined) {
        if (r && sameIgnoringCase(r.employeeEmail, employee)) form.employeeEmail = r.employeeEmail;
        else if (employee === "") form.employeeEmail = "";
        else {
          const found = lookups.employeeEmails.get(nameKey(employee));
          if (found) form.employeeEmail = found;
          else errors.push(ROW_COPY.employeeNotOnFile(employee));
        }
      }
      const leads = cell("leadEmails");
      if (leads !== undefined) {
        const storedLeads = new Map((r?.leadEmails ?? []).map((e) => [nameKey(e), e]));
        const values: string[] = [];
        const notOnFile: string[] = [];
        for (const e of splitListCell(leads)) {
          const found = storedLeads.get(nameKey(e)) ?? lookups.employeeEmails.get(nameKey(e));
          if (found) values.push(found);
          else notOnFile.push(e);
        }
        if (notOnFile.length > 0) errors.push(ROW_COPY.leadsNotOnFile(notOnFile));
        form.leadEmails = values;
      }
      setStatus();
      break;
    }
    case "invoiceAccountMappings": {
      const r = row as InvoiceAccountMapping | undefined;
      ["engagementCodes", "engagementCodeSuffixes"].forEach(setList);
      const gl = cell("accountNumber");
      if (gl !== undefined && !(r && sameIgnoringCase(r.accountNumber, gl))) {
        // As in the form, the account name, internal ID and department all
        // come with the GL code and cannot be set apart from it.
        const matches = gl === "" ? [] : (lookups.glCodes.get(nameKey(gl)) ?? []);
        if (gl === "") {
          Object.assign(form, { accountNumber: "", accountClassification: "", internalId: "", department: "" });
        } else if (matches.length === 1) {
          const g = matches[0];
          Object.assign(form, {
            accountNumber: g.glCode,
            accountClassification: g.glAccountName,
            internalId: String(g.internalId),
            department: g.costCenter ?? "",
          });
        } else {
          errors.push(matches.length > 1 ? ROW_COPY.ambiguous("GL code", gl) : ROW_COPY.notOnFile("GL code", gl));
        }
      }
      setResolvedId(
        "invCostTypeId",
        "Cost type",
        lookups.costTypes,
        r ? { id: r.invCostTypeId, label: r.costType } : undefined,
      );
      setStatus();
      break;
    }
  }
  return form as unknown as MasterDataPayload;
}

// ---- Checking a finished form ---------------------------------------------------

/**
 * Fields an existing record may keep blank although the form requires them:
 * the two account fields a legacy mapping can hold empty. A status-only edit
 * of such a mapping must not be refused over them. A new mapping still needs
 * both, and gets them from its GL code.
 */
const LEGACY_BLANK_FIELDS: Partial<Record<MasterDataTab, readonly string[]>> = {
  invoiceAccountMappings: ["internalId", "accountClassification"],
};

/** One form problem as a sentence in the sheet's own words. */
function describeProblem(tab: MasterDataTab, problem: FormProblem): string {
  switch (problem.kind) {
    case "required":
      return ROW_COPY.required(headingOf(tab, problem.field));
    case "eitherOr":
      return ROW_COPY.eitherOr(problem.fields.map((f) => headingOf(tab, f)));
    case "engagementCodes":
      return ROW_COPY.badEngagementCodes(problem.codes);
    case "ccNumber":
      return ROW_COPY.badCardNumber(problem.provider, problem.number);
  }
}

/** What stops a finished form from being sent, as the Submit button would judge it. */
function formErrors(tab: MasterDataTab, form: MasterDataPayload, row: MasterDataRow | undefined): string[] {
  const alsoOptional = row ? (LEGACY_BLANK_FIELDS[tab] ?? []) : [];
  return formProblems(tab, form, row, alsoOptional).map((p) => describeProblem(tab, p));
}

/** Payload fields filled in from another column, so a change to them is reported under that column. */
const DERIVED_FROM: Record<string, string> = {
  internalId: "accountNumber",
  accountClassification: "accountNumber",
  department: "accountNumber",
};

/** What a person calls a record, for the review list. */
function recordLabel(tab: MasterDataTab, form: MasterDataPayload): string {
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
      return [f.accountNumber, ...f.engagementCodes].filter(Boolean).slice(0, MAX_LABEL_PARTS).join(" · ");
    }
  }
}

/**
 * The fields that would make a new row a second copy of a record on file,
 * joined into one comparable string.
 *
 * Only a warning: some of these tables do hold two rows with the same name on
 * purpose. It is there for the common slip — an export imported back with the
 * ID column deleted, which would otherwise add the whole table a second time.
 */
function duplicateKey(tab: MasterDataTab, f: Record<string, unknown>): string | undefined {
  const joinKey = (...parts: unknown[]) => parts.map((p) => nameKey(String(p ?? ""))).join("|");
  switch (tab) {
    case "subsidiaries":
      return joinKey(f.code);
    case "departments":
      return joinKey(f.employeeDepartment);
    case "expenseTypes":
      return joinKey(f.expenseCategoryId, f.expenseType);
    case "creditCards":
      return joinKey(f.ccProviderCode, f.ccNumber);
    case "invoiceAccountMappings":
      return undefined;
  }
}

// ---- The whole file ---------------------------------------------------------------

/** A cell as trimmed text; an error cell reads as blank here. */
const cellAsText = (c: unknown) => (typeof c === "string" ? c.trim() : "");

/**
 * Which column of the file each payload field is read from.
 *
 * Every heading has to be one of this table's own. A heading from another
 * table — an Expense Types export opened on the mappings tab, say — would
 * otherwise drop out quietly while ID and GL Code still matched, and the
 * import would rewrite unrelated records.
 */
function columnIndexByField(tab: MasterDataTab, header: SheetRow): Map<string, number> {
  const known = new Map(columnsFor(tab).map((c) => [headingKey(c.header), c]));
  const indexByField = new Map<string, number>();
  const unknown: string[] = [];
  header.cells.forEach((h, i) => {
    const name = cellAsText(h);
    if (!name) return;
    const col = known.get(headingKey(name));
    if (!col) unknown.push(name);
    else if (col.field) {
      if (indexByField.has(col.field)) throw new MasterDataFileError(FILE_COPY.columnTwice(col.header));
      indexByField.set(col.field, i);
    }
  });
  const expected = importHeadings(tab);
  if (unknown.length > 0) {
    throw new MasterDataFileError(
      FILE_COPY.unknownColumns(MASTER_DATA_LABELS[tab], unknown.slice(0, MAX_UNKNOWN_HEADINGS_LISTED), expected),
    );
  }
  if ([...indexByField.keys()].every((f) => f === "id")) {
    throw new MasterDataFileError(FILE_COPY.headersExpected(expected));
  }
  return indexByField;
}

/**
 * Every row of the file, turned into what importing it would do.
 *
 * Nothing is sent here. Actions come back in file order, which is the order
 * they are written in.
 *
 * @throws MasterDataFileError when the file as a whole cannot be imported.
 */
export function planImport(tab: MasterDataTab, rows: SheetRow[], lookups: ImportLookups): ImportPlan {
  const nonBlankRows = rows.filter((r) => r.cells.some((c) => c instanceof SheetCellError || cellAsText(c) !== ""));
  if (nonBlankRows.length === 0) throw new MasterDataFileError(FILE_COPY.noData);
  const [header, ...dataRows] = nonBlankRows;
  const indexByField = columnIndexByField(tab, header);
  if (dataRows.length === 0) throw new MasterDataFileError(FILE_COPY.noRows);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new MasterDataFileError(FILE_COPY.tooManyRows(dataRows.length, MAX_IMPORT_ROWS));
  }

  const indexed = indexLookups(lookups);
  const recordsById = new Map(lookups.existing.map((r) => [r.id, r]));
  const idByDuplicateKey = new Map<string, number>();
  for (const r of lookups.existing) {
    const key = duplicateKey(tab, initialFormData(tab, r) as unknown as Record<string, unknown>);
    if (key) idByDuplicateKey.set(key, r.id);
  }
  const lineById = new Map<number, number>();
  const lineByNewKey = new Map<string, number>();

  // A column missing from the file is fine on an update, which keeps the
  // record's own value. A create starts from a blank form instead, so the
  // same missing column surfaces as "… is required" on that row.
  const actions = dataRows.map(({ cells, line, widthMismatch }): ImportAction => {
    if (widthMismatch) {
      const error = widthMismatch === "short" ? ROW_COPY.fewerValues : ROW_COPY.moreValues;
      return { kind: "invalid", line, label: MASTER_DATA_TRANSFER_COPY.rowLabel(line), errors: [error] };
    }
    const errors: string[] = [];
    /** The trimmed text in a field's column, or undefined when the file has no such column. */
    const cell = (field: string): string | undefined => {
      const i = indexByField.get(field);
      if (i === undefined) return undefined;
      const c = cells[i];
      if (c instanceof SheetCellError) {
        errors.push(ROW_COPY.cellError(headingOf(tab, field), c.code, `${columnLetter(i)}${line}`));
        return undefined;
      }
      return (c ?? "").trim();
    };

    const rawId = cell("id") ?? "";
    let row: MasterDataRow | undefined;
    if (rawId !== "") {
      const id = parsePositiveInteger(rawId);
      row = id === undefined ? undefined : recordsById.get(id);
      if (id === undefined || !row) {
        return { kind: "invalid", line, label: rawId, errors: [ROW_COPY.noSuchId(rawId)] };
      }
      const earlier = lineById.get(id);
      if (earlier !== undefined) {
        const label = recordLabel(tab, initialFormData(tab, row));
        return { kind: "invalid", line, label, errors: [ROW_COPY.idTwice(id, earlier)] };
      }
      lineById.set(id, line);
    }

    const form = buildForm(tab, cell, row, indexed, errors);
    const label = recordLabel(tab, form) || (row ? String(row.id) : MASTER_DATA_TRANSFER_COPY.rowLabel(line));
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
        fields: [...new Set(fields.map((f) => headingOf(tab, DERIVED_FROM[f] ?? f)))],
      };
    }

    const warnings: string[] = [];
    const key = duplicateKey(tab, form as unknown as Record<string, unknown>);
    if (key) {
      const onFile = idByDuplicateKey.get(key);
      if (onFile !== undefined) warnings.push(ROW_COPY.looksLikeExisting(onFile));
      const earlier = lineByNewKey.get(key);
      if (earlier !== undefined) warnings.push(ROW_COPY.sameAsRow(earlier));
      else lineByNewKey.set(key, line);
    }
    return { kind: "create", line, label, payload: form, warnings };
  });

  const counts = { create: 0, update: 0, unchanged: 0, invalid: 0 };
  actions.forEach((a) => counts[a.kind]++);
  return { actions, counts };
}
