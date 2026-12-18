// A write refused by a busy Baserow (HTTP 409): a table or a field held by another operation, often one of its own
// background tasks (the update of the search index after a table or a field is created holds the table up to a second
// or so), an undo/redo held the same way, or a deadlock Baserow did not get past. Baserow wrote nothing: the same call
// can be made again. The sequences that make one write (TableCreateColumn) call it again after each wait of WAITS, then
// answer the refusal as before. Same errors and waits as js/baserow_schema.js (formscommon_SchemaApply).
var BaserowBusy = (function () {
	var ERRORS = /^ERROR_(?:FAILED_TO_LOCK_(?:TABLE|FIELD)_DUE_TO_CONFLICT|UNDO_REDO_LOCK_CONFLICT|DATABASE_DEADLOCK)$/;
	// the waits before each new try (ms): 3.5 s at most for one call
	var WAITS = [500, 1000, 2000];

	function code(value) {
		return value == null ? "" : String(value).trim();
	}

	function busy(error) {
		return ERRORS.test(code(error));
	}

	// The wait before the next try of a call answered with the Baserow error `error` (empty: an answer without error),
	// after `retries` tries already made again; -1: no new try, the answer stands.
	function wait(error, retries) {
		retries = Number(retries) || 0;
		return busy(error) && retries < WAITS.length ? WAITS[retries] : -1;
	}

	return { busy: busy, wait: wait, WAITS: WAITS.slice() };
})();

if (typeof module !== "undefined" && module.exports) {
	module.exports = BaserowBusy;
}
