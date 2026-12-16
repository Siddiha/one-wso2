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

// The column layout an export writes and an import reads back, per tab.
//
// One table drives both directions, so a column can never be exported under
// one heading and looked for under another.

import type {
  CreditCard,
  Department,
  ExpenseType,
  InvoiceAccountMapping,
  MasterDataRow,
  MasterDataTab,
  Subsidiary,
} from "./masterDataTypes";

/** How a list cell is written. Read back on commas, semicolons or line breaks. */
const LIST_SEPARATOR = ", ";

/**
 * One column of a tab's sheet.
 *
 * `field` names the payload key an import writes; a column without one is
 * exported for reference only (a GL code's account name, a subsidiary's
 * currency) and ignored when the file comes back, because it is derived from
 * another column rather than stored on the record.
 */
export interface TransferColumn<R> {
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

/** The row type each tab's columns read from. */
type RowOf<T extends MasterDataTab> = {
  subsidiaries: Subsidiary;
  departments: Department;
  expenseTypes: ExpenseType;
  creditCards: CreditCard;
  invoiceAccountMappings: InvoiceAccountMapping;
}[T];

/** One tab's columns, typed for any row so callers need not narrow the tab first. */
export function columnsFor(tab: MasterDataTab): TransferColumn<MasterDataRow>[] {
  return TRANSFER_COLUMNS[tab] as unknown as TransferColumn<MasterDataRow>[];
}

/** A header reduced to what identifies it: lower-case letters and digits. */
export const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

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
 * The heading a payload field is read from, so a message can use the sheet's
 * own words. Falls back to the field name for one with no column.
 */
export function headerOf(tab: MasterDataTab, field: string): string {
  return columnsFor(tab).find((c) => c.field === field)?.header ?? field;
}
