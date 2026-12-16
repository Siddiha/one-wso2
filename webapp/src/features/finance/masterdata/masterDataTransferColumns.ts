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

/** One column of a tab's sheet. */
export interface TransferColumn<R> {
  /** The heading written on export and matched on import. */
  header: string;
  /** The cell's text for one record. */
  readCell: (row: R) => string;
  /**
   * The payload key an import writes. Absent for a column exported for
   * reference only — a GL code's account name, a subsidiary's currency —
   * which is derived from another column rather than stored on the record.
   */
  field?: string;
}

/** A value as cell text, with null and undefined as an empty cell. */
const asCellText = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** A list of values as one cell. */
const joinList = (v: string[] | null | undefined) => (v ?? []).join(LIST_SEPARATOR);

/** A status as the forms compare it: lower-cased. */
const lowerStatus = (v: string | null | undefined) => asCellText(v).toLowerCase();

/** The record ID column every tab starts with. */
const ID_COLUMN = { header: "ID", readCell: (r: { id: number }) => asCellText(r.id), field: "id" };

/** The row type each tab's columns read from. */
type RowOf<T extends MasterDataTab> = {
  subsidiaries: Subsidiary;
  departments: Department;
  expenseTypes: ExpenseType;
  creditCards: CreditCard;
  invoiceAccountMappings: InvoiceAccountMapping;
}[T];

/**
 * Per-tab columns, in the order they are written.
 *
 * Headers are matched case- and punctuation-insensitively on the way back in,
 * so "GL Code", "Gl code" and "gl_code" are the same column.
 */
const TRANSFER_COLUMNS: { [T in MasterDataTab]: TransferColumn<RowOf<T>>[] } = {
  subsidiaries: [
    ID_COLUMN,
    { header: "Subsidiary Legal Name", readCell: (r) => asCellText(r.legalName), field: "legalName" },
    { header: "Subsidiary Code", readCell: (r) => asCellText(r.code), field: "code" },
    { header: "Tax ID", readCell: (r) => asCellText(r.taxCodeInternalId), field: "taxCodeInternalId" },
    { header: "Tax Code", readCell: (r) => asCellText(r.taxCode), field: "taxCode" },
    { header: "Country", readCell: (r) => asCellText(r.country), field: "country" },
    { header: "Currency", readCell: (r) => asCellText(r.currencyCode) },
  ],
  departments: [
    ID_COLUMN,
    {
      header: "Employee Department",
      readCell: (r) => asCellText(r.employeeDepartment),
      field: "employeeDepartment",
    },
    { header: "Engagement Code", readCell: (r) => asCellText(r.engagementCode), field: "engagementCode" },
    { header: "GL Code", readCell: (r) => asCellText(r.glCode), field: "glCodeId" },
    { header: "GL Internal ID", readCell: (r) => asCellText(r.glCodeInternalId) },
    { header: "GL Account Name", readCell: (r) => asCellText(r.glAccountName) },
    { header: "Cost Center", readCell: (r) => asCellText(r.costCenter) },
  ],
  expenseTypes: [
    ID_COLUMN,
    { header: "Expense Category", readCell: (r) => asCellText(r.expenseCategory), field: "expenseCategoryId" },
    { header: "GL Code", readCell: (r) => asCellText(r.glCode), field: "glCodeId" },
    { header: "GL Internal ID", readCell: (r) => asCellText(r.glCodeInternalId) },
    { header: "GL Account Name", readCell: (r) => asCellText(r.glAccountName) },
    { header: "Cost Center", readCell: (r) => asCellText(r.costCenter) },
    { header: "Expense Type", readCell: (r) => asCellText(r.expenseType), field: "expenseType" },
    {
      header: "Expense Type Description",
      readCell: (r) => asCellText(r.expenseTypeDescription),
      field: "expenseTypeDescription",
    },
    { header: "Engagement Codes", readCell: (r) => joinList(r.engagementCodes), field: "engagementCodes" },
    {
      header: "Engagement Code Suffixes",
      readCell: (r) => joinList(r.engagementCodeSuffixes),
      field: "engagementCodeSuffixes",
    },
    { header: "Status", readCell: (r) => lowerStatus(r.status), field: "status" },
  ],
  creditCards: [
    ID_COLUMN,
    { header: "CC Number", readCell: (r) => asCellText(r.ccNumber), field: "ccNumber" },
    { header: "CC Provider Code", readCell: (r) => asCellText(r.ccProviderCode), field: "ccProviderCode" },
    { header: "Employee Email", readCell: (r) => asCellText(r.employeeEmail), field: "employeeEmail" },
    { header: "Lead Emails", readCell: (r) => joinList(r.leadEmails), field: "leadEmails" },
    { header: "Comment", readCell: (r) => asCellText(r.comment), field: "comment" },
    { header: "Status", readCell: (r) => lowerStatus(r.status), field: "status" },
  ],
  invoiceAccountMappings: [
    ID_COLUMN,
    { header: "GL Code", readCell: (r) => asCellText(r.accountNumber), field: "accountNumber" },
    { header: "Account Name", readCell: (r) => asCellText(r.accountClassification) },
    { header: "Internal ID", readCell: (r) => asCellText(r.internalId) },
    { header: "Cost Type", readCell: (r) => asCellText(r.costType), field: "invCostTypeId" },
    { header: "Engagement Codes", readCell: (r) => joinList(r.engagementCodes), field: "engagementCodes" },
    {
      header: "Engagement Code Suffixes",
      readCell: (r) => joinList(r.engagementCodeSuffixes),
      field: "engagementCodeSuffixes",
    },
    { header: "Department", readCell: (r) => asCellText(r.department) },
    { header: "Status", readCell: (r) => lowerStatus(r.status), field: "status" },
  ],
};

/** One tab's columns, typed for any row so callers need not narrow the tab first. */
export function columnsFor(tab: MasterDataTab): TransferColumn<MasterDataRow>[] {
  return TRANSFER_COLUMNS[tab] as unknown as TransferColumn<MasterDataRow>[];
}

/** A heading reduced to what identifies it: lower-case letters and digits. */
export const headingKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A sheet as plain strings: the header row, then one row per record. */
export interface TransferSheet {
  /** The column headings, in order. */
  headers: string[];
  /** One array of cell text per record, in the same column order. */
  rows: string[][];
}

/** The rows as the sheet an export writes. */
export function toTransferSheet(tab: MasterDataTab, rows: MasterDataRow[]): TransferSheet {
  const columns = columnsFor(tab);
  return {
    headers: columns.map((c) => c.header),
    rows: rows.map((row) => columns.map((c) => c.readCell(row))),
  };
}

/** The headings an import reads, for a message listing what the file should carry. */
export function importHeadings(tab: MasterDataTab): string[] {
  return columnsFor(tab).filter((c) => c.field).map((c) => c.header);
}

/** The heading a payload field is read from, or the field name when it has none. */
export function headingOf(tab: MasterDataTab, field: string): string {
  return columnsFor(tab).find((c) => c.field === field)?.header ?? field;
}
