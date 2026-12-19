// CHECK DUPLICATES
// Marks each receipt whose Gmail message ID is already in the sheet. `Lookup existing` reads the ID column once per
// run, so the sheet is read one time however many receipts arrive. A message that appears twice in the same run is
// also marked, so only its first copy is written.

const ID_COLUMN = 'Gmail Message ID';

const existingIds = collectExistingIds($input.all());

return markDuplicates($('Is receipt?').all(0), existingIds);

function collectExistingIds(rows) {
  return new Set(rows.map((row) => row.json[ID_COLUMN]).filter((id) => typeof id === 'string' && id !== ''));
}

function markDuplicates(receipts, existingIds) {
  const seen = new Set(existingIds);
  return receipts.map((receipt) => {
    const isDuplicate = seen.has(receipt.json.messageId);
    seen.add(receipt.json.messageId);
    return { json: { ...receipt.json, isDuplicate } };
  });
}
