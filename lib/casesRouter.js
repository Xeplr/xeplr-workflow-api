// CASES, as HTTP — a record going through a workflow (@xeplr/workflow-engine's
// lib/cases.js). Plumbing only, like /flows: read the parameters, call one
// engine function, answer with the object or `{ message, code, details }`.
//
//   POST /cases                               start: { subjectType, subjectId, flowKey, params }
//   GET  /cases?flowKey&status&stepKey&…      the board: this tenant's cases
//   GET  /cases/by-subject/:type/:id          the case of a record (open, else the latest)
//   GET  /cases/:id                           one case (with its outcome once over)
//   GET  /cases/:id/tasks                     who it is waiting for, and who did what
//   GET  /cases/:id/notices                   every message sent (or not) about it
//   POST /cases/:id/withdraw                  { reason } — its owner takes it back
//
// An app usually starts a case from its own server code (a record's afterSave
// calling engine.cases.start) rather than over HTTP; the route is for a page
// with a Start button, and for apps that keep their code elsewhere.

var express = require('express');
var engine = require('@xeplr/workflow-engine');
var cases = engine.cases;
var flowsRouter = require('./flowsRouter');

function noop(req, res, next) { next(); }

// The permission each route needs, as migrations-auth/0012_cases_access.sql
// names them. Checked only with config.access.
var API_NAMES = {
  start: 'Start case',
  list: 'List cases',
  get: 'Get case',
  notices: 'List notices',
  withdraw: 'Withdraw case'
};

// Who may withdraw any case of their company, not only their own.
var ADMIN_ROLES = ['Super Admin', 'CompanyAdmin'];

function buildCasesRouter(config) {
  config = config || {};
  var tenantGate = config.mtMembershipGate || noop;
  var allow = function(name) {
    return config.access ? [tenantGate, flowsRouter.requireApi(API_NAMES[name])] : [tenantGate];
  };
  var handle = flowsRouter.handle;
  var router = express.Router();

  router.post('/', allow('start'), handle(async function(req) {
    var body = req.body || {};
    var result = await cases.start({
      subjectType: body.subjectType, subjectId: body.subjectId, flowKey: body.flowKey, params: body.params
    }, { user: req.user });
    // 201 only when a case was opened; an open one found again is a 200.
    return result.started ? { created: true, body: result } : result;
  }));

  router.get('/', allow('list'), handle(function(req) {
    var q = req.query || {};
    return cases.list({
      flowKey: q.flowKey, subjectType: q.subjectType, status: q.status, stepKey: q.stepKey,
      subjectIds: q.subjectIds ? String(q.subjectIds).split(',').filter(Boolean) : undefined,
      limit: q.limit
    });
  }));

  // BEFORE /:id, so "by-subject" is never read as a case id.
  router.get('/by-subject/:subjectType/:subjectId', allow('get'), handle(async function(req) {
    var found = await cases.forSubject({
      subjectType: req.params.subjectType, subjectId: req.params.subjectId, flowKey: req.query && req.query.flowKey
    });
    if (!found) {
      var err = new Error('No case for ' + req.params.subjectType + ' "' + req.params.subjectId + '".');
      err.status = 404; err.code = 'CASE_NOT_FOUND';
      throw err;
    }
    return found;
  }));

  router.get('/:id', allow('get'), handle(function(req) {
    return cases.get(req.params.id);
  }));

  // WHO IT WAITS FOR, AND WHO DID WHAT: its tasks, oldest first — the step,
  // the person (by name when a rule named them), due, done by whom, when.
  router.get('/:id/tasks', allow('get'), handle(async function(req) {
    await cases.get(req.params.id);
    var rows = await engine.db.model('WorkflowTask').query().where({ caseId: req.params.id })
      .orderByRaw('COALESCE("openedAt", "recordCreatedDate") ASC, "position" ASC');
    return rows.map(taskView);
  }));

  // EVERY MESSAGE ABOUT IT: assigned, reminded, escalated, overdue — sent,
  // waiting to be tried again, held, failed, or nobody to send to.
  router.get('/:id/notices', allow('notices'), handle(async function(req) {
    await cases.get(req.params.id);
    return engine.notices.list({ caseId: req.params.id, limit: req.query && req.query.limit });
  }));

  // The person who started it takes it back (a newer version replaces the
  // one asked about). Its owner only — or the company's admin.
  router.post('/:id/withdraw', allow('withdraw'), handle(function(req) {
    var roles = (req.user && req.user.roles) || [];
    var admin = roles.some(function(r) { return ADMIN_ROLES.indexOf(r) > -1; });
    return cases.withdraw(req.params.id, { reason: req.body && req.body.reason }, { user: req.user, admin: admin });
  }));

  return router;
}

/** A task as a case's page shows it. */
function taskView(t) {
  return {
    id: t.id, stepKey: t.stepKey, title: t.title, kind: t.kind, status: t.status, position: t.position,
    assigneeUserId: t.assigneeUserId || null, assigneeEmail: t.assigneeEmail || null, assigneeName: t.assigneeName || null,
    assigneeRole: t.assigneeRole || null, alsoFor: t.alsoFor || [],
    openedAt: t.openedAt || null, dueAt: t.dueAt || null, nextNudgeAt: t.nextNudgeAt || null,
    decidedBy: t.decidedBy || null, decidedAt: t.decidedAt || null, decision: t.decision || null, comment: t.comment || null,
    history: t.history || []
  };
}

module.exports = buildCasesRouter;
module.exports.API_NAMES = API_NAMES;
