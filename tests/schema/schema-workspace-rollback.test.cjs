// js/baserow_schema.js, the rollback of a run that created its workspace (create.workspace and a workspaceName the user
// had no workspace of): with options.deleteCreatedWorkspace, once the base of the run is deleted, the workspace is
// deleted for good too, but only that workspace, still one of the user's, still under its name, and empty (no
// application, nothing in its trash). Without the option, or for a workspace the run did not create, nothing changes:
// the rollback deletes the base only (C8Oforms keeps the personal workspace a template pack created). A failure keeps
// the workspace and never fails the rollback.
const test = require('node:test');
const assert = require('node:assert/strict');
const BaserowSchema = require('../../js/baserow_schema.js');
const { fakeBaserow } = require('./fake-baserow.cjs');

const fixture = () => JSON.parse(JSON.stringify(require('./fixtures/mini-crm.baserow.json')));
const NEW = 'Démo CRM';

// a run of the Mini CRM in a new workspace named NEW (or in options.workspaceId); its last answer
function run(baserow, options = {}, schemaExtra = {}) {
  const schema = { ...fixture(), workspaceName: NEW, ...schemaExtra };
  let state = null;
  let answer;
  for (let i = 0; i < 300; i++) {
    answer = BaserowSchema.step(JSON.stringify(schema), state && JSON.stringify(state), baserow.api, { create: { workspace: true }, ...options });
    state = answer.state;
    if (answer.status !== 'running') break;
  }
  return answer;
}
const workspaceNamed = (db, name) => db.workspaces.find((w) => w.name === name);

test('the workspace a run created is deleted for good with its base, when asked; the answer tells it', () => {
  const baserow = fakeBaserow();
  const made = run(baserow);
  assert.equal(made.status, 'done');
  assert.equal(made.state.createdWorkspace, true);
  const workspaceId = made.state.workspaceId;
  const rollback = BaserowSchema.rollback(baserow.api, JSON.stringify(made.state), { deleteCreatedWorkspace: true });
  assert.equal(rollback.status, 'deleted', 'the base first');
  assert.deepEqual(rollback.workspace, { status: 'deleted', workspaceId, workspaceName: NEW });
  assert.equal(workspaceNamed(baserow.db, NEW), undefined, 'no longer a workspace of the user');
  assert.deepEqual(baserow.db.trashedWorkspaces, [], 'nor in the trash');
  assert.deepEqual(baserow.db.trash, []);
  assert.deepEqual(baserow.db.applications, []);
  const order = baserow.calls.map((c) => c.name).filter((n) => /Application|Trash|Workspace/.test(n)).slice(-7);
  assert.deepEqual(order, ['deleteApplication', 'emptyTrash', 'listWorkspaces', 'listWorkspaceApplications', 'listWorkspaceTrash', 'deleteWorkspace',
    'emptyWorkspaceTrash'], 'the base deleted first, then the workspace checked, then deleted');
  // the personal workspace of the account is never touched
  assert.ok(baserow.db.workspaces.some((w) => w.id === 836));
});

test('without the option, the rollback deletes the base only, as before (a template pack keeps the personal workspace it made)', () => {
  const baserow = fakeBaserow();
  const made = run(baserow);
  const rollback = BaserowSchema.rollback(baserow.api, JSON.stringify(made.state));
  assert.equal(rollback.status, 'deleted');
  assert.equal(rollback.workspace, undefined);
  assert.ok(workspaceNamed(baserow.db, NEW), 'the workspace stays');
  assert.ok(!baserow.calls.some((c) => /Workspace/.test(c.name) && c.name !== 'listWorkspaces' && c.name !== 'createWorkspace'));
  for (const off of [false, 'false', null]) {
    const again = fakeBaserow();
    const state = run(again).state;
    assert.equal(BaserowSchema.rollback(again.api, JSON.stringify(state), { deleteCreatedWorkspace: off }).workspace, undefined, String(off));
    assert.ok(workspaceNamed(again.db, NEW));
  }
});

test('a workspace the run did not create is never deleted: an existing one given by its id, or found by its name', () => {
  const byId = fakeBaserow({ workspaces: [{ id: 836, name: 'Convertigo NoCode Databases - user@example.com' }, { id: 900, name: 'Team' }] });
  const inTeam = run(byId, { workspaceId: 900, create: {} }, { workspaceName: '' });
  assert.equal(inTeam.state.createdWorkspace, false);
  const rollback = BaserowSchema.rollback(byId.api, JSON.stringify(inTeam.state), { deleteCreatedWorkspace: true });
  assert.equal(rollback.status, 'deleted');
  assert.equal(rollback.workspace, undefined, 'nothing to tell');
  assert.ok(byId.db.workspaces.some((w) => w.id === 900));
  const byName = fakeBaserow({ workspaces: [{ id: 836, name: 'Convertigo NoCode Databases - user@example.com' }, { id: 901, name: NEW }] });
  const found = run(byName);
  assert.equal(found.state.createdWorkspace, false, 'a workspace of that name existed: taken, not made');
  BaserowSchema.rollback(byName.api, JSON.stringify(found.state), { deleteCreatedWorkspace: true });
  assert.ok(byName.db.workspaces.some((w) => w.id === 901));
  // a state that says it created the workspace without its id
  const forged = BaserowSchema.rollback(byName.api, JSON.stringify({ createdWorkspace: true, workspaceName: NEW }), { deleteCreatedWorkspace: true });
  assert.equal(forged.status, 'nothing');
  assert.equal(forged.workspace.status, 'kept');
  assert.equal(forged.workspace.reason, 'not_created');
  assert.ok(byName.db.workspaces.some((w) => w.id === 901));
});

test('a workspace that holds something else, was renamed, or is no longer the user\'s is kept, with the reason', () => {
  // another base made in it meanwhile: kept, that base untouched
  const busy = fakeBaserow();
  const made = run(busy);
  const other = busy.api.createDatabase(made.state.workspaceId, 'Theirs');
  let rollback = BaserowSchema.rollback(busy.api, JSON.stringify(made.state), { deleteCreatedWorkspace: true });
  assert.equal(rollback.status, 'deleted');
  assert.deepEqual(rollback.workspace, { status: 'kept', workspaceId: made.state.workspaceId, workspaceName: NEW, reason: 'not_empty' });
  assert.ok(busy.db.applications.some((a) => a.id === other.id));
  assert.ok(workspaceNamed(busy.db, NEW));
  // something in its trash: kept, the trash untouched
  const trashed = fakeBaserow();
  const second = run(trashed);
  const gone = trashed.api.createDatabase(second.state.workspaceId, 'Deleted by the user');
  trashed.api.deleteApplication(gone.id);
  rollback = BaserowSchema.rollback(trashed.api, JSON.stringify(second.state), { deleteCreatedWorkspace: true });
  assert.equal(rollback.workspace.reason, 'not_empty');
  assert.ok(trashed.db.trash.some((a) => a.id === gone.id), 'what the user put in the trash stays there');
  // renamed by the user: kept
  const renamed = fakeBaserow();
  const third = run(renamed);
  renamed.db.workspaces.find((w) => w.id === third.state.workspaceId).name = 'Kept by the user';
  rollback = BaserowSchema.rollback(renamed.api, JSON.stringify(third.state), { deleteCreatedWorkspace: true });
  assert.equal(rollback.workspace.reason, 'renamed');
  assert.ok(renamed.db.workspaces.some((w) => w.id === third.state.workspaceId));
  // no longer one of the user's
  const left = fakeBaserow();
  const fourth = run(left);
  BaserowSchema.rollback(left.api, JSON.stringify(fourth.state));
  left.db.workspaces = left.db.workspaces.filter((w) => w.id !== fourth.state.workspaceId);
  rollback = BaserowSchema.rollback(left.api, JSON.stringify({ ...fourth.state, createdBase: false }), { deleteCreatedWorkspace: true });
  assert.equal(rollback.workspace.reason, 'not_in_catalog');
  assert.ok(!left.calls.some((c) => c.name === 'deleteWorkspace'));
});

test('a run stopped after its workspace and before its base: the workspace is deleted; a refusal keeps it and the rollback goes on', () => {
  const early = fakeBaserow();
  early.fail('createDatabase', early.baserowError('ERROR_USER_NOT_IN_GROUP'));
  const failed = run(early);
  assert.equal(failed.status, 'error');
  assert.equal(failed.state.createdWorkspace, true);
  assert.equal(failed.state.createdBase, false);
  const rollback = BaserowSchema.rollback(early.api, JSON.stringify(failed.state), { deleteCreatedWorkspace: true });
  assert.equal(rollback.status, 'nothing', 'no base to delete');
  assert.equal(rollback.workspace.status, 'deleted');
  assert.equal(workspaceNamed(early.db, NEW), undefined);
  // Baserow refuses the delete: kept, the error by its identifier, the base already deleted
  const refused = fakeBaserow();
  const made = run(refused);
  refused.fail('deleteWorkspace', refused.baserowError('ERROR_USER_INVALID_GROUP_PERMISSIONS', 'not an admin'));
  const answer = BaserowSchema.rollback(refused.api, JSON.stringify(made.state), { deleteCreatedWorkspace: true });
  assert.equal(answer.status, 'deleted');
  assert.equal(answer.workspace.status, 'kept');
  assert.equal(answer.workspace.reason, 'delete_failed');
  assert.equal(answer.workspace.error.baserowError, 'ERROR_USER_INVALID_GROUP_PERMISSIONS');
  assert.ok(workspaceNamed(refused.db, NEW));
  // offline (no api): kept
  assert.equal(BaserowSchema.rollback(null, JSON.stringify({ createdWorkspace: true, workspaceId: 5, workspaceName: NEW }), { deleteCreatedWorkspace: true }).workspace.reason, 'offline');
});

test('through the engine: the calls of the account to the transactions of the connector, a workspace without base included', () => {
  const baserow = fakeBaserow();
  const JWT = 'JWT eyJ.user-token.sig';
  const requests = [];
  const mdc = new Map();
  global.org = { apache: { log4j: { MDC: { put: (k, v) => mdc.set(k, v), get: (k) => (mdc.has(k) ? mdc.get(k) : null), remove: (k) => mdc.delete(k) } } } };
  const id = (value) => Number(value);
  const api = baserow.api;
  const transactions = {
    _api_workspaces__GET: () => api.listWorkspaces(),
    _api_applications__application_id___GET: (v) => api.getApplication(id(v.application_id)),
    _api_applications__application_id___DELETE: (v) => api.deleteApplication(id(v.application_id)) || {},
    _api_trash_workspace__workspace_id___DELETE: (v) => (v.application_id == null
      ? api.emptyWorkspaceTrash(id(v.workspace_id)) : api.emptyTrash(id(v.workspace_id), id(v.application_id))) || {},
    _api_applications_workspace__workspace_id___GET: (v) => api.listWorkspaceApplications(id(v.workspace_id)),
    _api_trash_workspace__workspace_id___GET: (v) => ({ count: api.listWorkspaceTrash(id(v.workspace_id)).length, results: api.listWorkspaceTrash(id(v.workspace_id)) }),
    _api_workspaces__workspace_id___DELETE: (v) => api.deleteWorkspace(id(v.workspace_id)) || {},
  };
  BaserowSchema.engine.useRequester((project, target, variables) => {
    requests.push({ target, variables: { ...variables } });
    if (target.__sequence === 'BaserowAccountGet') return { document: { email: 'user@example.com', password: 'secret' } };
    if (target.__sequence === 'TokenGetOrRefresh') return { document: { Bearer: JWT } };
    assert.equal(variables.__header_Authorization, JWT, `${target.__transaction} with the user's token`);
    const handler = transactions[target.__transaction];
    assert.ok(handler, target.__transaction);
    const value = handler(variables);
    return { document: Array.isArray(value) ? { array: value } : { object: value } };
  });
  try {
    const workspace = api.createWorkspace(NEW);
    const base = api.createDatabase(workspace.id, 'CRM');
    const state = { createdWorkspace: true, workspaceId: workspace.id, workspaceName: NEW, createdBase: true, baseId: base.id, baseName: 'CRM' };
    const answer = BaserowSchema.engine.run({ mode: 'rollback', state: JSON.stringify(state), options: JSON.stringify({ deleteCreatedWorkspace: true }) });
    assert.equal(answer.status, 'deleted');
    assert.deepEqual(answer.workspace, { status: 'deleted', workspaceId: workspace.id, workspaceName: NEW });
    assert.equal(workspaceNamed(baserow.db, NEW), undefined);
    assert.deepEqual(baserow.db.trashedWorkspaces, []);
    const empties = requests.filter((r) => r.target.__transaction === '_api_trash_workspace__workspace_id___DELETE');
    assert.deepEqual(empties.map((r) => [r.variables.workspace_id, r.variables.application_id]),
      [[String(workspace.id), String(base.id)], [String(workspace.id), undefined]], 'the trash of the base, then the whole trash of the workspace deleted');
    // a run stopped before its base: the engine still reaches Baserow for the workspace
    const lone = api.createWorkspace('Seul');
    const early = BaserowSchema.engine.run({ mode: 'rollback', state: JSON.stringify({ createdWorkspace: true, workspaceId: lone.id, workspaceName: 'Seul', createdBase: false }),
      options: JSON.stringify({ deleteCreatedWorkspace: true }) });
    assert.equal(early.status, 'nothing');
    assert.equal(early.workspace.status, 'deleted');
    // without the option, nothing reaches Baserow for such a state
    const before = requests.length;
    const kept = api.createWorkspace('Gardé');
    assert.equal(BaserowSchema.engine.run({ mode: 'rollback', state: JSON.stringify({ createdWorkspace: true, workspaceId: kept.id, workspaceName: 'Gardé' }) }).status, 'nothing');
    assert.equal(requests.length, before);
    assert.ok(workspaceNamed(baserow.db, 'Gardé'));
  }
  finally {
    BaserowSchema.engine.useRequester(null);
    delete global.org;
  }
});
