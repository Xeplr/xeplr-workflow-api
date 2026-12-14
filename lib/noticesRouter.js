// NOTICES, as HTTP — every message @xeplr/workflow-engine wanted sent
// (lib/notices.js): a task assigned, reminded, escalated, overdue, a step
// nobody fits, a message that could not be delivered. For an admin screen:
// what went out, what is waiting, what failed and why — and send it again
// once the cause is fixed.
//
//   GET  /notices?status=failed,nobody&caseId&event&limit   this tenant's, newest first
//   POST /notices/:id/retry                                  send a failed, held or nobody one again now

var express = require('express');
var engine = require('@xeplr/workflow-engine');
var flowsRouter = require('./flowsRouter');

function noop(req, res, next) { next(); }

// As migrations-auth/0013_notices_access.sql names them.
var API_NAMES = {
  list: 'List notices',
  retry: 'Send notice again'
};

function buildNoticesRouter(config) {
  config = config || {};
  var tenantGate = config.mtMembershipGate || noop;
  var allow = function(name) {
    return config.access ? [tenantGate, flowsRouter.requireApi(API_NAMES[name])] : [tenantGate];
  };
  var handle = flowsRouter.handle;
  var router = express.Router();

  router.get('/', allow('list'), handle(function(req) {
    var q = req.query || {};
    return engine.notices.list({ status: q.status, caseId: q.caseId, taskId: q.taskId, event: q.event, limit: q.limit });
  }));

  router.post('/:id/retry', allow('retry'), handle(function(req) {
    return engine.notices.retry(req.params.id);
  }));

  return router;
}

module.exports = buildNoticesRouter;
module.exports.API_NAMES = API_NAMES;
