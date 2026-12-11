// A WORKFLOW'S RUNS, ON A SCREEN — two functions an app registers with
// @xeplr/actions and names on a list (@xeplr/ui-factory): the runs of one
// workflow as rows, and "Send again" on a run a call to an address started.
//
//   var { runsList } = require('@xeplr/workflow-api')
//   runsList({ workflowKey: 'slack-notify', list: 'notifyCalls', again: 'notifyAgain',
//              timeZone: 'Asia/Kolkata', row: function(run) { return { … } } })
//     .forEach(actions.register)
//
// The list (event listRows) answers the factory's list: chips by result
// (all, success, failed, running), the search box over what started the run,
// the date range in `timeZone`, newest first, at most 500 — and for a press,
// the one row asked for (query.row). Every row has id, startedAt,
// startedText, status, statusText, tone, error, finishedAt, plus what `row(run)`
// adds: run has triggerData, params, and `steps` — { stepKey: { status,
// output, error } } — so an app writes its own words for what was done.
//
// "Send again" (event button) is the engine's runHookAgain: a new run with
// the same body, the address asked afresh. Runs are read in the caller's
// tenant (the engine's models), so another company's are never listed.

var engine = require('@xeplr/workflow-engine');

var LIMIT = 500;
var SAID = {
  queued: { text: 'Waiting to start', tone: 'muted' },
  running: { text: 'Running', tone: 'info' },
  waiting: { text: 'Waiting', tone: 'info' },
  success: { text: 'Done', tone: 'success' },
  failed: { text: 'Failed', tone: 'danger' }
};

function whenIn(zone) {
  var f = new Intl.DateTimeFormat('en-IN', { timeZone: zone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return function(at) { return at ? f.format(new Date(at)) : ''; };
}

function runsList(opts) {
  var o = opts || {};
  if (!o.workflowKey || !o.list) throw new Error('runsList({ workflowKey, list, again?, timeZone?, row? }) — which workflow, and the list function\'s name');
  var zone = o.timeZone || 'UTC';
  var when = whenIn(zone);
  var extra = typeof o.row === 'function' ? o.row : function() { return {}; };

  async function workflowId() {
    var w = await engine.db.model('Workflow').unscopedQuery().where({ key: String(o.workflowKey), isActive: true }).first();
    return w ? w.id : null;
  }

  var list = {
    name: o.list,
    event: 'listRows',
    description: 'The runs of the workflow "' + o.workflowKey + '", newest first: chips by result, a search over what started each, a date range.',
    execute: async function(ctx) {
      var q = (ctx && ctx.query) || {};
      var wid = await workflowId();
      if (!wid) return { rows: [], counts: { all: 0, success: 0, failed: 0, running: 0 } };
      var Run = engine.db.model('WorkflowRun');
      var knex = Run.knex();
      function base() {
        var b = Run.query().where({ workflowId: wid });
        if (q.from) b.where('startedAt', '>=', knex.raw('(?::date)::timestamp AT TIME ZONE ?', [q.from, zone]));
        if (q.to) b.where('startedAt', '<', knex.raw('((?::date) + 1)::timestamp AT TIME ZONE ?', [q.to, zone]));
        if (q.q) b.whereRaw('"triggerData"::text ILIKE ?', ['%' + String(q.q).replace(/[%_\\]/g, '\\$&') + '%']);
        return b;
      }
      var counts = { all: 0, success: 0, failed: 0, running: 0 };
      (await base().clearSelect().select('status').count('* as n').groupBy('status')).forEach(function(r) {
        var n = Number(r.n);
        counts.all += n;
        var key = r.status === 'success' || r.status === 'failed' ? r.status : 'running';
        counts[key] += n;
      });
      var pick = base().orderBy('startedAt', 'desc').limit(LIMIT);
      if (q.row) pick = Run.query().where({ workflowId: wid, id: String(q.row) });
      else if (q.filter === 'success' || q.filter === 'failed') pick.where('status', q.filter);
      else if (q.filter === 'running') pick.whereIn('status', ['queued', 'running', 'waiting']);
      var runs = await pick;
      var ids = runs.map(function(r) { return r.id; });
      var stepRuns = ids.length ? await engine.db.model('WorkflowStepRun').query().whereIn('runId', ids).orderBy('recordCreatedDate') : [];
      var byRun = {};
      stepRuns.forEach(function(s) {
        (byRun[s.runId] = byRun[s.runId] || {})[s.stepKey] = { status: s.status, output: s.output, error: s.error };
      });
      var rows = runs.map(function(r) {
        var said = SAID[r.status] || { text: r.status, tone: 'muted' };
        var run = Object.assign({}, r, { steps: byRun[r.id] || {} });
        return Object.assign({
          id: r.id, startedAt: r.startedAt, startedText: when(r.startedAt), finishedAt: r.finishedAt,
          status: r.status, statusText: said.text, tone: said.tone,
          error: r.error && r.error.message ? r.error.message : null
        }, extra(run) || {});
      });
      return { rows: rows, counts: counts };
    }
  };

  var out = [list];
  if (o.again) {
    out.push({
      name: o.again,
      event: 'button',
      description: 'Sends what a sender posted again — a new run, through the address as it is now.',
      inputSchema: [],
      execute: async function(args) {
        var s = args.system;
        try {
          var r = await engine.runHookAgain(s.id);
          return { message: 'Sent again', runId: r.runId };
        } catch (err) {
          if (err.status && err.status < 500) s.reject(err.message);
          throw err;
        }
      }
    });
  }
  return out;
}

module.exports = { runsList: runsList, SAID: SAID };
