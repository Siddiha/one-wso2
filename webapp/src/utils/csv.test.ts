/**
 * Copyright (c) 2026, WSO2 LLC. (https://www.wso2.com).
 *
 * WSO2 LLC. licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except
 * in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied. See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */

// @vitest-environment node
// (jsdom's File and Blob have no text() or arrayBuffer(); Node's do.)

import { saveBlob } from "@utils/saveFile";
import Papa from "papaparse";
import { describe, expect, it, vi } from "vitest";
import {
  CSV_MIME,
  type CsvReadResult,
  downloadCsv,
  isSpreadsheetError,
  parseCsv,
  parseCsvRecords,
  readCsvFile,
  readCsvText,
  toCsv,
} from "./csv";

vi.mock("@utils/saveFile", () => ({ saveBlob: vi.fn() }));

const BOM = "\uFEFF";
const COLUMNS = ["Name", "Amount", "Note"];
const HEADER = "Name,Amount,Note";

/** The rows of a result expected to be ok. */
function rowsOf(result: CsvReadResult) {
  if (!result.ok) throw new Error(`Expected ok, got ${JSON.stringify(result.errors)}`);
  return result.rows;
}

/** The errors of a result expected to fail. */
function errorsOf(result: CsvReadResult) {
  if (result.ok) throw new Error("Expected errors, got ok");
  return result.errors;
}

/** The data cells of `csv` as written in the file, with quoting undone but no guard undone. */
function rawCells(csv: string): string[][] {
  return Papa.parse<string[]>(csv.slice(BOM.length), { delimiter: "," }).data.slice(1);
}

/** A `File` named `name` of `text` whose `size` reads as `size` and whose `text` and `arrayBuffer` are spies. */
function fileOf(text: string, size: number, name = "rules.csv") {
  const file = new File([text], name, { type: "text/csv" });
  Object.defineProperty(file, "size", { value: size });
  const read = vi.fn();
  Object.defineProperty(file, "text", { value: read });
  Object.defineProperty(file, "arrayBuffer", { value: read });
  return { file, read };
}

describe("toCsv", () => {
  it("toCsv starts with a BOM and ends rows with CRLF", () => {
    expect(toCsv(["A", "B"], [["1", "2"], ["3", "4"]])).toBe(`${BOM}A,B\r\n1,2\r\n3,4`);
  });

  it("toCsv quotes cells holding commas, quotes and line breaks", () => {
    expect(toCsv(["A"], [["a,b"], ['say "hi"'], ["one\ntwo"]])).toBe(
      `${BOM}A\r\n"a,b"\r\n"say ""hi"""\r\n"one\ntwo"`,
    );
  });

  it("toCsv guards cells starting with = + - @ tab CR and '", () => {
    const cells = ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx", "'x", "=\nx"];
    const csv = toCsv(
      ["A"],
      cells.map((c) => [c]),
    );
    expect(rawCells(csv)).toEqual(cells.map((c) => [`'${c}`]));
  });

  it("toCsv guards cells that read as a spreadsheet error code", () => {
    const csv = toCsv(["A"], [["#N/A"], [" #ref! "], ["#1"], ["#N/A extra"]]);
    expect(rawCells(csv)).toEqual([["'#N/A"], ["' #ref! "], ["#1"], ["#N/A extra"]]);
  });

  it('toCsv leaves other cells, and numbers as text such as "12.50", unguarded', () => {
    expect(toCsv(["A", "B", "C"], [["12.50", "Acme", "a=b"]])).toBe(`${BOM}A,B,C\r\n12.50,Acme,a=b`);
  });
});

describe("parseCsvRecords", () => {
  it("parseCsvRecords numbers records as a spreadsheet does, header first, with the guard undone", () => {
    const result = parseCsvRecords(`${BOM}\r\n${HEADER}\r\n'=a,1,''x\r\n,,\r\nb,2,y`);
    expect(result).toEqual({
      ok: true,
      records: [
        { rowNumber: 2, cells: ["Name", "Amount", "Note"], errorCells: [] },
        { rowNumber: 3, cells: ["=a", "1", "'x"], errorCells: [] },
        { rowNumber: 5, cells: ["b", "2", "y"], errorCells: [] },
      ],
    });
  });

  it("parseCsvRecords lists error-code cells, but not codes toCsv guarded", () => {
    const result = parseCsvRecords(`${HEADER}\r\n#N/A,'#REF!, #value! `);
    expect(result).toEqual({
      ok: true,
      records: [
        { rowNumber: 1, cells: ["Name", "Amount", "Note"], errorCells: [] },
        { rowNumber: 2, cells: ["#N/A", "#REF!", " #value! "], errorCells: [0, 2] },
      ],
    });
  });

  it("parseCsvRecords reports an empty file and an unclosed quote", () => {
    expect(parseCsvRecords(" , \r\n")).toEqual({
      ok: false,
      errors: [{ rowNumber: null, message: "The file is empty." }],
    });
    expect(parseCsvRecords(`${HEADER}\r\n"a,1,x`)).toEqual({
      ok: false,
      errors: [{ rowNumber: 2, message: "Unclosed quote." }],
    });
  });

  it("parseCsvRecords reads commas only unless asked to detect the separator", () => {
    const text = "a;b;c\r\n1;2;3";
    expect(parseCsvRecords(text)).toMatchObject({ ok: true, records: [{ cells: ["a;b;c"] }, { cells: ["1;2;3"] }] });
    for (const sep of [";", "\t", ","]) {
      expect(parseCsvRecords(text.replaceAll(";", sep), { detectDelimiter: true })).toMatchObject({
        ok: true,
        records: [{ cells: ["a", "b", "c"] }, { cells: ["1", "2", "3"] }],
      });
    }
  });
});

describe("isSpreadsheetError", () => {
  it("isSpreadsheetError is true for each code, in any case and with surrounding spaces", () => {
    for (const code of ["#N/A", "#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#NULL!", "#NUM!", "#SPILL!"]) {
      expect(isSpreadsheetError(code), code).toBe(true);
      expect(isSpreadsheetError(`  ${code.toLowerCase()} `), code).toBe(true);
    }
  });

  it("isSpreadsheetError is false for other text", () => {
    for (const text of ["#1", "N/A", "#N/A extra", "", "#"]) expect(isSpreadsheetError(text), text).toBe(false);
  });
});

describe("parseCsv", () => {
  it("parseCsv round-trips toCsv output exactly", () => {
    const rows = [
      ["=1+1", "+1", "-1"],
      ["@SUM(A1)", "\tx", "\rx"],
      ["'x", "''y", "'=z"],
      ["a,b", 'say "hi"', "one\r\ntwo"],
      ["12.50", "", "  spaced  "],
      ["#N/A", " #div/0! ", "'#REF!"],
    ];
    const result = parseCsv(toCsv(COLUMNS, rows), COLUMNS);
    expect(rowsOf(result).map((r) => COLUMNS.map((c) => r.values[c]))).toEqual(rows);
  });

  it("parseCsv matches header columns ignoring case, surrounding spaces and order", () => {
    const result = parseCsv(" note ,NAME,  Amount\r\nn,a,1", COLUMNS);
    expect(rowsOf(result)).toEqual([{ rowNumber: 2, values: { Name: "a", Amount: "1", Note: "n" } }]);
  });

  it("parseCsv reports missing, unknown and repeated columns on row 1", () => {
    const result = parseCsv("Name,Name,Colour\r\na,b,c", COLUMNS);
    expect(errorsOf(result)).toEqual([
      { rowNumber: 1, message: "Repeated column: Name." },
      { rowNumber: 1, message: "Unknown column: Colour." },
      { rowNumber: 1, message: "Missing column: Amount." },
      { rowNumber: 1, message: "Missing column: Note." },
    ]);
  });

  it("parseCsv reports an empty file and a header-only file", () => {
    expect(errorsOf(parseCsv("", COLUMNS))).toEqual([{ rowNumber: null, message: "The file is empty." }]);
    expect(errorsOf(parseCsv(`${BOM}\r\n ,  \r\n`, COLUMNS))).toEqual([
      { rowNumber: null, message: "The file is empty." },
    ]);
    expect(rowsOf(parseCsv(`${BOM}${HEADER}\r\n`, COLUMNS))).toEqual([]);
  });

  it("parseCsv numbers rows as a spreadsheet does, counting skipped blank rows", () => {
    const result = parseCsv(`${HEADER}\r\na,1,x\r\n,,\r\nb,2,y`, COLUMNS);
    expect(rowsOf(result).map((r) => [r.rowNumber, r.values.Name])).toEqual([
      [2, "a"],
      [4, "b"],
    ]);
  });

  it('parseCsv fills missing trailing cells with "" and rejects extra cells', () => {
    expect(rowsOf(parseCsv(`${HEADER}\r\na`, COLUMNS))).toEqual([
      { rowNumber: 2, values: { Name: "a", Amount: "", Note: "" } },
    ]);
    expect(errorsOf(parseCsv(`${HEADER}\r\na,1,x\r\nb,2,y,extra`, COLUMNS))).toEqual([
      { rowNumber: 3, message: "Row has more cells than the header." },
    ]);
  });

  it("parseCsv reports an unclosed quote", () => {
    expect(errorsOf(parseCsv(`${HEADER}\r\na,1,x\r\nb,2,"open`, COLUMNS))).toEqual([
      { rowNumber: 3, message: "Unclosed quote." },
    ]);
  });

  it("parseCsv reports a quote after a quoted value's closing quote", () => {
    expect(errorsOf(parseCsv(`${HEADER}\r\na,"1"2,"x"\r\nb,2,y`, COLUMNS))).toEqual([
      { rowNumber: 2, message: "Misplaced quote." },
    ]);
  });

  it("parseCsv allows a left-out optional column and leaves it out of values", () => {
    const options = { optionalColumns: ["Note"] };
    expect(rowsOf(parseCsv("Name,Amount\r\na,1", COLUMNS, options))).toEqual([
      { rowNumber: 2, values: { Name: "a", Amount: "1" } },
    ]);
    expect(rowsOf(parseCsv(`${HEADER}\r\na,1`, COLUMNS, options))).toEqual([
      { rowNumber: 2, values: { Name: "a", Amount: "1", Note: "" } },
    ]);
    expect(errorsOf(parseCsv("Name,Note\r\na,x", COLUMNS, options))).toEqual([
      { rowNumber: 1, message: "Missing column: Amount." },
    ]);
  });

  it("parseCsv reports a spreadsheet-error cell under its column", () => {
    expect(errorsOf(parseCsv(`${HEADER}\r\na,#REF!, #n/a \r\nb,2,y`, COLUMNS))).toEqual([
      { rowNumber: 2, message: "Amount: #REF! is a spreadsheet error." },
      { rowNumber: 2, message: "Note: #n/a is a spreadsheet error." },
    ]);
  });

  it("parseCsv ignores blank header cells but rejects a value under one", () => {
    expect(rowsOf(parseCsv(`${HEADER},\r\na,1,x,`, COLUMNS))).toEqual([
      { rowNumber: 2, values: { Name: "a", Amount: "1", Note: "x" } },
    ]);
    expect(errorsOf(parseCsv(`${HEADER},\r\na,1,x,\r\nb,2,y,oops`, COLUMNS))).toEqual([
      { rowNumber: 3, message: "Row has a cell with no column name." },
    ]);
  });
});

describe("readCsvText", () => {
  it("readCsvText rejects a file whose name doesn't end in .csv, without reading it", async () => {
    const { file, read } = fileOf(`${HEADER}\r\na,1,x`, 10, "rules.xlsx");
    expect(await readCsvText(file)).toEqual({
      ok: false,
      errors: [{ rowNumber: null, message: "Only .csv files can be imported." }],
    });
    expect(read).not.toHaveBeenCalled();
    const upperCaseName = new File([HEADER], "RULES.CSV", { type: "text/csv" });
    expect(await readCsvText(upperCaseName)).toEqual({ ok: true, text: HEADER });
  });

  it("readCsvText rejects a file over maxBytes without reading it", async () => {
    const maxBytes = 5 * 1048576;
    const { file, read } = fileOf(`${HEADER}\r\na,1,x`, maxBytes + 1);
    expect(await readCsvText(file, { maxBytes })).toEqual({
      ok: false,
      errors: [{ rowNumber: null, message: "Files over 5 MB can't be imported." }],
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("readCsvText reports a file the browser can't read", async () => {
    const { file, read } = fileOf(HEADER, 10);
    read.mockRejectedValue(new DOMException("The file was moved.", "NotReadableError"));
    expect(await readCsvText(file)).toEqual({
      ok: false,
      errors: [{ rowNumber: null, message: "Couldn't read the file." }],
    });
  });

  it("readCsvText decodes Windows-1252 bytes when they aren't valid UTF-8", async () => {
    const ascii = (text: string) => [...new TextEncoder().encode(text)];
    const file = new File([new Uint8Array([...ascii("Caf"), 0xe9])], "rules.csv", { type: "text/csv" });
    expect(await readCsvText(file)).toEqual({ ok: true, text: "Café" });
  });
});

describe("readCsvFile", () => {
  it("readCsvFile reads, then parses a file within maxBytes", async () => {
    const file = new File([`${BOM}${HEADER}\r\na,1,x`], "rules.csv", { type: "text/csv" });
    expect(rowsOf(await readCsvFile(file, { columns: COLUMNS, maxBytes: 5 * 1048576 }))).toEqual([
      { rowNumber: 2, values: { Name: "a", Amount: "1", Note: "x" } },
    ]);
  });

  it("readCsvFile passes optional columns through, and returns a read error as it is", async () => {
    const file = new File(["Name,Amount\r\na,1"], "rules.csv", { type: "text/csv" });
    expect(rowsOf(await readCsvFile(file, { columns: COLUMNS, optionalColumns: ["Note"] }))).toEqual([
      { rowNumber: 2, values: { Name: "a", Amount: "1" } },
    ]);
    const { file: notCsv } = fileOf(HEADER, 10, "rules.txt");
    expect(errorsOf(await readCsvFile(notCsv, { columns: COLUMNS }))).toEqual([
      { rowNumber: null, message: "Only .csv files can be imported." },
    ]);
  });
});

describe("downloadCsv", () => {
  it("downloadCsv saves a text/csv blob under the given name", async () => {
    downloadCsv("rules.csv", ["A"], [["=x"]]);
    const [blob, name] = vi.mocked(saveBlob).mock.calls[0];
    expect(name).toBe("rules.csv");
    expect(blob.type).toBe(CSV_MIME);
    // Blob.text() drops a leading BOM, so decode the bytes with the BOM kept.
    const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await blob.arrayBuffer());
    expect(text).toBe(toCsv(["A"], [["=x"]]));
  });
});
