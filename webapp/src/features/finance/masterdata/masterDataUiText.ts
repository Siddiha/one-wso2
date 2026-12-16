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

import type { MasterDataTab } from "./masterDataTypes";

/**
 * Every user-facing string the master-data screens say.
 *
 * Collected in one file rather than inlined at each call site: the same
 * sentences are said by four tabs, and a snackbar that drifts on one tab and
 * not the others is the kind of difference nobody notices until a support
 * ticket quotes the wrong wording back.
 */
export const MASTER_DATA_SNACK = {
  success: {
    // Typo and all, kept exactly as written rather than corrected — a copy
    // fix like this is easy to slip into a change that was supposed to be
    // about something else, and this file is not the place to do it quietly.
    updated: "Data update successfully",
    added: "Data added successfully",
    deleted: "Data deleted successfully",
  },
  error: {
    updating: "Error updating data. Please try again. If the issue persists, contact Internal Apps Team",
    adding: "Error adding data. Please try again. If the issue persists, contact Internal Apps Team",
    deleting: "Error deleting data. Please try again. If the issue persists, contact Internal Apps Team",
    // The 409 the backend returns when the record is still referenced.
    // Distinct from a generic delete failure because it tells the reader
    // what to do about it.
    deleteConflict:
      "Cannot proceed with this operation due to linked data. Delete other active connections to continue",
    // The same 409, reached by reactivating: the backend refuses to bring a
    // type back while the Gl code it points at is inactive.
    reactivateConflict:
      "Cannot activate this expense type while its Gl code is inactive. Activate the Gl code first",
    loading: "Error retrieving data. Please try again. If the issue persists, contact Internal Apps Team",
    autoComplete:
      "Error retrieving auto complete data. Please try again. If the issue persists, contact Internal Apps Team",
    glCodes: "Error retrieving Gl Code data. Please try again. If the issue persists, contact Internal Apps Team",
    costTypes:
      "Error retrieving cost types. Please try again. If the issue persists, contact Internal Apps Team",
    employeeEmails:
      "Error retrieving employee emails. Please try again. If the issue persists, contact Internal Apps Team",
  },
} as const;

/**
 * The "Add New X" button on each page, and the dialog titles.
 *
 * `isCreate` names what it has always meant — the dialog is either creating a
 * new record or editing an existing one, and every caller reads it as plain
 * boolean logic rather than something that needs re-deriving each time.
 */
export const MASTER_DATA_FORM_COPY: Record<
  MasterDataTab,
  { addButton: string; addTitle: string; editTitle: string }
> = {
  subsidiaries: {
    addButton: "Add New Subsidiary",
    addTitle: "Add New Subsidiary",
    editTitle: "Update Existing Subsidiary",
  },
  departments: {
    addButton: "Add New Department",
    addTitle: "Add New Department",
    editTitle: "Update Existing Department",
  },
  expenseTypes: {
    addButton: "Add New Expense Type",
    addTitle: "Add New Expense Type",
    editTitle: "Update Existing Expense Type",
  },
  creditCards: {
    addButton: "Add New Credit Card",
    addTitle: "Add New Credit Card",
    editTitle: "Update Existing Credit Card",
  },
  invoiceAccountMappings: {
    addButton: "Add New Mapping",
    addTitle: "Add New Invoice Account Mapping",
    editTitle: "Update Existing Invoice Account Mapping",
  },
};

/** The delete-confirmation dialog's title, body, and the two buttons. */
export const MASTER_DATA_DELETE_COPY = {
  title: "Delete Confirmation",
  text: "Are you sure you want to delete this record?",
  confirm: "Yes",
  cancel: "No",
} as const;

/**
 * Subtitles for the page frame.
 *
 * Each tab is a route of its own inside a portal of ~20 apps, so a line
 * saying what the table is for earns its place under the title.
 */
export const MASTER_DATA_SUBTITLES: Record<MasterDataTab, string> = {
  subsidiaries: "WSO2 legal entities and the tax codes claims are booked against.",
  departments: "Employee departments, their engagement codes and the GL code each maps to.",
  expenseTypes: "The expense catalogue: category, GL code, and the engagements each type is valid for.",
  creditCards: "The corporate card register: which card belongs to whom, and who approves its spend.",
  invoiceAccountMappings:
    "Which NetSuite account and department a travel invoice or per diem bill posts to, by engagement code and cost type.",
};

/**
 * The Import and Export controls, and the import dialog.
 *
 * The dialog's instructions are short on purpose: the file is the export's
 * own layout, so "export, edit, import back" is the whole of what a reader
 * needs to know, and the review step says row by row what will happen.
 */
export const MASTER_DATA_TRANSFER_COPY = {
  exportButton: "Export",
  importButton: "Import",
  exportFailed: "Error exporting data. Please try again. If the issue persists, contact Internal Apps Team",
  title: (label: string) => `Import ${label}`,
  intro:
    "Upload a .csv file laid out like the export. Rows with an ID update that record; " +
    "rows without one are added as new. A column left out of the file is left as it is. " +
    "Columns filled in from another one, such as GL Account Name, are for reference and are not imported.",
  choose: "Choose File",
  reading: "Reading the file…",
  waiting: (what: string) => `Waiting for ${what} to load…`,
  lookupsFailed: (what: string) =>
    `Could not load ${what}, so the file cannot be checked.`,
  retry: "Retry",
  loadFailed: "Error retrieving the current records. Please try again.",
  allUnchanged: "Every row already matches what is on file. There is nothing to import.",
  noWrites: "No row can be imported. Fix the rows listed and upload the file again.",
  someInvalid: (n: number) =>
    `${n} ${n === 1 ? "row has" : "rows have"} problems and will be skipped. ` +
    `Fix ${n === 1 ? "it" : "them"} and import again, or go ahead with the rest.`,
  confirm: (n: number) => `Import ${n} ${n === 1 ? "change" : "changes"}`,
  running: (done: number, total: number) => `Importing ${done} of ${total}…`,
  done: (created: number, updated: number) =>
    `Import finished: ${created} added, ${updated} updated.`,
  doneWithFailures: (n: number) =>
    `${n} ${n === 1 ? "row was" : "rows were"} refused by the server and not saved:`,
  stop: "Stop",
  stopping: "Stopping…",
  unconfirmed: (line: number, label: string) =>
    `Row ${line} (${label}) was still waiting for the server when the import stopped. ` +
    "It may or may not have been saved, so check that record before importing it again.",
  uncertain: (n: number) =>
    `${n} ${n === 1 ? "row" : "rows"} got no answer from the server. ` +
    `${n === 1 ? "It" : "They"} may or may not have been saved, ` +
    `so check ${n === 1 ? "that record" : "those records"} before importing again:`,
  checkChip: "Check",
  notRun: (n: number) =>
    `${n} ${n === 1 ? "row was" : "rows were"} not imported because the import was stopped.`,
  chooseAnother: "Choose Another File",
  cancel: "Cancel",
  close: "Close",
  /** What a row with nothing else to call it is called in the review list. */
  rowLabel: (line: number) => `Row ${line}`,
  /** Why a whole file is refused. */
  file: {
    notCsv: "Upload a .csv file. In Excel, use File → Save As → CSV UTF-8.",
    tooLarge: (mb: number) => `The file is over ${mb} MB.`,
    unclosedQuote: (row?: number) =>
      `The CSV has a quoted value that never closes${row !== undefined ? ` (row ${row})` : ""}. ` +
      "Fix the quotes and try again.",
    noData: "The file has no data.",
    noRows: "The file has headers but no rows.",
    tooManyRows: (rows: number, max: number) =>
      `The file has ${rows.toLocaleString()} rows. Import at most ${max.toLocaleString()} at a time.`,
    columnTwice: (heading: string) => `The column "${heading}" appears twice.`,
    unknownColumns: (table: string, found: string[], expected: string[]) =>
      `These columns are not part of ${table}: ${found.join(", ")}. ` +
      "Check the file is an export of this table, or fix the headings. " +
      `This table's columns are: ${expected.join(", ")}.`,
    headersExpected: (expected: string[]) => `The first row should be the headers: ${expected.join(", ")}.`,
  },
  /** Why one row is refused, or what to watch for in it. */
  row: {
    fewerValues:
      "This row has fewer values than the header row. " +
      "A comma is missing, so its values may be in the wrong columns.",
    moreValues:
      "This row has more values than the header row. " +
      'A value with a comma in it needs quotes, like "Travel, meals".',
    cellError: (heading: string, code: string, cell: string) =>
      `${heading} holds the spreadsheet error ${code} in cell ${cell}. Fix the cell, or clear it to clear the field.`,
    noSuchId: (id: string) => `No record with ID "${id}". Leave the ID blank to add a new record.`,
    idTwice: (id: number, line: number) =>
      `ID ${id} is already on row ${line}. Each record can be changed once per import.`,
    notOnFile: (what: string, value: string) => `${what} "${value}" is not one on file.`,
    ambiguous: (what: string, value: string) =>
      `${what} "${value}" matches more than one record. Set it from the form instead.`,
    badStatus: (value: string) => `Status must be "active" or "inactive", not "${value}".`,
    newIsActive: "A new record is always added as active. Add it, then set it inactive.",
    notPositiveInteger: (heading: string, value: string) =>
      `${heading} must be a positive whole number, not "${value}".`,
    unknownCountry: (value: string) => `Country "${value}" is not one the subsidiary form offers.`,
    badProvider: (providers: readonly string[], value: string) =>
      `CC Provider Code must be ${providers.join(" or ")}, not "${value}".`,
    employeeNotOnFile: (email: string) => `Employee Email "${email}" is not an employee on file.`,
    leadsNotOnFile: (emails: string[]) => `Lead Emails not on file: ${emails.join(", ")}.`,
    required: (heading: string) => `${heading} is required.`,
    eitherOr: (headings: string[]) => `Fill in at least one of ${headings.join(" or ")}.`,
    badEngagementCodes: (codes: string[]) =>
      `Cannot be saved as typed: ${codes.join(", ")}. Use letters, digits, hyphens, dots or underscores only.`,
    badCardNumber: (provider: string, number: string) =>
      provider === "AMEX"
        ? `CC Number "${number}" must look like 123-45678 for AMEX.`
        : `CC Number "${number}" must look like 1234-5678 for SVB.`,
    looksLikeExisting: (id: number) =>
      `Looks like ID ${id}, already on file. Put its ID in the row to update it instead.`,
    sameAsRow: (line: number) => `Same as the new record on row ${line}.`,
  },
} as const;
