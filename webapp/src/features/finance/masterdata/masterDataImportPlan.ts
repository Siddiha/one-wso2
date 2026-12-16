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

// What importing a sheet into a master-data table would do, row by row.
//
// There is no bulk endpoint, and none is needed: every option list a form
// resolves a name against (GL codes, expense categories, cost types,
// countries, employee emails) is already pulled by the screens, so a row can
// be turned into exactly the payload the Add or Edit form would have sent and
// written through the same per-record endpoints. That keeps every rule the
// forms enforce in force for an import as well.
//
// A row with an ID updates that record with only the fields that changed; a
// row without one adds a new record. A column left out of the file entirely
// leaves that field as it is, so a sheet of just "ID" and "Status" is a bulk
// retire.

import {
  changedFields,
  initialFormData,
  invalidEngagementCodes,
  isCreditCardNumberValid,
  isFormComplete,
} from "./masterDataForm";
import { columnsFor, headerKey, headerOf, importTemplate } from "./masterDataTransferColumns";
import { MasterDataFileError, SheetCellError, type SheetRow } from "./masterDataTransferFile";
import {
  CREDIT_CARD_PROVIDERS,
  MASTER_DATA_STATUS,
  MASTER_DATA_LABELS,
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
  glCodes?: GlCode[];
  autoComplete?: ExpenseTypeAutoComplete;
  costTypes?: InvoiceCostType[];
  /** Country name → currency. */
  countries?: Readonly<Record<string, string>>;
  employeeEmails?: string[];
}

interface ActionBase {
  /** The row's number in the spreadsheet, as the spreadsheet shows it. */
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
  actions: ImportAction[];
  counts: Record<ImportAction["kind"], number>;
}

/** The lookup each tab cannot be planned without, under the name the dialog shows. */
export const LOOKUP_NAMES = {
  glCodes: "GL codes",
  expenseOptions: "expense categories and GL codes",
  costTypes: "cost types",
  countries: "countries",
  employeeEmails: "employee emails",
} as const;

/**
 * Which lookups a tab's import cannot do without.
 *
 * Planning against an option list that has not arrived would report every
 * GL code as "not on file" or, for the employee directory, could not tell a
 * real address from a typo — so the dialog waits for these instead.
 */
export function missingLookups(tab: MasterDataTab, lookups: Omit<ImportLookups, "existing">): string[] {
  const missing: string[] = [];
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
 * A record ID or other positive whole number, or undefined when the text is
 * not one that a JavaScript number holds exactly. A digit string past 2^53
 * would round to a neighbouring value and could address the wrong record.
 */
function positiveInteger(text: string): number | undefined {
  if (!/^\d+$/.test(text)) return undefined;
  const n = Number(text);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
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
  const text = (field: string) => {
    const v = cell(field);
    if (v !== undefined) form[field] = v;
  };
  const items = (field: string) => {
    const v = cell(field);
    if (v !== undefined) form[field] = splitList(v);
  };
  /** A name column written to its id field; blank clears it to "nothing chosen". */
  const resolved = (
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
  const withStatus = () => {
    const v = cell("status");
    if (v === undefined) return;
    const s = readStatus(v, isCreate, errors);
    if (s !== undefined) form.status = s;
  };

  switch (tab) {
    case "subsidiaries": {
      const r = row as Subsidiary | undefined;
      ["legalName", "code", "taxCode"].forEach(text);
      const taxId = cell("taxCodeInternalId");
      if (taxId !== undefined) {
        const n = positiveInteger(taxId);
        if (taxId === "") form.taxCodeInternalId = 0;
        else if (n !== undefined) form.taxCodeInternalId = n;
        else errors.push(`${headerOf(tab, "taxCodeInternalId")} must be a positive whole number, not "${taxId}".`);
      }
      const country = cell("country");
      if (country === "") form.country = "";
      else if (country !== undefined) {
        const known = Object.keys(lookups.countries ?? {}).find((c) => same(c, country));
        if (known) form.country = known;
        else if (r && same(r.country, country)) form.country = r.country;
        else errors.push(`Country "${country}" is not one the subsidiary form offers.`);
      }
      break;
    }
    case "departments": {
      const r = row as Department | undefined;
      ["employeeDepartment", "engagementCode"].forEach(text);
      resolved(
        "glCodeId",
        "GL code",
        (lookups.glCodes ?? []).map((g) => ({ id: g.id, label: g.glCode })),
        r ? { id: r.glCodeId, label: r.glCode } : undefined,
      );
      break;
    }
    case "expenseTypes": {
      const r = row as ExpenseType | undefined;
      ["expenseType", "expenseTypeDescription"].forEach(text);
      ["engagementCodes", "engagementCodeSuffixes"].forEach(items);
      resolved(
        "expenseCategoryId",
        "Expense category",
        lookups.autoComplete?.expenseCategoryIds ?? [],
        r ? { id: r.expenseCategoryId, label: r.expenseCategory } : undefined,
      );
      resolved(
        "glCodeId",
        "GL code",
        lookups.autoComplete?.glCodeIds ?? [],
        r ? { id: r.glCodeId, label: r.glCode } : undefined,
      );
      withStatus();
      break;
    }
    case "creditCards": {
      const r = row as CreditCard | undefined;
      ["ccNumber", "comment"].forEach(text);
      const provider = cell("ccProviderCode");
      if (provider !== undefined) {
        const known = CREDIT_CARD_PROVIDERS.find((p) => same(p, provider));
        if (known) form.ccProviderCode = known;
        else if (provider === "") form.ccProviderCode = "";
        else errors.push(`CC Provider Code must be ${CREDIT_CARD_PROVIDERS.join(" or ")}, not "${provider}".`);
      }
      // The directory's own spelling of an address, or undefined when it is not
      // an employee on file — including while the directory is unavailable, so
      // an address the pickers could never offer is never accepted.
      const onFile = (email: string) => lookups.employeeEmails?.find((e) => same(e, email));
      const employee = cell("employeeEmail");
      if (employee !== undefined) {
        if (r && same(r.employeeEmail, employee)) form.employeeEmail = r.employeeEmail;
        else if (employee === "") form.employeeEmail = "";
        else {
          const found = onFile(employee);
          if (found) form.employeeEmail = found;
          else errors.push(`Employee Email "${employee}" is not an employee on file.`);
        }
      }
      const leads = cell("leadEmails");
      if (leads !== undefined) {
        const stored = r?.leadEmails ?? [];
        const values: string[] = [];
        const unknown: string[] = [];
        for (const e of splitList(leads)) {
          const found = stored.find((s) => same(s, e)) ?? onFile(e);
          if (found) values.push(found);
          else unknown.push(e);
        }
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
        const matches = gl === "" ? [] : (lookups.glCodes ?? []).filter((g) => same(g.glCode, gl));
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
      resolved(
        "invCostTypeId",
        "Cost type",
        (lookups.costTypes ?? []).map((c) => ({ id: c.id, label: c.name })),
        r ? { id: r.invCostTypeId, label: r.costType } : undefined,
      );
      withStatus();
      break;
    }
  }
  return form as unknown as MasterDataPayload;
}

// ---- Checking a finished form ---------------------------------------------------

/** Fields a row may leave blank, as the forms have them. */
const OPTIONAL: Record<MasterDataTab, readonly string[]> = {
  subsidiaries: [],
  departments: [],
  expenseTypes: ["expenseTypeDescription", "status"],
  creditCards: ["comment", "status"],
  invoiceAccountMappings: ["department", "status", "internalId", "accountClassification"],
};

/** Pairs where one of the two will do. */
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

// ---- The whole file ---------------------------------------------------------------

/** A header or other cell as plain text; an error cell reads as blank here. */
const textOf = (c: unknown) => (typeof c === "string" ? c.trim() : "");

/**
 * Which column of the file each payload field is read from.
 *
 * Every heading has to be one of this table's own. A heading from another
 * table — an Expense Types export opened on the mappings tab, say — would
 * otherwise drop out quietly while ID and GL Code still matched, and the
 * import would rewrite unrelated records. A misspelt heading would turn that
 * column's edits into "unchanged" the same way.
 */
function mapColumns(tab: MasterDataTab, header: SheetRow): Map<string, number> {
  const known = new Map(columnsFor(tab).map((c) => [headerKey(c.header), c]));
  const at = new Map<string, number>();
  const unknown: string[] = [];
  header.cells.forEach((h, i) => {
    const name = textOf(h);
    if (!name) return;
    const col = known.get(headerKey(name));
    if (!col) unknown.push(name);
    else if (col.field) {
      if (at.has(col.field)) throw new MasterDataFileError(`The column "${col.header}" appears twice.`);
      at.set(col.field, i);
    }
  });
  const expected = importTemplate(tab).headers.join(", ");
  if (unknown.length > 0) {
    throw new MasterDataFileError(
      `These columns are not part of ${MASTER_DATA_LABELS[tab]}: ${unknown.slice(0, 6).join(", ")}. ` +
        `Check the file is an export of this table, or fix the headings. This table's columns are: ${expected}.`,
    );
  }
  if ([...at.keys()].every((f) => f === "id")) {
    throw new MasterDataFileError(`The first row should be the headers: ${expected}.`);
  }
  return at;
}

/**
 * Every row of the file, turned into what importing it would do.
 *
 * Nothing is sent here. The plan is shown first, and only the rows it marks
 * as a create or an update are written once the reader confirms. Actions come
 * back in file order, which is the order they are written in.
 *
 * @throws MasterDataFileError when the file as a whole cannot be imported.
 */
export function planImport(tab: MasterDataTab, rows: SheetRow[], lookups: ImportLookups): ImportPlan {
  const populated = rows.filter((r) => r.cells.some((c) => c instanceof SheetCellError || textOf(c) !== ""));
  if (populated.length === 0) throw new MasterDataFileError("The file has no data.");
  const [header, ...body] = populated;
  const at = mapColumns(tab, header);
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
  const actions = body.map(({ cells, line, short }): ImportAction => {
    if (short) {
      return {
        kind: "invalid",
        line,
        label: `Row ${line}`,
        errors: [
          "This row has fewer values than the header row. " +
            "A comma is missing, so its values may be in the wrong columns.",
        ],
      };
    }
    const errors: string[] = [];
    const cell = (field: string): string | undefined => {
      const i = at.get(field);
      if (i === undefined) return undefined;
      const c = cells[i];
      if (c instanceof SheetCellError) {
        errors.push(
          `${headerOf(tab, field)} holds the spreadsheet error ${c.code} in cell ${columnLetter(i)}${line}. ` +
            "Fix the cell, or clear it to clear the field.",
        );
        return undefined;
      }
      return (c ?? "").trim();
    };

    const rawId = cell("id") ?? "";
    let row: MasterDataRow | undefined;
    if (rawId !== "") {
      const id = positiveInteger(rawId);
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
