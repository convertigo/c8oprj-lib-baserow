// formssource_GetRowFiles: the files of a file column of one row of a table source, read on the server for a caller that
// sends them on (C8Oforms: the files of a row attached to an e-mail). The read is a read of the source: the account of
// the source reads the row only once formscommon_CheckConfigNative allowed it (the owner of the source, or a respondent
// C8Oforms allows, BaserowPublishedSourceAuthorize kind formssource_GetRowFiles, with the published scope of the rows).
// - plan: the row id (digits only, never a path), the column (a column the source reads), the limits;
// - inScope: a respondent bounded by a published scope gets the row only when Baserow answers it for that scope, within
//   the rows the source reads (max_search_results), as the grid of the form shows them;
// - cell: the files of the column of the row, as Baserow answers them (name, visible_name, url, size, mime_type);
// - download: each file read from the URL Baserow gave (http or https only), into a new folder of java.io.tmpdir
//   (c8o-row-files-<random UUID>), the
//   limits checked on the sizes Baserow gives and again while reading (a file larger than announced stops the read).
// No dependency; no const, it can be included twice.
var baserowRowFiles = (function () {
	var MAX_COUNT = 10;
	var MAX_BYTES = 20971520;
	var text = function (value) {
		return value == null ? "" : "" + value;
	};
	var isArray = function (value) {
		return Object.prototype.toString.call(value) == "[object Array]";
	};
	var isObject = function (value) {
		return value != null && typeof value == "object" && !isArray(value);
	};
	var limit = function (value, fallback) {
		var number = parseInt(text(value), 10);
		return isNaN(number) || number < 0 ? fallback : number;
	};
	var fail = function (details, message) {
		return { error: { details: details, message: message } };
	};

	// The request checked: { tableId, rowId, column, maxCount, maxBytes, readsAll } or { error }.
	var plan = function (config, rowId, column, maxCount, maxBytes) {
		var parsed = config;
		if (!isObject(parsed)) {
			try {
				parsed = JSON.parse(text(config));
			}
			catch (e) {
				parsed = null;
			}
		}
		// the table as formscommon_CheckRow reads a row: the table_id of the configuration
		if (!isObject(parsed) || text(parsed.table_id).trim() == "") {
			return fail("invalid_source", "The source of this row cannot be read.");
		}
		var id = text(rowId).trim();
		if (!/^[0-9]{1,18}$/.test(id) || /^0+$/.test(id)) {
			return fail("invalid_row", "The row of this file is not a row id.");
		}
		var name = text(column).trim();
		if (name == "" || name.length > 255) {
			return fail("invalid_column", "The column of this file is not given.");
		}
		var columns = isArray(parsed.columns) ? parsed.columns.map(function (c) { return text(c).trim(); }) : [];
		var readsAll = parsed.columns == null || (isArray(parsed.columns) && parsed.columns.length === 0);
		if (!readsAll && columns.indexOf(name) == -1) {
			return fail("column_not_read", "The column " + name + " is not a column this source reads.");
		}
		return {
			tableId: text(parsed.table_id),
			rowId: id,
			column: name,
			readsAll: readsAll,
			maxCount: limit(maxCount, MAX_COUNT),
			maxBytes: limit(maxBytes, MAX_BYTES)
		};
	};

	// Whether the published scope bounds the rows: a filter tree, not { unbounded: true } nor empty (the owner).
	var bounded = function (scope) {
		var raw = text(scope).trim();
		if (raw == "" || raw == "null") {
			return false;
		}
		try {
			var parsed = JSON.parse(raw);
			return !(isObject(parsed) && parsed.unbounded === true && Object.keys(parsed).length === 1);
		}
		catch (e) {
			return true;
		}
	};

	// Whether the row is among the rows Baserow answers for the scope: readPage(page, size) gives the rows of a page (a
	// list of rows) and whether a next page exists ({ rows, next }), or null when the read failed. At most maxRows rows.
	var inScope = function (rowId, readPage, maxRows, size) {
		var pageSize = size > 0 ? size : 200;
		var read = 0;
		for (var page = 1; read < maxRows; page++) {
			var answer = readPage(page, pageSize);
			if (answer == null || !isArray(answer.rows)) {
				return { error: { details: "read_failed", message: "The row of this file cannot be read." } };
			}
			for (var i = 0; i < answer.rows.length && read < maxRows; i++, read++) {
				if (isObject(answer.rows[i]) && text(answer.rows[i].id) === text(rowId)) {
					return { found: true, row: answer.rows[i] };
				}
			}
			if (!answer.next || answer.rows.length == 0) {
				break;
			}
		}
		return { found: false };
	};

	// The files of the column of a row: [{ name, visibleName, url, size, mimeType }] or { error }.
	var cell = function (row, column) {
		if (!isObject(row)) {
			return fail("row_not_found", "The row of this file was not found.");
		}
		var value = Object.prototype.hasOwnProperty.call(row, column) ? row[column] : undefined;
		if (value === undefined) {
			return fail("column_not_found", "The row has no column " + column + ".");
		}
		if (value == null || value === "") {
			return { files: [] };
		}
		if (!isArray(value)) {
			return fail("not_a_file_column", "The column " + column + " is not a file column.");
		}
		var files = [];
		for (var i = 0; i < value.length; i++) {
			var file = value[i];
			if (!isObject(file) || text(file.url) == "" || text(file.name) == "") {
				return fail("not_a_file_column", "The column " + column + " is not a file column.");
			}
			files.push({
				name: text(file.name),
				visibleName: text(file.visible_name) != "" ? text(file.visible_name) : text(file.name),
				url: text(file.url),
				size: file.size != null && isFinite(+file.size) ? +file.size : -1,
				mimeType: text(file.mime_type)
			});
		}
		return { files: files };
	};

	var megabytes = function (bytes) {
		return (Math.round(bytes / 104857.6) / 10) + " MB";
	};

	// The limits on the sizes Baserow gives: { error } when more files or more bytes than allowed.
	var checkLimits = function (files, maxCount, maxBytes) {
		if (files.length > maxCount) {
			return fail("too_many", "This row has " + files.length + " files, " + maxCount + " at most.");
		}
		var total = 0;
		for (var i = 0; i < files.length; i++) {
			total += files[i].size > 0 ? files[i].size : 0;
		}
		if (total > maxBytes) {
			return fail("too_large", "The files of this row weigh " + megabytes(total) + ", " + megabytes(maxBytes) + " at most.");
		}
		return null;
	};

	// A file name only, as a mail or a download takes it.
	var fileName = function (name) {
		var value = text(name).replace(/[\u0000-\u001f\u007f]/g, "");
		value = value.substring(Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) + 1).trim();
		if (value == "" || value == "." || value == "..") {
			value = "file";
		}
		return value.length > 150 ? value.substring(value.length - 150) : value;
	};

	// http or https only
	var downloadable = function (url) {
		return /^https?:\/\/[^\s\/?#]+(?:[\/?#][^\s]*)?$/i.test(text(url));
	};

	// Reads the files into a new folder of java.io.tmpdir: { dir, files: [{ path, name, size, mimeType }] } or { error },
	// the folder deleted on error. open(url) answers a java.io.InputStream (with a connection), or throws.
	var download = function (files, maxBytes, open) {
		// a new folder of this read only, with a random name: <java.io.tmpdir>/c8o-row-files-<random UUID>
		var tmp = new java.io.File(java.lang.System.getProperty("java.io.tmpdir")).getCanonicalFile();
		var dir = new java.io.File(tmp, "c8o-row-files-" + java.util.UUID.randomUUID().toString());
		if (!dir.mkdir()) {
			return fail("read_failed", "A file of this row cannot be read.");
		}
		var written = [];
		var total = 0;
		var cleanup = function () {
			for (var w = 0; w < written.length; w++) {
				try {
					new java.io.File(written[w].path)["delete"]();
				}
				catch (e) {
				}
			}
			try {
				dir["delete"]();
			}
			catch (e) {
			}
		};
		for (var i = 0; i < files.length; i++) {
			if (!downloadable(files[i].url)) {
				cleanup();
				return fail("read_failed", "A file of this row cannot be read.");
			}
			var target = new java.io.File(dir, (i + 1) + "_" + fileName(files[i].visibleName));
			var input = null;
			var output = null;
			try {
				input = open(files[i].url);
				output = new java.io.FileOutputStream(target);
				written.push({ path: "" + target.getPath(), name: fileName(files[i].visibleName), size: 0, mimeType: files[i].mimeType });
				var buffer = java.lang.reflect.Array.newInstance(java.lang.Byte.TYPE, 65536);
				var count;
				while ((count = input.read(buffer)) != -1) {
					total += count;
					if (total > maxBytes) {
						output.close();
						output = null;
						cleanup();
						return fail("too_large", "The files of this row weigh more than " + megabytes(maxBytes) + ".");
					}
					output.write(buffer, 0, count);
				}
				written[written.length - 1].size = +target.length();
			}
			catch (e) {
				try {
					if (output != null) {
						output.close();
						output = null;
					}
				}
				catch (e2) {
				}
				cleanup();
				return fail("read_failed", "A file of this row cannot be read.");
			}
			finally {
				try {
					if (input != null) {
						input.close();
					}
				}
				catch (e3) {
				}
				try {
					if (output != null) {
						output.close();
					}
				}
				catch (e4) {
				}
			}
		}
		return { dir: "" + dir.getPath(), files: written };
	};

	return {
		plan: plan,
		bounded: bounded,
		inScope: inScope,
		cell: cell,
		checkLimits: checkLimits,
		fileName: fileName,
		downloadable: downloadable,
		download: download
	};
})();
