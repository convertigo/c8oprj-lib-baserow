


# lib_BaseRow

This is the Baserow connector for Convertigo. Use this connector to exchange data with Baserow databases.

## Requirements

This version needs a Convertigo engine with native sequences: **Convertigo 8.4.7 or later**. Its sources
(formssource_GetTableData, formssource_GetSelectData) and their sub-sequences are native sequences, with steps that
earlier engines (Convertigo 8.4.6 and before) do not have: these engines refuse the whole project. On them, use the
1.1.42-hotfix line of this library (XML sources, branch `8.4.x`).

The grouped sources use the c8oforms Baserow plugin when it is installed on the Baserow server (one request per
source, exact over the whole table); without it they read the rows, and the absence of the plugin is remembered for
5 minutes per Baserow server.

A grouped source may keep one row of each group: `last:<column>` in `forms_tableAggregations` keeps the row with the
greatest value of a date or number column (or `id`, the order of creation; ties: the greatest id), `first:<column>` the
smallest. The group row is then that row, with every column of the source, its own id and order. `previous:<column>`
(key `previous_<column>`) is the value of the column in the row before it, `list:<column>` / `listN:<column>` (key
`list_<column>`, N from 1 to 100, 12 by default) its values in the nearest rows, the oldest first. The c8oforms plugin
computes them from its version 0.4.0 (`last_row`, `first_row`, `previous`, `list`), exact on the whole table; without
it, the rows are read in the order of the groups, up to `max_search_results`. The groups follow the sort of the source
on any column of the result, computed ones included. A grouped or distinct source whose read stopped at
`max_search_results` with rows left answers `incomplete` and `rows_read`.

A source may read the rows of its table through one of the views of that table: `view_id` in its `forms_config` (the
id of a collaborative view that filters rows, as `formscommon_ViewsList` lists them). Baserow then applies the filters
of the view on top of the filters of the source and of the request, and orders the rows by the sorts of the view when
neither sorts them. The fields stay the `columns` of the source (the hidden fields of the view do not change them). A
grouped source with a view does not ask the c8oforms plugin (it does not read views): it groups the rows read through
the view, and the aggregations only the plugin computes answer an error. An invalid `view_id` fails the read.

The options of `formssource_GetSelectData` may also carry their row: `rowColumns` in its `forms_config` lists columns of
the source (each one in `columns`, 50 at most) that each option gives under `row`, each value as Baserow gives it (a text
or a number as is, a single select `{ id, value, color }`, a link or a multiple select a list of `{ id, value }`, files a
list of files, `null` when empty), and the answer gives the options of those columns under `fields`, as
`formssource_GetTableData` does with `lean_cells`. Those columns are read with the others; without `rowColumns`, or when
the source names no `columns`, an option is `{ displayValue, value, type }` as before.

## Symbols
This library uses the following symbols

| Symbol    | Usage |
|-----------|-------------------|
|lib_baserow.server  | the host name of the baserow server |
|lib_baserow.port    | the port baserow server, set to 443 for https, to 80 for http |
|lib_baserow.https   | set to true for https, to false otherwise |
|lib_baserow.password.secret| The baserow admin password |
|lib_baserow.adminuser| The baserow admin user email. |

For more technical informations : [documentation](./project.md)

- [Installation](#installation)
- [Sequences](#sequences)
    - [_disabled_formssource_GetSelectDataOld](#_disabled_formssource_getselectdataold)
    - [_disabled_formssource_GetTableDataOld](#_disabled_formssource_gettabledataold)
    - [AdminLogin](#adminlogin)
    - [AdminUserCreate](#adminusercreate)
    - [AdminUserDelete](#adminuserdelete)
    - [AssetFileUpload](#assetfileupload)
    - [ClearTableIdCache](#cleartableidcache)
    - [DatabaseTokenCreate](#databasetokencreate)
    - [DatabaseTokenDelete](#databasetokendelete)
    - [DatabaseTokenList](#databasetokenlist)
    - [FieldsList](#fieldslist)
    - [FieldsListApiKey](#fieldslistapikey)
    - [forms_AddRow](#forms_addrow)
    - [forms_AddRowFromData](#forms_addrowfromdata)
    - [forms_DeleteRow](#forms_deleterow)
    - [formscommon_ApplicationsList](#formscommon_applicationslist)
    - [formscommon_CheckConfig](#formscommon_checkconfig)
    - [formscommon_FieldsList](#formscommon_fieldslist)
    - [formscommon_ViewsList](#formscommon_viewslist)
    - [formssource_GetFieldValues](#formssource_getfieldvalues)
    - [formssource_GetSelectData](#formssource_getselectdata)
    - [formssource_GetTableData](#formssource_gettabledata)
    - [FSExecuteView](#fsexecuteview)
    - [FSPullAndPushTable](#fspullandpushtable)
    - [GroupsList](#groupslist)
    - [TableBulkExportToCSV](#tablebulkexporttocsv)
    - [TableBulkExportWaitFInished](#tablebulkexportwaitfinished)
    - [TableBulkImportFromCSV](#tablebulkimportfromcsv)
    - [TableBulkUpdateFromCSV](#tablebulkupdatefromcsv)
    - [TableCreateColumn](#tablecreatecolumn)
    - [TableCreateRow](#tablecreaterow)
    - [TableCreateRowApiKey](#tablecreaterowapikey)
    - [TableCreateRows](#tablecreaterows)
    - [TableCreateRowsApiKey](#tablecreaterowsapikey)
    - [TableCreateView](#tablecreateview)
    - [TableCreateViewFilter](#tablecreateviewfilter)
    - [TableDeleteAllRows](#tabledeleteallrows)
    - [TableDeleteRow](#tabledeleterow)
    - [TableDeleteView](#tabledeleteview)
    - [TableGetData](#tablegetdata)
    - [TableGetDataApiKey](#tablegetdataapikey)
    - [TableGetRowByIdApiKey](#tablegetrowbyidapikey)
    - [TableGetViews](#tablegetviews)
    - [TableReadRow](#tablereadrow)
    - [TableUpdateRow](#tableupdaterow)
    - [TableUpdateRowApiKey](#tableupdaterowapikey)
    - [TokenGetOrRefresh](#tokengetorrefresh)


## Installation

1. In your Convertigo Studio use `File->Import->Convertigo->Convertigo Project` and hit the `Next` button
2. In the dialog `Project remote URL` field, paste the text below:
   <table>
     <tr><td>Usage</td><td>Click the copy button</td></tr>
     <tr><td>To contribute</td><td>

     ```
     lib_BaseRow=https://github.com/convertigo/c8oprj-lib-baserow.git:branch=8.4.7.x
     ```
     </td></tr>
     <tr><td>To simply use</td><td>

     ```
     lib_BaseRow=https://github.com/convertigo/c8oprj-lib-baserow/archive/8.4.7.x.zip
     ```
     </td></tr>
    </table>
3. Click the `Finish` button. This will automatically import the __lib_BaseRow__ project


## Sequences

### _disabled_formssource_GetSelectDataOld

Get data from a Baserow table. You will be able to choose the Baserow columns for the names to be displayed in the select dropdown list and the column for the values of each name.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Choose a table in Baserow</td>
</tr>
<tr>
<td>forms_filter</td><td>Filters
</td>
</tr>
<tr>
<td>forms_Filter</td><td>Define a filter to apply to Baserow table</td>
</tr>
<tr>
<td>model</td><td>If true, just return one line of data so that No Code studio can compte the table model</td>
</tr>
</table>

### _disabled_formssource_GetTableDataOld

Get data from a Baserow table for a data grid. Each column of the Baserow table will be displayed as the same column in the data grid

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Choose a table in Baserow</td>
</tr>
<tr>
<td>forms_tableFilter</td><td>Define a filter to apply to Baserow table</td>
</tr>
<tr>
<td>model</td><td>If true, just return one line of data so that No Code studio can compte the table model</td>
</tr>
</table>

### AdminLogin

Establishes a session with Baserow. Must be called before any other API

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>email</td><td>The Base row admin email</td>
</tr>
<tr>
<td>password</td><td>The baserow admin password</td>
</tr>
<tr>
<td>use_refresh</td><td>Use the refresh_token stored in the HTTP session before falling back to username/password login.</td>
</tr>
</table>

### AdminUserCreate

Create a user

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>email</td><td></td>
</tr>
<tr>
<td>name</td><td></td>
</tr>
<tr>
<td>password</td><td></td>
</tr>
</table>

### AdminUserDelete

Delete a User

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>user_id</td><td>The id of the user to delete</td>
</tr>
</table>

### AssetFileUpload

Uploads a file asset, the returned link can be used to be set as a value of a 'file' Type cell

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td>The API Key</td>
</tr>
<tr>
<td>file</td><td>A File variable holding the path to the file to be uploaded</td>
</tr>
</table>

### ClearTableIdCache

### DatabaseTokenCreate

Create a Token to acess databases within a group. This token will hold permissions to specific databases in the group

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>group_id</td><td>The ID of the group holding the databases to get a token to (Unique)</td>
</tr>
<tr>
<td>name</td><td>Token Name</td>
</tr>
</table>

### DatabaseTokenDelete

Delete a previously created Token by providing its id

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>token_id</td><td>Deletes the token related to the provided value.</td>
</tr>
</table>

### DatabaseTokenList

Create a Token to acess databases within a group. This token will hold permissions to specific databases in the group

### FieldsList

Lists all the fields in a baserow table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>table_id</td><td>Returns only the fields of the table related to the provided value.</td>
</tr>
</table>

### FieldsListApiKey

Lists all the fields in a baserow table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>table_id</td><td>Returns only the fields of the table related to the provided value.</td>
</tr>
</table>

### forms_AddRow

Add or update a row in a table. If a column in the table has the same name as the technical ID of a form field, the data will be inserted into that column. If the 'Columns creation' option is enabled, a column will be created when the technical ID of a form field does not match any column in the form. Form fields can be of any type, but typically, selection lists are mapped to linked columns.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>doc</td><td></td>
</tr>
<tr>
<td>forms_appendFiles</td><td>When the row is updated (Identifier set), the files sent to a file column are added to the files the row already has, each file once, instead of replacing them. A file column sent without a new file keeps its files</td>
</tr>
<tr>
<td>forms_config</td><td>Choose a table in the no-code database</td>
</tr>
<tr>
<td>forms_createColumn</td><td>Create a column if a field identifier does not match any column in the table</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
<tr>
<td>forms_id</td><td>The Identifier of the row to update. If not set, the action will add a row. If set, all row's columns identified by the 'technicalID' will be updated</td>
</tr>
<tr>
<td>originalDoc</td><td></td>
</tr>
<tr>
<td>richTextMarkdown</td><td>Set by C8Oforms, never by a form. true - a long text column whose rich text is enabled takes the Markdown of a formatted answer (valueMarkdown, computed by C8Oforms from the sanitized formatting of the answer) instead of its text. Any other column, or an answer without valueMarkdown, takes its text as before. Off when empty</td>
</tr>
</table>

### forms_AddRowFromData

Add or update a row in a table. Add columns to fill by pressing the + button, and entering a column name and a value for the column. This operation can be repeated as many times as necessary. If 'Create Columns' option is enabled, a column will be created when the provided column name does not match any column in the table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>doc</td><td></td>
</tr>
<tr>
<td>forms_appendFiles</td><td>When the row is updated (Identifier set), the files sent to a file column are added to the files the row already has, each file once, instead of replacing them. A file column sent without a new file keeps its files</td>
</tr>
<tr>
<td>forms_config</td><td>Choose a table in the no-code database</td>
</tr>
<tr>
<td>forms_createColumn</td><td>Create a column if a field identifier does not match any column in the table</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
<tr>
<td>forms_freeVars</td><td>Enter a column name and a value to associate with it</td>
</tr>
<tr>
<td>forms_id</td><td>The Identifier of the row to update. If not set, the action will add a row. If set, all row's columns identified by the 'technicalID' will be updated</td>
</tr>
<tr>
<td>originalDoc</td><td></td>
</tr>
<tr>
<td>richTextMarkdown</td><td>Set by C8Oforms, never by a form. true - a long text column whose rich text is enabled takes the Markdown of a formatted answer (valueMarkdown, computed by C8Oforms from the sanitized formatting of the answer) instead of its text. Any other column, or an answer without valueMarkdown, takes its text as before. Off when empty</td>
</tr>
</table>

### forms_DeleteRow

Deletes a data row from a table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>doc</td><td></td>
</tr>
<tr>
<td>forms_config</td><td>Choose a table in the no-code database</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
<tr>
<td>forms_id</td><td>The Identifier of the row to delete</td>
</tr>
<tr>
<td>originalDoc</td><td></td>
</tr>
</table>

### formscommon_ApplicationsList

Lists all applications (databases) in baserow

### formscommon_CheckConfig

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Fills the select component from data with a given configuration. The first column will be the displayed item in the select, the second column will be the value of this item</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source. Falls back to forms_config.form_id when omitted.</td>
</tr>
</table>

### formscommon_FieldsList

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Choose a table in Baserow</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
</table>

### formscommon_ViewsList

The views of a table a source may read its rows through (forms_config view_id): the collaborative views that filter
rows (every type but form), as id, name and type, read with the Baserow account of the editor. For the view picker
of the configuration of a source: forms_config {table_id, editor}, editor the authenticated user.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>{"table_id": "&lt;workspace&gt;~&gt;&lt;base&gt;~&gt;&lt;table&gt;" or its id, "editor": the authenticated user}</td>
</tr>
</table>

### formssource_GetFieldValues

Retrieve all possible values from a dropdown list.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Choose a table</td>
</tr>
<tr>
<td>forms_filter</td><td>Filters
</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
<tr>
<td>model</td><td>If true, return a one-line model describing fields for No Code Studio filter configuration.</td>
</tr>
</table>

### formssource_GetSelectData

Get data from the no-code database table. You will be able to choose the columns for the names to be displayed in the select dropdown list and the column for the values of each name.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Choose a table</td>
</tr>
<tr>
<td>forms_filter</td><td>Filters
</td>
</tr>
<tr>
<td>forms_Filter</td><td>Define a filter to apply to a table</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
<tr>
<td>forms_tableDistinct</td><td><b>Optional.</b><br/>Enter one or more column names separated by commas to remove duplicates.<br/><b>Example:</b> 

```
Country,City
```

<br/><b>Result:</b> only the first row found for each combination of values is kept.<br/><b>Use this field when you want one line per unique combination.</b></td>
</tr>
<tr>
<td>forms_tableSort</td><td>Define a sort order to apply to a table</td>
</tr>
<tr>
<td>max_search_results</td><td>Maximum number of Baserow rows scanned by this source.</td>
</tr>
<tr>
<td>model</td><td>If true, just return one line of data so that No Code studio can compte the table model</td>
</tr>
</table>

### formssource_GetTableData

Get data from the no-code database table for a data grid. Each column of the table will be displayed as the same column in the data grid

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>forms_config</td><td>Choose a table</td>
</tr>
<tr>
<td>forms_form_id</td><td>Real id of the form currently calling this source.</td>
</tr>
<tr>
<td>forms_tableAggregations</td><td><b>Optional.</b><br/>Use this field only with <b>Group by</b>.<br/>Enter one or more aggregations separated by commas.<br/><b>Examples:</b> 

```
count
```

, 

```
sum:Amount
```

, 

```
avg:Amount
```

, 

```
min:Date
```

, 

```
max:Score
```

<br/><b>Recommended use:</b><ul><li>

```
count
```

 for any grouped data</li><li>

```
sum
```

 and 

```
avg
```

 only for numeric columns</li><li>

```
min
```

 and 

```
max
```

 for simple single-value columns</li></ul><b>Not supported:</b> files, linked rows, multiple selections, or other multi-value columns.<br/><b>If this field is empty, 

```
count
```

 is used by default.</b></td>
</tr>
<tr>
<td>forms_tableDistinct</td><td><b>Optional.</b><br/>Enter one or more column names separated by commas to remove duplicates.<br/><b>Example:</b> 

```
Country,City
```

<br/><b>Result:</b> only the first row found for each combination of values is kept.<br/><b>Use this field when you want one line per unique combination.</b></td>
</tr>
<tr>
<td>forms_tableFilter</td><td>Define a filter to apply to a table</td>
</tr>
<tr>
<td>forms_tableGroupBy</td><td><b>Optional.</b><br/>Enter one or more column names separated by commas to group the rows.<br/><b>Example:</b> 

```
Service,Region
```

<br/><b>Result:</b> one row per combination of values, with the aggregation columns defined below.<br/><b>If Aggregations is empty, a 

```
count
```

 column is returned by default.</b><br/><b>If this field is filled in, Distinct is ignored.</b></td>
</tr>
<tr>
<td>forms_tableSort</td><td>Define a sort order to apply to a table</td>
</tr>
<tr>
<td>max_search_results</td><td>Maximum number of Baserow rows scanned by this source.</td>
</tr>
<tr>
<td>model</td><td>If true, just return one line of data so that No Code studio can compte the table model</td>
</tr>
</table>

### FSExecuteView

Execute a FullSync View

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>_use_ddoc</td><td></td>
</tr>
<tr>
<td>_use_descending</td><td></td>
</tr>
<tr>
<td>_use_endkey</td><td></td>
</tr>
<tr>
<td>_use_group</td><td></td>
</tr>
<tr>
<td>_use_group_level</td><td></td>
</tr>
<tr>
<td>_use_key</td><td></td>
</tr>
<tr>
<td>_use_limit</td><td></td>
</tr>
<tr>
<td>_use_reduce</td><td></td>
</tr>
<tr>
<td>_use_startkey</td><td></td>
</tr>
<tr>
<td>_use_view</td><td></td>
</tr>
</table>

### FSPullAndPushTable

Push a BaserowTable to FullSync for offline access

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>chunkSize</td><td></td>
</tr>
<tr>
<td>table_id</td><td>The table id to create and start an export job for</td>
</tr>
</table>

### GroupsList

Lists all Groups for the current user

### TableBulkExportToCSV

Exports a Table to CSV.. Export status must me monitored with the TableBulkExportWaitFinished sequence

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>table_id</td><td>The table id to create and start an export job for</td>
</tr>
</table>

### TableBulkExportWaitFInished

Wait for an export job to be finished. Will return the URL to the exported data

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>job_id</td><td>The job id to lookup information about.</td>
</tr>
</table>

### TableBulkImportFromCSV

Uploads a CSV to a table. Each CSV column will be mapped to the existing table Column. If there is more columns in the CSV than in the table additional columns will not be mapped.



**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>chunkSize</td><td>The Number of lines imported for each loop</td>
</tr>
<tr>
<td>files</td><td>List of CSV files to be imported in the table . Can be only one</td>
</tr>
<tr>
<td>fileSeparator</td><td>The column seperatorr ( , or ; )</td>
</tr>
<tr>
<td>firstLineColumn</td><td>Set to true if the first CSV lines represents columns names</td>
</tr>
<tr>
<td>quoteChar</td><td>The character to be used to identify strings ion the CSV file (Usually " but can be ')</td>
</tr>
<tr>
<td>table_id</td><td>The table ID (Can also be a generic 'Workspace~>Base~>Table' definition)</td>
</tr>
</table>

### TableBulkUpdateFromCSV

Updates or inserts data in a Table from a CSV file. Given a list of column names, the sequence will update all lines from the CSV where the column names will be considered as unique ids. If CSV file contains lines not matching the columns names, they will be added to the table.


**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>chunkSize</td><td>The Number of lines imported for each loop</td>
</tr>
<tr>
<td>files</td><td>List of CSV files to be imported in the table . Can be only one</td>
</tr>
<tr>
<td>fileSeparator</td><td>The column seperatorr ( , or ; )</td>
</tr>
<tr>
<td>firstLineColumn</td><td>Set to true if the first CSV lines represents columns names</td>
</tr>
<tr>
<td>quoteChar</td><td>The character to be used to identify strings ion the CSV file (Usually " but can be ')</td>
</tr>
<tr>
<td>table_id</td><td>The table ID (Can also be a generic 'Workspace~>Base~>Table' definition)</td>
</tr>
<tr>
<td>uniqueFields</td><td>List of fields name  representing an unique line in the CSV identifying the line to be updated in the table. (Can be only one field)</td>
</tr>
</table>

### TableCreateColumn

Creates a field (column) in a table. A creation refused by a busy Baserow (HTTP 409: the table or a field held by another operation, such as the update of the search index of a table just created, an undo/redo lock or a deadlock) is made again after 0.5, 1 then 2 s; still refused, the refusal is answered as is.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>data</td><td>A JSON object with each field name and value</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TableCreateRow

Creates a row  in a table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>before</td><td>If provided then the newly created row will be positioned before the row with the provided id.</td>
</tr>
<tr>
<td>data</td><td>A JSON object with each field name and value</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TableCreateRowApiKey

Creates a row  in a table using an apikey instead of credentials

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>before</td><td>If provided then the newly created row will be positioned before the row with the provided id.</td>
</tr>
<tr>
<td>data</td><td>A JSON object with each field name and value</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TableCreateRows

Creates a row  in a table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>data</td><td>A JSON object with each field name and value</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TableCreateRowsApiKey

Creates a row  in a table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>data</td><td>A JSON object with each field name and value, such as: {"items" : [{"field1":"value1", "field2": "value2"}, {"field1":"value1B", "field2": "value2B"}]}</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
<tr>
<td>user_field_names</td><td>A flag query parameter which if provided this endpoint will expect and return the user specified field names instead of internal Baserow field names (field_123 etc).</td>
</tr>
</table>

### TableCreateView

Creates a new view for the table related

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>data</td><td></td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TableCreateViewFilter

Updates the existing filter if the authorized user has access to the related database's group.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>data</td><td></td>
</tr>
<tr>
<td>table_id</td><td>Returns only the fields of the table related to the provided value.</td>
</tr>
<tr>
<td>view_id</td><td>Creates a filter for the view related to the provided value.</td>
</tr>
</table>

### TableDeleteAllRows

Deletes all rows from a table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>chunkSize</td><td>The Number of lines deleted for each loop</td>
</tr>
<tr>
<td>table_id</td><td>The table ID (Can also be a generic 'Workspace~>Base~>Table' definition)</td>
</tr>
</table>

### TableDeleteRow

deletes a row from a  from a given table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>row_id</td><td>Deletes the row related to the value.</td>
</tr>
<tr>
<td>table_id</td><td>Returns the rows of the table related to the provided value.</td>
</tr>
</table>

### TableDeleteView

Deletes the existing view if the authorized user has access to the related database's group. Note that all the related settings of the view are going to be deleted also. The data stays intact after deleting the view because this is related to the table and not the view.

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>view_id</td><td>Deletes the view related to the provided value.</td>
</tr>
</table>

### TableGetData

Gets data from a given table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>describeStructure</td><td></td>
</tr>
<tr>
<td>exclude</td><td>All the fields are included in the response by default. You can select a subset of fields by providing the exclude query parameter. If you for example provide the following GET parameter `exclude=field_1,field_2` then the fields with id `1` and id `2` are going to be excluded from the selection and response. If the `user_field_names` parameter is provided then instead exclude should be a comma separated list of the actual field names. For field names with commas you should surround the name with quotes like so: `exclude=My Field,"Field With , "`. A backslash can be used to escape field names which contain double quotes like so: `exclude=My Field,Field with \"`.</td>
</tr>
<tr>
<td>filterExpression</td><td>A JSON Structure representing the filters in the form :

```
{
	"mode": "AND",  // Can be AND or OR
	"filters": [
		{
			"field": "Name",  	// The name of the column to filter on
			"op": "contains",	// the operation, can be any of the operations described below
			"value": "Little"	// The value of the filter operation
		},
		{
			"field": "Description",
			"op": "contains",
			"value": "1954"
		}
	]
}
```

### operations

|Filter	|Example value	| Full example |
|-------|---------------|--------------|
|equal	|string	|field is 'string'|
|not_equal	|string	|field is not 'string'|
|date_equal	|2020-01-01	|field is date '2020-01-01'|
|date_not_equal	|2020-01-01	|field is not date '2020-01-01'|
|date_equals_today	|	|field is today|
|date_before_today	|	|field is before today|
|date_after_today	|	|field is after today|
|date_equals_days_ago	|Europe/Paris?1	|field is days ago 'Europe/Paris?1'|
|date_equals_months_ago	|Europe/Paris?1	|field is months ago 'Europe/Paris?1'|
|date_equals_years_ago	|Europe/Paris?1	|field is years ago 'Europe/Paris?1'|
|date_equals_week	|	|field in this week|
|date_equals_month	|	|field in this month|
|date_equals_year	|	|field in this year|
|date_equals_day_of_month|	1	|field day of month is '1'|
|date_before	|2020-01-01	|field is before date '2020-01-01'|
|date_after	|2020-01-01	|field is after date '2020-01-01'|
|contains	|string	|field contains 'string'|
|filename_contains|	string|	field filename contains 'string'|
|has_file_type|	image / document	|field has file type 'image / document'|
|contains_not 	string	|field contains not 'string'|
|length_is_lower_than	|5	|field length is lower than '5'|
|higher_than	|100|	field higher than '100'|
|lower_than	|100|	field lower than '100'|
|single_select_equal|	1	|field is '1'|
|single_select_not_equal|	1	|field is not '1'|
|boolean|	true|	field is 'true'|
|link_row_has|	1|	field has '1'|
|link_row_has_not|	1	|field has not '1'|
|link_row_contains|	string	|field contains 'string'|
|link_row_not_contains|	string|	field contains not 'string'|
|multiple_select_has|	1|	field has '1'|
|multiple_select_has_not|	1|	field has not '1'|
|empty|		|field is empty|
|not_empty|		|field is not empty|

A value naming several options or linked rows (a list, or labels or ids separated by commas such as `Red, Blue`) keeps the rows having any of them with single_select_equal, multiple_select_has and link_row_has (row ids), and the rows having none of them with single_select_not_equal, multiple_select_has_not and link_row_has_not. A label holding a comma stays one option.
</td>
</tr>
<tr>
<td>include_fields</td><td>All the fields are included in the response by default. You can select a subset of fields by providing the include query parameter. If you for example provide the following GET parameter `include=field_1,field_2` then only the fields withid `1` and id `2` are going to be selected and included in the response. If the `user_field_names` parameter is provided then instead include should be a comma separated list of the actual field names. For field names with commas you should surround the name with quotes like so: `include=My Field,"Field With , "`. A backslash can be used to escape field names which contain double quotes like so: `include=My Field,Field with \"`.</td>
</tr>
<tr>
<td>order_by</td><td>Optionally the rows can be ordered by provided field ids separated by comma. By default a field is ordered in ascending (A-Z) order, but by prepending the field with a '-' it can be ordered descending (Z-A). If the `user_field_names` parameter is provided then instead order_by should be a comma separated list of the actual field names. For field names with commas you should surround the name with quotes like so: `order_by=My Field,"Field With , "`. A backslash can be used to escape field names which contain double quotes like so: `order_by=My Field,Field with \"`.</td>
</tr>
<tr>
<td>page</td><td>Defines which page of rows should be returned.</td>
</tr>
<tr>
<td>search</td><td>If provided only rows with data that matches the search query are going to be returned.</td>
</tr>
<tr>
<td>size</td><td>Defines how many rows should be returned per page.</td>
</tr>
<tr>
<td>table_id</td><td>Returns the rows of the table related to the provided value.</td>
</tr>
<tr>
<td>view_id</td><td>Includes all the filters and sorts of the provided view.</td>
</tr>
</table>

### TableGetDataApiKey

Gets data from a given table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>exclude</td><td>All the fields are included in the response by default. You can select a subset of fields by providing the exclude query parameter. If you for example provide the following GET parameter `exclude=field_1,field_2` then the fields with id `1` and id `2` are going to be excluded from the selection and response. If the `user_field_names` parameter is provided then instead exclude should be a comma separated list of the actual field names. For field names with commas you should surround the name with quotes like so: `exclude=My Field,"Field With , "`. A backslash can be used to escape field names which contain double quotes like so: `exclude=My Field,Field with \"`.</td>
</tr>
<tr>
<td>filterExpression</td><td>A JSON Structure representing the filters in the form :

```
{
	"mode": "AND",  // Can be AND or OR
	"filters": [
		{
			"field": "Name",  	// The name of the column to filter on
			"op": "contains",	// the operation, can be any of the operations described below
			"value": "Little"	// The value of the filter operation
		},
		{
			"field": "Description",
			"op": "contains",
			"value": "1954"
		}
	]
}
```

### operations

|Filter	|Example value	| Full example |
|-------|---------------|--------------|
|equal	|string	|field is 'string'|
|not_equal	|string	|field is not 'string'|
|date_equal	|2020-01-01	|field is date '2020-01-01'|
|date_not_equal	|2020-01-01	|field is not date '2020-01-01'|
|date_equals_today	|	|field is today|
|date_before_today	|	|field is before today|
|date_after_today	|	|field is after today|
|date_equals_days_ago	|Europe/Paris?1	|field is days ago 'Europe/Paris?1'|
|date_equals_months_ago	|Europe/Paris?1	|field is months ago 'Europe/Paris?1'|
|date_equals_years_ago	|Europe/Paris?1	|field is years ago 'Europe/Paris?1'|
|date_equals_week	|	|field in this week|
|date_equals_month	|	|field in this month|
|date_equals_year	|	|field in this year|
|date_equals_day_of_month|	1	|field day of month is '1'|
|date_before	|2020-01-01	|field is before date '2020-01-01'|
|date_after	|2020-01-01	|field is after date '2020-01-01'|
|contains	|string	|field contains 'string'|
|filename_contains|	string|	field filename contains 'string'|
|has_file_type|	image / document	|field has file type 'image / document'|
|contains_not 	string	|field contains not 'string'|
|length_is_lower_than	|5	|field length is lower than '5'|
|higher_than	|100|	field higher than '100'|
|lower_than	|100|	field lower than '100'|
|single_select_equal|	1	|field is '1'|
|single_select_not_equal|	1	|field is not '1'|
|boolean|	true|	field is 'true'|
|link_row_has|	1|	field has '1'|
|link_row_has_not|	1	|field has not '1'|
|link_row_contains|	string	|field contains 'string'|
|link_row_not_contains|	string|	field contains not 'string'|
|multiple_select_has|	1|	field has '1'|
|multiple_select_has_not|	1|	field has not '1'|
|empty|		|field is empty|
|not_empty|		|field is not empty|
</td>
</tr>
<tr>
<td>include_fields</td><td>All the fields are included in the response by default. You can select a subset of fields by providing the include query parameter. If you for example provide the following GET parameter `include=field_1,field_2` then only the fields withid `1` and id `2` are going to be selected and included in the response. If the `user_field_names` parameter is provided then instead include should be a comma separated list of the actual field names. For field names with commas you should surround the name with quotes like so: `include=My Field,"Field With , "`. A backslash can be used to escape field names which contain double quotes like so: `include=My Field,Field with \"`.</td>
</tr>
<tr>
<td>order_by</td><td>Optionally the rows can be ordered by provided field ids separated by comma. By default a field is ordered in ascending (A-Z) order, but by prepending the field with a '-' it can be ordered descending (Z-A). If the `user_field_names` parameter is provided then instead order_by should be a comma separated list of the actual field names. For field names with commas you should surround the name with quotes like so: `order_by=My Field,"Field With , "`. A backslash can be used to escape field names which contain double quotes like so: `order_by=My Field,Field with \"`.</td>
</tr>
<tr>
<td>page</td><td>Defines which page of rows should be returned.</td>
</tr>
<tr>
<td>search</td><td>If provided only rows with data that matches the search query are going to be returned.</td>
</tr>
<tr>
<td>size</td><td>Defines how many rows should be returned per page.</td>
</tr>
<tr>
<td>table_id</td><td>Returns the rows of the table related to the provided value.</td>
</tr>
<tr>
<td>view_id</td><td>Includes all the filters and sorts of the provided view.</td>
</tr>
</table>

### TableGetRowByIdApiKey

Gets data from a given table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>row_id</td><td>Returns the row related the provided value.</td>
</tr>
<tr>
<td>table_id</td><td>Returns the rows of the table related to the provided value.</td>
</tr>
</table>

### TableGetViews

List all views for the table related

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>include</td><td>A comma separated list of extra attributes to include on each view in the response. The supported attributes are filters, sortings and decorations. For example include=filters,sortings will add the attributes filters and sortings to every returned view, containing a list of the views filters and sortings respectively.</td>
</tr>
<tr>
<td>limit</td><td>The maximum amount of views that must be returned. This endpoint doesn't support pagination, but if you for example just need to fetch the first view, you can do that by setting a limit. There isn't a limit by default.</td>
</tr>
<tr>
<td>table_id</td><td>Returns only views of the table related to the provided value.</td>
</tr>
<tr>
<td>type</td><td>Optionally filter on the view type. If provided, only views of that type will be returned.</td>
</tr>
</table>

### TableReadRow

Reads a row from a  from a given table

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>row_id</td><td>Deletes the row related to the value.</td>
</tr>
<tr>
<td>table_id</td><td>Returns the rows of the table related to the provided value.</td>
</tr>
</table>

### TableUpdateRow

Updates a row in a table 

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>data</td><td></td>
</tr>
<tr>
<td>row_id</td><td>Insert row in this table_id</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TableUpdateRowApiKey

Updates a row in a table ising apikey instead of credentials

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>apikey</td><td></td>
</tr>
<tr>
<td>data</td><td></td>
</tr>
<tr>
<td>row_id</td><td>Insert row in this table_id</td>
</tr>
<tr>
<td>table_id</td><td>Insert row in this table_id</td>
</tr>
</table>

### TokenGetOrRefresh

Gets a token or refresh it if the token is expired the Token will be placed in the current user session

**variables**

<table>
<tr>
<th>name</th><th>comment</th>
</tr>
<tr>
<td>email</td><td>The Base row admin email</td>
</tr>
<tr>
<td>password</td><td>The baserow admin password</td>
</tr>
</table>



