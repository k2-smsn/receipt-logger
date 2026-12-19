// LOG DUPLICATE
// Records each receipt that was already in the sheet. Nothing is written, so replaying a run never adds a row twice.

return $input.all().map((item) => ({ json: describeDuplicate(item.json) }));

function describeDuplicate(receipt) {
  return { duplicate: true, messageId: receipt.messageId, subject: receipt.subject };
}
