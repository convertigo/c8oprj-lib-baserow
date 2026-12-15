// #link-columns (C8Oforms 2.4 tester feedback M7): columns of the linked table shown as columns of a list, without changing
// the schema. forms_config.link_columns [{link, column}] names, for a link_row column of the table (link), a column of its
// linked table (column): each row of the source gets a column "<link> › <column>" holding, for each linked row, {id, value},
// value being that column of the linked row, as Baserow gives the cells of a lookup field; the field of the table structure
// it adds is described as such a lookup (type lookup, array_formula_type the type of the column), read only, marked
// c8o_link_column, so the cells, their format and their display are built as for a lookup. Such a column is never sent to
// Baserow (a field it does not have): no filter, no sort, no group on it. The linked rows are read with the account of the
// source on a linked table that forms_config.link_row_table_id lists (the tables the owner of the source signed), their id
// and the columns shown only, page after page until every link is found (maxRows rows at most), as link_display reads them
// (js/link_display.js). A link column not of the table, a table not listed, a column the linked table does not have or of
// a type that cannot be shown this way (a file, a link, a list...): no column.
var baserowLinkColumns = (function () {
	var SEPARATOR = " \u203a ";
	var PAGE_SIZE = 200;
	var MAX_COLUMNS = 20;
	// the type of the items of the lookup the column is shown as, by the type of the column of the linked table
	var KINDS = {
		text: "text", long_text: "text", url: "text", email: "text", phone_number: "text", uuid: "text",
		number: "number", rating: "number", autonumber: "number", count: "number",
		boolean: "boolean",
		date: "date", created_on: "date", last_modified: "date",
		single_select: "single_select",
		duration: "duration"
	};
	// the options of the column of the linked table its cells are formatted with
	var OPTIONS = ["number_decimal_places", "number_separator", "number_prefix", "number_suffix", "number_negative", "max_value", "color", "style",
		"date_format", "date_include_time", "date_time_format", "date_show_tzinfo", "date_force_timezone", "duration_format", "select_options"];
	var text = function (value) {
		return value == null ? "" : "" + value;
	};
	var asList = function (value) {
		return value == null ? [] : (Array.isArray(value) ? value : [value]);
	};
	var isObject = function (value) {
		return value != null && typeof value == "object" && !Array.isArray(value);
	};
	var validName = function (value) {
		return typeof value == "string" && value !== "" && value.length <= 255;
	};

	/** The name of the column of the list: "<link> › <column>". */
	var nameOf = function (link, column) {
		return text(link) + SEPARATOR + text(column);
	};

	/** The names of the columns of link_columns ({name: link}), whatever their check: never sent to Baserow. */
	var names = function (linkColumns) {
		var out = {};
		asList(linkColumns).slice(0, MAX_COLUMNS).forEach(function (entry) {
			if (isObject(entry) && validName(entry.link) && validName(entry.column)) {
				out[nameOf(entry.link, entry.column)] = entry.link;
			}
		});
		return out;
	};

	/**
	 * The columns of link_columns to show: [{name, link, column, tableId}], for a link_row column of the table (structure: its
	 * fields) whose linked table is one of allowedTables (forms_config.link_row_table_id), whose name is no field of the table.
	 */
	var plan = function (linkColumns, structure, allowedTables) {
		var out = [];
		var allowed = asList(allowedTables).map(function (id) {
			return text(id);
		});
		var fields = asList(structure);
		var seen = {};
		fields.forEach(function (field) {
			if (field != null) {
				seen[text(field.name)] = true;
			}
		});
		asList(linkColumns).slice(0, MAX_COLUMNS).forEach(function (entry) {
			if (!isObject(entry) || !validName(entry.link) || !validName(entry.column)) {
				return;
			}
			var name = nameOf(entry.link, entry.column);
			if (seen[name] === true) {
				return;
			}
			var link = fields.filter(function (field) {
				return field != null && text(field.name) === entry.link;
			})[0];
			if (link == null || text(link.type) !== "link_row" || link.link_row_table_id == null) {
				return;
			}
			var tableId = text(link.link_row_table_id);
			if (!/^\d+$/.test(tableId) || allowed.indexOf(tableId) == -1) {
				return;
			}
			seen[name] = true;
			out.push({ name: name, link: entry.link, column: entry.column, tableId: tableId });
		});
		return out;
	};

	/** The type of the items of the lookup a column of the linked table is shown as, "" for one that cannot be shown. */
	var kindOf = function (field) {
		if (field == null) {
			return "";
		}
		var type = text(field.type);
		if (type == "formula") {
			var formulaType = text(field.formula_type);
			return ["text", "number", "boolean", "date", "single_select", "duration"].indexOf(formulaType) != -1 ? formulaType : "";
		}
		return KINDS.hasOwnProperty(type) ? KINDS[type] : "";
	};

	/**
	 * The fields the columns add to the structure of the table, described as lookups, from the fields of their linked tables
	 * (readFields(tableId) answers the fields of a table, or null): {fields, entries}, the entries whose column exists.
	 */
	var fields = function (entries, readFields) {
		var byTable = {};
		var out = { fields: [], entries: [] };
		asList(entries).forEach(function (entry) {
			if (!byTable.hasOwnProperty(entry.tableId)) {
				var read = null;
				try {
					read = readFields(entry.tableId);
				} catch (e) {
					read = null;
				}
				byTable[entry.tableId] = asList(read);
			}
			var target = byTable[entry.tableId].filter(function (field) {
				return field != null && text(field.name) === entry.column;
			})[0];
			var kind = kindOf(target);
			if (kind === "") {
				return;
			}
			var field = {
				name: entry.name, type: "lookup", formula_type: "array", array_formula_type: kind, read_only: true,
				c8o_link_column: "true", through_field_name: entry.link, target_field_name: entry.column
			};
			OPTIONS.forEach(function (option) {
				if (target[option] != null) {
					field[option] = target[option];
				}
			});
			out.fields.push(field);
			out.entries.push(entry);
		});
		return out;
	};

	/** The include parameter of Baserow for field names (user_field_names): each quoted when it holds a comma or a quote. */
	var fieldList = function (columns) {
		return asList(columns).map(function (name) {
			var value = text(name);
			return /[,"\\]/.test(value) ? "\"" + value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"" : value;
		}).join(",");
	};

	/**
	 * The cells of the columns for the rows (the results of Baserow, by user field names): row[name] = [{id, value}], one item
	 * per linked row found, in the order of the links. The linked rows are read by read(tableId, columns, page, size), the
	 * page of Baserow ({results, next}) or null, page after page until every link of the table is found, no page is left or
	 * maxRows rows are read. Answers {links, found}.
	 */
	var apply = function (rows, entries, read, maxRows) {
		var summary = { links: 0, found: 0 };
		var limit = maxRows > 0 ? maxRows : 2000;
		var byTable = {};
		asList(entries).forEach(function (entry) {
			(byTable[entry.tableId] = byTable[entry.tableId] || []).push(entry);
		});
		Object.keys(byTable).forEach(function (tableId) {
			var tableEntries = byTable[tableId];
			var ids = {};
			var missing = 0;
			asList(rows).forEach(function (row) {
				if (!isObject(row)) {
					return;
				}
				tableEntries.forEach(function (entry) {
					asList(row[entry.link]).forEach(function (link) {
						var id = isObject(link) ? text(link.id) : "";
						if (id !== "" && ids[id] !== true) {
							ids[id] = true;
							missing++;
						}
					});
				});
			});
			var columns = [];
			tableEntries.forEach(function (entry) {
				if (columns.indexOf(entry.column) == -1) {
					columns.push(entry.column);
				}
			});
			var linked = {};
			var readRows = 0;
			for (var page = 1; missing > 0 && readRows < limit; page++) {
				var answer = read(tableId, columns, page, PAGE_SIZE);
				if (!isObject(answer) || answer.error != null || answer.detail != null) {
					break;
				}
				var results = asList(answer.results);
				for (var r = 0; r < results.length; r++) {
					var found = results[r];
					var id = found != null ? text(found.id) : "";
					if (id !== "" && ids[id] === true && linked[id] == null) {
						linked[id] = found;
						missing--;
					}
				}
				readRows += results.length;
				if (results.length === 0 || answer.next == null || text(answer.next) === "") {
					break;
				}
			}
			asList(rows).forEach(function (row) {
				if (!isObject(row)) {
					return;
				}
				tableEntries.forEach(function (entry) {
					var cells = [];
					asList(row[entry.link]).forEach(function (link) {
						var id = isObject(link) ? text(link.id) : "";
						summary.links++;
						if (id !== "" && linked[id] != null) {
							var value = linked[id][entry.column];
							cells.push({ id: link.id, value: value === undefined ? null : value });
							summary.found++;
						}
					});
					row[entry.name] = cells;
				});
			});
		});
		return summary;
	};

	return { SEPARATOR: SEPARATOR, PAGE_SIZE: PAGE_SIZE, nameOf: nameOf, names: names, plan: plan, kindOf: kindOf, fields: fields, fieldList: fieldList, apply: apply };
})();

if (typeof module !== "undefined" && module.exports) {
	module.exports = baserowLinkColumns;
}
