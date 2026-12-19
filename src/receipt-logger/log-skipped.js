// LOG SKIPPED
// Records each message that was not written to the sheet, with its reason, in the execution output. Nothing is
// written anywhere else. Review skipped messages in the n8n executions list.

return $input.all().map((item) => ({ json: describeSkip(item.json) }));

function describeSkip(result) {
  return {
    skipped: true,
    reason: result.valid ? 'not a receipt' : result.reason || 'invalid reply',
    messageId: result.messageId,
    subject: result.subject,
  };
}
