// Adds up a column of prices from a spreadsheet. The report shows a total of $0120080 for three small jobs.

export function totalOf(rows) {
  let total = 0;
  for (const row of rows) {
    total += row.price;
  }
  return total;
}

// Spreadsheet cells arrive as text. An empty cell is "".
export const readRows = text => text.trim().split('\n').slice(1).map(line => {
  const [job, price] = line.split(',');
  return { job, price: Number(price) };   // text to number, where the data comes in. Number("") is 0
});
