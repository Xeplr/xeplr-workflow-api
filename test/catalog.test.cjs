// The catalog is exactly what the routers serve: every route lib/router.js
// answers (flows and tasks facades included) is in lib/catalog.js with a
// declared group, catalog.flows is exactly lib/flowsRouter.js, and nothing in
// either is a route that does not exist. Listed from the REAL routers with
// @xeplr/auth's catalogCheck, never a hand-kept list. Needs no database.
var assert = require('node:assert/strict');
var express = require('express');
var check = require('@xeplr/auth').catalogCheck;

check.recordRoutes(express);   // before any router is built

// The real models, bound to a knex that has no connection: building the
// router only binds them, and nothing here sends a query. Stands in for
// registerWorkflow's connectDb, which needs a database.
var engine = require('@xeplr/workflow-engine');
var models = require('@xeplr/workflow-engine/models');
var idleKnex = require('knex')({ client: 'pg' });
engine.db.model = function(name) { return models[name].bindKnex(idleKnex); };

var buildWorkflowRouter = require('../lib/router');
var buildFlowsRouter = require('../lib/flowsRouter');
var catalog = require('../lib/catalog');
var api = require('../index');

var results = [];
function test(name, fn) {
  try { fn(); results.push(true); console.log('  ok   ' + name); }
  catch (err) { results.push(false); console.log('  FAIL ' + name + '\n' + err.message); }
}

function served(router) {
  var app = express();
  app.use(router);
  var listed = check.listRoutes(app);
  assert.deepEqual(listed.unknown || [], [], 'every router was built after recordRoutes');
  return listed.routes.map(function(r) { return r.method.toUpperCase() + ' ' + r.path; }).sort();
}
function listed(cat) {
  return cat.routes.map(function(r) { return r.method + ' ' + r.path; }).sort();
}
function noop(req, res, next) { next(); }

test('every route the workflow router serves is in the catalog, and nothing else', function() {
  // /me is mounted only with an authMiddleware, the email templates only once
  // @xeplr/email's store is ready (it is not, with no database): mount that
  // router the way lib/router.js does, so both conditional parts are counted.
  var main = express.Router();
  main.use(buildWorkflowRouter({ authMiddleware: noop }));
  main.use(require('@xeplr/email').templatesRouter({ auth: noop }));
  assert.deepEqual(listed(catalog), served(main));
});

test('catalog.flows is what flowsRouter serves on its own mount', function() {
  assert.deepEqual(listed(catalog.flows), served(buildFlowsRouter({})));
});

test('every route names a group its catalog declares; menus too', function() {
  [catalog, catalog.flows].forEach(function(cat) {
    var groups = new Set(cat.groups);
    cat.routes.concat(cat.menus).forEach(function(r) {
      assert.ok(r.public || groups.has(r.group), (r.path || r.name) + ' → ' + r.group);
    });
    assert.equal(cat.source, require('../package.json').name);
  });
});

test('every label is a migrations-auth apis row of the same group', function() {
  // name → group, from every `('Name', 'group'` tuple the apis inserts list.
  var fs = require('node:fs');
  var path = require('node:path');
  var dir = path.join(__dirname, '..', 'migrations-auth');
  var rows = {};
  fs.readdirSync(dir).filter(function(f) { return /\.sql$/.test(f); }).forEach(function(f) {
    var sql = fs.readFileSync(path.join(dir, f), 'utf8');
    sql.split(/INSERT INTO /).filter(function(part) { return /^"apis"/.test(part); }).forEach(function(part) {
      var re = /\(\s*'([^']+)'\s*,\s*'([a-z:]+)'/g, m;
      while ((m = re.exec(part))) rows[m[1]] = m[2];
    });
  });
  assert.ok(rows['Take task'] === 'workflows:run', 'the migrations were read');
  var labelled = 0;
  [catalog, catalog.flows].forEach(function(cat) {
    cat.routes.forEach(function(r) {
      if (!('label' in r)) return;
      labelled++;
      assert.ok(rows[r.label], r.method + ' ' + r.path + ': no apis row named ' + JSON.stringify(r.label));
      assert.equal(rows[r.label], r.group, r.method + ' ' + r.path + ': ' + r.label + ' is ' + rows[r.label]);
    });
  });
  assert.ok(labelled > 0);
});

test('the package exports it beside registerWorkflow', function() {
  assert.equal(api.catalog, catalog);
  assert.equal(api.catalog.flows, catalog.flows);
});

var failed = results.filter(function(ok) { return !ok; }).length;
console.log('\n' + (results.length - failed) + '/' + results.length + ' passed');
process.exit(failed ? 1 : 0);
