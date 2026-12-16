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

import {
  changedFields,
  EITHER_OR_GROUPS,
  initialFormData,
  invalidEngagementCodes,
  isCreditCardNumberValid,
  isFormComplete,
  OPTIONAL_FIELDS,
} from "./masterDataForm";
import { columnsFor, headingKey, headingOf, importHeadings } from "./masterDataTransferColumns";
import { MasterDataFileError, SheetCellError, type SheetRow } from "./masterDataTransferFile";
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

/** Rows one import may carry. Every change is its own request, in order. */
export const MAX_IMPORT_ROWS = 2000;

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

/** What importing one row would do. */
export type ImportAction =
  | (ActionBase & { kind: "create"; payload: MasterDataPayload; warnings: string[] })
  | (ActionBase & { kind: "update"; id: number; patch: Partial<MasterDataPayload>; fields: string[] })
  | (ActionBase & { kind: "unchanged"; id: number })
  | (ActionBase & { kind: "invalid"; errors: string[] });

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
const sameIgnoringCase = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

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
  if (current && sameIgnoringCase(text, current.label)) return { id: current.id };
  const matches = options.filter((o) => sameIgnoringCase(o.label, text));
  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length > 1) {
    const kept = current && matches.find((m) => m.id === current.id);
    if (kept) return { id: kept.id };
    return { error: `${what} "${text}" matches more than one record. Set it from the form instead.` };
  }
  return { error: `${what} "${text}" is not one on file.` };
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
    errors.push(`Status must be "active" or "inactive", not "${raw}".`);
    return undefined;
  }
  if (isCreate && v === MASTER_DATA_STATUS.inactive) {
    errors.push("A new record is always added as active. Add it, then set it inactive.");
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
  lookups: ImportLookups,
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
    options: LabelledId[],
    current: { id: number; label: string } | undefined,
  ) => {
    const v = cell(field);
    if (v === undefined) return;
    if (v === "") {
      form[field] = 0;
      return;
    }
    const found = resolveId(v, options, current, what);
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
        else errors.push(`${headingOf(tab, "taxCodeInternalId")} must be a positive whole number, not "${taxId}".`);
      }
      const country = cell("country");
      if (country === "") form.country = "";
      else if (country !== undefined) {
        const known = Object.keys(lookups.countries ?? {}).find((c) => sameIgnoringCase(c, country));
        if (known) form.country = known;
        else if (r && sameIgnoringCase(r.country, country)) form.country = r.country;
        else errors.push(`Country "${country}" is not one the subsidiary form offers.`);
      }
      break;
    }
    case "departments": {
      const r = row as Department | undefined;
      ["employeeDepartment", "engagementCode"].forEach(setText);
      setResolvedId(
        "glCodeId",
        "GL code",
        (lookups.glCodes ?? []).map((g) => ({ id: g.id, label: g.glCode })),
        r ? { id: r.glCodeId, label: r.glCode } : undefined,
      );
      break;
    }
    case "expenseTypes": {
      const r = row as ExpenseType | undefined;
      ["expenseType", "expenseTypeDescription"].forEach(setText);
      ["engagementCodes", "engagementCodeSuffixes"].forEach(setList);
      setResolvedId(
        "expenseCategoryId",
        "Expense category",
        lookups.autoComplete?.expenseCategoryIds ?? [],
        r ? { id: r.expenseCategoryId, label: r.expenseCategory } : undefined,
      );
      setResolvedId(
        "glCodeId",
        "GL code",
        lookups.autoComplete?.glCodeIds ?? [],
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
        else errors.push(`CC Provider Code must be ${CREDIT_CARD_PROVIDERS.join(" or ")}, not "${provider}".`);
      }
      /** The directory's own spelling of an address, or undefined when it is not on file. */
      const directoryEmail = (email: string) => lookups.employeeEmails?.find((e) => sameIgnoringCase(e, email));
      const employee = cell("employeeEmail");
      if (employee !== undefined) {
        if (r && sameIgnoringCase(r.employeeEmail, employee)) form.employeeEmail = r.employeeEmail;
        else if (employee === "") form.employeeEmail = "";
        else {
          const found = directoryEmail(employee);
          if (found) form.employeeEmail = found;
          else errors.push(`Employee Email "${employee}" is not an employee on file.`);
        }
      }
      const leads = cell("leadEmails");
      if (leads !== undefined) {
        const stored = r?.leadEmails ?? [];
        const values: string[] = [];
        const notOnFile: string[] = [];
        for (const e of splitListCell(leads)) {
          const found = stored.find((s) => sameIgnoringCase(s, e)) ?? directoryEmail(e);
          if (found) values.push(found);
          else notOnFile.push(e);
        }
        if (notOnFile.length > 0) errors.push(`Lead Emails not on file: ${notOnFile.join(", ")}.`);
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
        const matches = gl === "" ? [] : (lookups.glCodes ?? []).filter((g) => sameIgnoringCase(g.glCode, gl));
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
        } else if (matches.length > 1) {
          errors.push(`GL code "${gl}" matches more than one account. Set it from the form instead.`);
        } else {
          errors.push(`GL code "${gl}" is not one on file.`);
        }
      }
      setResolvedId(
        "invCostTypeId",
        "Cost type",
        (lookups.costTypes ?? []).map((c) => ({ id: c.id, label: c.name })),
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
 * Fields an import may leave blank on top of the form's own optional ones.
 *
 * Status, because only an edit carries one and a blank cell leaves it as it
 * is; and on mappings the two account fields that come with the GL code,
 * which a legacy row may hold blank.
 */
const IMPORT_OPTIONAL_EXTRAS: Record<MasterDataTab, readonly string[]> = {
  subsidiaries: [],
  departments: [],
  expenseTypes: ["status"],
  creditCards: ["status"],
  invoiceAccountMappings: ["status", "internalId", "accountClassification"],
};

/** Whether a form value counts as not filled in. */
const isBlankValue = (v: unknown) =>
  Array.isArray(v) ? v.length === 0 : typeof v === "number" ? v === 0 : String(v ?? "").trim() === "";

/** What is wrong with a finished form, in the sheet's own words. */
function formErrors(tab: MasterDataTab, form: MasterDataPayload, row: MasterDataRow | undefined): string[] {
  const errors: string[] = [];
  const values = form as unknown as Record<string, unknown>;
  const optional = [...OPTIONAL_FIELDS[tab], ...IMPORT_OPTIONAL_EXTRAS[tab]];
  const groups = EITHER_OR_GROUPS[tab];
  for (const [key, value] of Object.entries(values)) {
    if (optional.includes(key) || groups.some((g) => g.includes(key))) continue;
    if (isBlankValue(value)) errors.push(`${headingOf(tab, key)} is required.`);
  }
  for (const group of groups) {
    if (group.every((k) => isBlankValue(values[k]))) {
      errors.push(`Fill in at least one of ${group.map((k) => headingOf(tab, k)).join(" or ")}.`);
    }
  }
  // Only where the form checks it too, so an import accepts what the form does.
  if (tab === "invoiceAccountMappings") {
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

/** Payload fields filled in from another column, so a change to them is reported under that column. */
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
 * The fields that would make a new row a second copy of a record on file.
 *
 * Only a warning: some of these tables do hold two rows with the same name on
 * purpose. It is there for the common slip — an export imported back with the
 * ID column deleted, which would otherwise add the whole table a second time.
 */
function duplicateKey(tab: MasterDataTab, f: Record<string, unknown>): string | undefined {
  const keyOf = (...parts: unknown[]) => parts.map((p) => String(p ?? "").trim().toLowerCase()).join("|");
  switch (tab) {
    case "subsidiaries":
      return keyOf(f.code);
    case "departments":
      return keyOf(f.employeeDepartment);
    case "expenseTypes":
      return keyOf(f.expenseCategoryId, f.expenseType);
    case "creditCards":
      return keyOf(f.ccProviderCode, f.ccNumber);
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
      if (indexByField.has(col.field)) throw new MasterDataFileError(`The column "${col.header}" appears twice.`);
      indexByField.set(col.field, i);
    }
  });
  const expected = importHeadings(tab).join(", ");
  if (unknown.length > 0) {
    throw new MasterDataFileError(
      `These columns are not part of ${MASTER_DATA_LABELS[tab]}: ${unknown.slice(0, 6).join(", ")}. ` +
        `Check the file is an export of this table, or fix the headings. This table's columns are: ${expected}.`,
    );
  }
  if ([...indexByField.keys()].every((f) => f === "id")) {
    throw new MasterDataFileError(`The first row should be the headers: ${expected}.`);
  }
  return indexByField;
}

/** Why a row with the wrong number of values is refused. */
const WIDTH_MISMATCH_ERROR = {
  short:
    "This row has fewer values than the header row. " +
    "A comma is missing, so its values may be in the wrong columns.",
  long:
    "This row has more values than the header row. A value with a comma in it needs quotes, " +
    'like "Travel, meals".',
} as const;

/**
 * Every row of the file, turned into what importing it would do.
 *
 * Nothing is sent here. Actions come back in file order, which is the order
 * they are written in.
 *
 * @throws MasterDataFileError when the file as a whole cannot be imported.
 */
export function planImport(tab: MasterDataTab, rows: SheetRow[], lookups: ImportLookups): ImportPlan {
  const populated = rows.filter((r) => r.cells.some((c) => c instanceof SheetCellError || cellAsText(c) !== ""));
  if (populated.length === 0) throw new MasterDataFileError("The file has no data.");
  const [header, ...body] = populated;
  const indexByField = columnIndexByField(tab, header);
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
  const actions = body.map(({ cells, line, widthMismatch }): ImportAction => {
    if (widthMismatch) {
      return { kind: "invalid", line, label: `Row ${line}`, errors: [WIDTH_MISMATCH_ERROR[widthMismatch]] };
    }
    const errors: string[] = [];
    /** The trimmed text in a field's column, or undefined when the file has no such column. */
    const cell = (field: string): string | undefined => {
      const i = indexByField.get(field);
      if (i === undefined) return undefined;
      const c = cells[i];
      if (c instanceof SheetCellError) {
        errors.push(
          `${headingOf(tab, field)} holds the spreadsheet error ${c.code} in cell ${columnLetter(i)}${line}. ` +
            "Fix the cell, or clear it to clear the field.",
        );
        return undefined;
      }
      return (c ?? "").trim();
    };

    const rawId = cell("id") ?? "";
    let row: MasterDataRow | undefined;
    if (rawId !== "") {
      const id = parsePositiveInteger(rawId);
      row = id === undefined ? undefined : byId.get(id);
      if (id === undefined || !row) {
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
        fields: [...new Set(fields.map((f) => headingOf(tab, DERIVED_FROM[f] ?? f)))],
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
