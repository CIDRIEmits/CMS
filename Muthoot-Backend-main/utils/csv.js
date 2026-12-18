// CSV with a fixed set of columns. Values containing a comma, quote or line break
// are quoted so they cannot shift the columns.
const cell = (value) => {
  const text = value === undefined || value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const toCsv = (headers, rows) =>
  [headers, ...rows.map((row) => headers.map((header) => row[header]))]
    .map((values) => values.map(cell).join(","))
    .join("\n");
