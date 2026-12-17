// The row a grouped table source (formssource_GetTableData) keeps in each group, and the values of the rows of a group
// in an order. Four aggregations of forms_tableAggregations, with forms_tableGroupBy only:
// - last:<column> keeps, in each group, the row with the greatest value of the column (a date, a number, or id for the
//   order of creation); first:<column> the row with the smallest. On equal values the row created last (greatest id)
//   wins for last, the one created first for first. An empty value never wins over a value. The group row is then that
//   row, with every column of the source, its id and its order: a click opens the true row. One kept row per source.
// - previous:<column> (key previous_<column>) is the value of the column in the row that comes right after the kept
//   one in that order (the measure before the last one), empty when the group has one row.
// - list:<column> (key list_<column>) is the list of the values of the column, in ascending order of the column of
//   last/first (the oldest first): the 12 rows nearest the kept one, listN:<column> for N of them (1 to 100).
// previous and list follow the order of last/first; without them, the order of creation (id), the newest first.
// The groups are then ordered by the sort of the source on any column of the result, computed ones included
// (sortRows): a computed value is no field of Baserow, which cannot order the rows by it.
var baserowGroupedRows = (function () {
	var LIST_DEFAULT = 12;
	var LIST_MAX = 100;
	var text = function (value) {
		return value == null ? "" : "" + value;
	};
	var trim = function (value) {
		return text(value).replace(/^\s+|\s+$/g, "");
	};
	// the row aggregation a type names: {type, row: "keep"|"series", desc, limit}, null for another type
	var rowType = function (rawType) {
		var type = trim(rawType).toLowerCase();
		if (type == "last" || type == "first") {
			return { type: type, row: "keep", desc: type == "last" };
		}
		if (type == "previous") {
			return { type: type, row: "series" };
		}
		if (type == "list") {
			return { type: type, row: "series", limit: LIST_DEFAULT };
		}
		var listMatch = /^list(\d{1,3})$/.exec(type);
		if (listMatch != null) {
			var limit = parseInt(listMatch[1], 10);
			return limit >= 1 && limit <= LIST_MAX ? { type: "list", row: "series", limit: limit } : null;
		}
		return null;
	};
	// the type of a field, the result type of a formula, lookup, count or rollup
	var resultType = function (field) {
		if (field == null) {
			return null;
		}
		var type = text(field.type);
		if (["formula", "lookup", "rollup"].indexOf(type) != -1) {
			return field.formula_type != null ? text(field.formula_type) : null;
		}
		return type;
	};
	// the kind of order a column gives to the rows of a group: date, number, or null when it gives none
	var orderKind = function (field) {
		var type = resultType(field);
		if (["date", "created_on", "last_modified"].indexOf(type) != -1) {
			return "date";
		}
		if (["number", "autonumber", "rating", "duration", "count"].indexOf(type) != -1) {
			return "number";
		}
		return null;
	};
	// a date of Baserow ("2024-03-05", "2024-03-05T08:07:00.123456Z", "2024-03-05T09:07:00+01:00") as a text that sorts in
	// time order (UTC, the seconds and their fraction completed); null for any other value
	var dateKey = function (value) {
		var raw = text(value);
		if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
			return raw + "T00:00:00.000000000Z";
		}
		var match = raw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})?$/);
		if (match == null) {
			return null;
		}
		if (match[5] != null && match[5] != "Z" && !/^[+-]00:?00$/.test(match[5])) {
			var utc = new Date(raw);
			return isNaN(utc.getTime()) ? null : dateKey(utc.toISOString());
		}
		return match[1] + "T" + match[2] + ":" + (match[3] || "00") + "." + ((match[4] || "") + "000000000").substring(0, 9) + "Z";
	};
	var numberKey = function (value) {
		if (typeof value == "number") {
			return isFinite(value) ? value : null;
		}
		var raw = trim(value);
		if (raw == "" || !/^[-+]?(\d+([.,]\d*)?|[.,]\d+)([eE][-+]?\d+)?$/.test(raw)) {
			return null;
		}
		var number = parseFloat(raw.replace(",", "."));
		return isNaN(number) ? null : number;
	};
	// the value of a row in the order of its group: a cell as Baserow writes it (a select {id, value}: its value)
	var orderKey = function (value, kind) {
		if (value != null && typeof value == "object" && !Array.isArray(value)) {
			value = value.value;
		}
		if (value == null || value === "" || Array.isArray(value)) {
			return null;
		}
		return kind == "date" ? dateKey(value) : numberKey(value);
	};
	// -1 when the row a comes before the row b in the order of its group ({key, id}): the greatest key first when desc,
	// the smallest otherwise; an empty key after any value; on equal keys the greatest id first when desc
	var compare = function (a, b, desc) {
		if (a.key == null && b.key != null) {
			return 1;
		}
		if (a.key != null && b.key == null) {
			return -1;
		}
		if (a.key != null && b.key != null && a.key !== b.key) {
			return (a.key < b.key) != desc ? -1 : 1;
		}
		var aId = Number(a.id);
		var bId = Number(b.id);
		if (aId === bId || (isNaN(aId) && isNaN(bId))) {
			return 0;
		}
		if (isNaN(aId)) {
			return 1;
		}
		if (isNaN(bId)) {
			return -1;
		}
		return (aId < bId) != desc ? -1 : 1;
	};
	// the rows of a group a source keeps: the first ones in its order, size at most
	var series = function (size) {
		return { size: Math.max(1, Number(size) || 1), entries: [] };
	};
	// a row read for its group ({key, id, ...}); true when it is now the first row of the group (the kept one)
	var offer = function (state, entry, desc) {
		var entries = state.entries;
		var at = entries.length;
		while (at > 0 && compare(entry, entries[at - 1], desc) < 0) {
			at--;
		}
		if (at >= state.size) {
			return false;
		}
		entries.splice(at, 0, entry);
		if (entries.length > state.size) {
			entries.pop();
		}
		return at == 0;
	};
	// the sorts of a source, {"sorts": [{"name", "order"}]} or an order_by text (Name,-Age,"A, B"), as [{name, desc}]
	var parseSorts = function (rawSort) {
		var sortText = trim(rawSort);
		if (sortText == "" || sortText == "null") {
			return [];
		}
		var sorts = [];
		if (sortText.charAt(0) == "{") {
			var parsed = null;
			try {
				parsed = JSON.parse(sortText);
			} catch (e) {
				return [];
			}
			var list = parsed != null && Array.isArray(parsed.sorts) ? parsed.sorts : [];
			for (var i = 0; i < list.length; i++) {
				if (list[i] != null && trim(list[i].name) != "") {
					sorts.push({ name: trim(list[i].name), desc: list[i].order != "asc" });
				}
			}
			return sorts;
		}
		var items = sortText.match(/-?("(\\.|[^"\\])*"|[^,]+)/g) || [];
		for (var j = 0; j < items.length; j++) {
			var item = trim(items[j]);
			var desc = item.charAt(0) == "-";
			var name = trim(desc ? item.substring(1) : item);
			if (name.charAt(0) == "\"" && name.charAt(name.length - 1) == "\"") {
				name = name.substring(1, name.length - 1).replace(/\\(.)/g, "$1");
			}
			if (name != "") {
				sorts.push({ name: name, desc: desc });
			}
		}
		return sorts;
	};
	// the value of a cell of a row of the result for its sort: a number, a date key, a lower case text, null when empty
	var sortValue = function (cell, kind) {
		var value = cell != null && typeof cell == "object" && "value" in cell ? cell.value : cell;
		if (value != null && typeof value == "object" && !Array.isArray(value)) {
			value = value.value != null ? value.value : value.name;
		}
		if (Array.isArray(value)) {
			var parts = [];
			for (var i = 0; i < value.length; i++) {
				var part = value[i] != null && typeof value[i] == "object" ? (value[i].value != null ? value[i].value : value[i].name) : value[i];
				if (part != null && part !== "") {
					parts.push(text(part));
				}
			}
			value = parts.join(", ");
		}
		if (value == null || value === "") {
			return null;
		}
		if (kind == "number") {
			var number = numberKey(value);
			return number == null ? text(value).toLowerCase() : number;
		}
		if (kind == "date") {
			var key = dateKey(value);
			return key == null ? text(value).toLowerCase() : key;
		}
		return text(value).toLowerCase();
	};
	// the rows of a grouped result ordered by sorts [{name, desc}], kindOf(name) giving number, date or text: the empty
	// values first in ascending order and last in descending order (as Baserow sorts), equal rows in their order
	var sortRows = function (rows, sorts, kindOf) {
		if (!Array.isArray(rows) || sorts == null || sorts.length == 0) {
			return rows;
		}
		var decorated = [];
		for (var i = 0; i < rows.length; i++) {
			var values = [];
			for (var s = 0; s < sorts.length; s++) {
				values.push(sortValue(rows[i] != null ? rows[i][sorts[s].name] : null, kindOf != null ? kindOf(sorts[s].name) : null));
			}
			decorated.push({ row: rows[i], index: i, values: values });
		}
		decorated.sort(function (a, b) {
			for (var s = 0; s < sorts.length; s++) {
				var x = a.values[s];
				var y = b.values[s];
				if (x === y) {
					continue;
				}
				var order;
				if (x == null) {
					order = -1;
				} else if (y == null) {
					order = 1;
				} else if (typeof x == "number" && typeof y == "number") {
					order = x < y ? -1 : 1;
				} else {
					var xs = text(x);
					var ys = text(y);
					order = xs.localeCompare(ys);
					if (order == 0) {
						order = xs < ys ? -1 : (xs > ys ? 1 : 0);
					}
					if (order == 0) {
						continue;
					}
					order = order < 0 ? -1 : 1;
				}
				return sorts[s].desc ? -order : order;
			}
			return a.index - b.index;
		});
		var sorted = [];
		for (var d = 0; d < decorated.length; d++) {
			sorted.push(decorated[d].row);
		}
		return sorted;
	};
	// #2159: the sort of the groups of a source grouped without last: or first:, when one of its sorts names a column that
	// is neither a group column nor a key of the result (count, sum_Amount). Sorting the rows on such a column before
	// grouping them read only the first max_search_results rows: the groups are computed on the whole table instead, then
	// ordered here. A sort on a column the result aggregates orders the groups by the first such aggregation (-Amount with
	// sum:Amount: by sum_Amount, the greatest total first); a sort on another column orders them by its greatest value in
	// the group (descending) or its smallest (ascending), as the groups came in the order of their first row: a hidden
	// value the plugin computes (max:<column>, min:<column>, numbers and dates only), never part of the result. Returns
	// { sorts, hidden }: sorts [{name, desc}] for sortRows, hidden [{name, alias, type, column}] the values of the plugin;
	// null when every sort names a group column or a key of the result (the sorts are then applied as before).
	var HIDDEN_SORT_PREFIX = String.fromCharCode(0) + "c8o_sort_";
	var planGroupSorts = function (sorts, groupColumns, specs) {
		if (!Array.isArray(sorts) || sorts.length == 0 || groupColumns == null) {
			return null;
		}
		var resultKeys = { count: true };
		for (var k = 0; specs != null && k < specs.length; k++) {
			if (specs[k] != null && specs[k].key != null) {
				resultKeys[specs[k].key] = true;
			}
		}
		var planned = [];
		var hidden = [];
		var other = false;
		for (var i = 0; i < sorts.length; i++) {
			var sort = sorts[i];
			if (groupColumns.indexOf(sort.name) != -1 || resultKeys[sort.name] === true) {
				planned.push({ name: sort.name, desc: sort.desc });
				continue;
			}
			other = true;
			var aggregated = null;
			for (var s = 0; specs != null && s < specs.length && aggregated == null; s++) {
				var spec = specs[s];
				// a value of the group: not a list of values (previous:, list:) nor a distribution
				if (spec != null && spec.column == sort.name && spec.key != null && spec.row == null && spec.type != "distribution") {
					aggregated = spec;
				}
			}
			if (aggregated != null) {
				planned.push({ name: aggregated.key, desc: sort.desc });
				continue;
			}
			var hiddenSort = { name: HIDDEN_SORT_PREFIX + hidden.length, alias: "c8o_s" + hidden.length, type: sort.desc ? "max" : "min", column: sort.name };
			hidden.push(hiddenSort);
			planned.push({ name: hiddenSort.name, desc: sort.desc });
		}
		return other ? { sorts: planned, hidden: hidden } : null;
	};
	return { LIST_DEFAULT: LIST_DEFAULT, LIST_MAX: LIST_MAX, rowType: rowType, orderKind: orderKind, orderKey: orderKey,
		dateKey: dateKey, compare: compare, series: series, offer: offer, parseSorts: parseSorts, sortRows: sortRows,
		planGroupSorts: planGroupSorts };
})();

if (typeof module !== "undefined" && module.exports) {
	module.exports = baserowGroupedRows;
}
