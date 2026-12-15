// CASES AND DEFAULT FLOWS over HTTP, on the real engine and Postgres:
// a Super Admin makes the default; a client admin's Edit makes the client's
// copy (and may not touch the default); cases start, list, are found by their
// record; reset goes back to the default; and the per-route permission check.
//
// Needs WORKFLOW_TEST_PG = '{"host":"localhost","port":5432,"user":"…","password":"…"}'.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

const PG = process.env.WORKFLOW_TEST_PG ? JSON.parse(process.env.WORKFLOW_TEST_PG) : null
if (!PG) {
  console.log('  skipped — set WORKFLOW_TEST_PG to run against Postgres')
  process.exit(0)
}

const express = require('express')
const { registerApplication, mtMiddleware } = require('@xeplr/db')
const engine = require('@xeplr/workflow-engine')
const buildWorkflowRouter = require('../lib/router')
const buildCasesRouter = require('../lib/casesRouter')

const results = []
const check = (n, c, extra) => { results.push(c); console.log((c ? '  ok   ' : '  FAIL ') + n + (c || extra === undefined ? '' : ' — ' + JSON.stringify(extra).slice(0, 500))) }

const WF_DB = 'xeplr_wf_cases_routes_test_' + Date.now()
registerApplication('xeplr-workflow-test')
await engine.startEngine({
  db: {
    name: WF_DB, connection: PG, connectionName: 'workflow_cases_routes_test',
    mts: { l1: { name: 'clientId', header: 'x-client-id' }, l2: { name: 'plantId', header: 'x-plant-id' } }
  },
  // Every message a row: the mail server is down, so each waits to be tried again.
  deliverNotice: async () => { throw new Error('mail server down') }
})

const as = (id, roles, client, plant) => ({ 'x-test-user': id, 'x-test-roles': roles.join(','), 'x-client-id': client || 'a', 'x-plant-id': plant || 'pune' })
const SUPER = as('u_super', ['Super Admin'])
const A_ADMIN = as('u_a', ['CompanyAdmin'])
const B_ADMIN = as('u_b', ['CompanyAdmin'], 'b', 'bp')
const call = async (url, method, body, headers) => {
  const res = await fetch(url, { method: method || 'GET', headers: { 'content-type': 'application/json', ...(headers || {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: res.status, body: await res.json().catch(() => null) }
}
const steps = (order) => order.map((k, i) => ({ stepKey: k, label: k.toUpperCase(), screen: k + '_screen', opensRecord: true,
  transitions: [{ when: null, target: order[i + 1] || 'end_success' }] }))

try {
  const app = express()
  app.use(express.json())
  app.use(mtMiddleware())
  app.use((req, res, next) => {
    if (req.headers['x-test-user']) req.user = { id: req.headers['x-test-user'], roles: String(req.headers['x-test-roles'] || '').split(',').filter(Boolean) }
    next()
  })
  app.use('/workflow', buildWorkflowRouter({}))
  app.use('/gated', (req, res, next) => { req.access = { apis: ['List cases'] }; next() }, buildCasesRouter({ access: true }))
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}/workflow`
  const gated = `http://127.0.0.1:${server.address().port}/gated`

  console.log('the default')
  const notYours = await call(base + '/flows', 'POST', { key: 'cms-8d', name: '8D', scope: 'default' }, A_ADMIN)
  check('a client admin may not create the default', notYours.status === 403 && notYours.body.code === 'DEFAULT_IS_SUPER_ADMINS', notYours.body)
  const made = await call(base + '/flows', 'POST', { key: 'cms-8d', name: '8D', scope: 'default' }, SUPER)
  check('a Super Admin creates it', made.status === 201 && made.body.scope === 'default', made.body)
  check('...fills it in', (await call(base + '/flows/cms-8d', 'PUT', { steps: steps(['d1', 'd2']) }, SUPER)).status === 200)
  check('...and publishes it', (await call(base + '/flows/cms-8d/publish', 'POST', {}, SUPER)).body.status === 'published')
  const seenByB = await call(base + '/flows', 'GET', null, B_ADMIN)
  check('another client lists it as the default', seenByB.body.length === 1 && seenByB.body[0].scope === 'default', seenByB.body)

  console.log('\nEdit makes the copy')
  const editDefault = await call(base + '/flows/cms-8d?scope=default', 'PUT', { steps: steps(['d2', 'd1']) }, A_ADMIN)
  check('a client admin editing ?scope=default is refused', editDefault.status === 403 && editDefault.body.code === 'DEFAULT_IS_SUPER_ADMINS', editDefault.body)
  const edited = await call(base + '/flows/cms-8d', 'PUT', { steps: steps(['d2', 'd1']) }, A_ADMIN)
  check('...editing it plainly makes the client\'s copy', edited.status === 200 && edited.body.scope === 'client' && edited.body.steps[0].stepKey === 'd2', edited.body)
  check('...publishes the copy', (await call(base + '/flows/cms-8d/publish', 'POST', {}, A_ADMIN)).body.scope === 'client')
  check('the default is untouched', (await call(base + '/flows/cms-8d?scope=default', 'GET', null, A_ADMIN)).body.steps[0].stepKey === 'd1')

  console.log('\ncases')
  const startedA = await call(base + '/cases', 'POST', { subjectType: 'complaint', subjectId: 'c1', flowKey: 'cms-8d' }, A_ADMIN)
  check('POST /cases starts one, 201, on the client\'s copy', startedA.status === 201 && startedA.body.started && startedA.body.case.currentSteps[0].stepKey === 'd2', startedA.body)
  const again = await call(base + '/cases', 'POST', { subjectType: 'complaint', subjectId: 'c1', flowKey: 'cms-8d' }, A_ADMIN)
  check('...again: 200, the same case', again.status === 200 && again.body.started === false && again.body.case.id === startedA.body.case.id)
  const startedB = await call(base + '/cases', 'POST', { subjectType: 'complaint', subjectId: 'c1', flowKey: 'cms-8d' }, B_ADMIN)
  check('another client\'s case follows the default', startedB.status === 201 && startedB.body.case.currentSteps[0].stepKey === 'd1', startedB.body)
  const board = await call(base + '/cases?flowKey=cms-8d', 'GET', null, A_ADMIN)
  check('GET /cases: the client\'s own', board.status === 200 && board.body.length === 1 && board.body[0].subjectId === 'c1', board.body)
  check('...filtered by the step it waits on', (await call(base + '/cases?flowKey=cms-8d&stepKey=d1', 'GET', null, A_ADMIN)).body.length === 0)
  const bySubject = await call(base + '/cases/by-subject/complaint/c1', 'GET', null, A_ADMIN)
  check('GET /cases/by-subject finds the record\'s case', bySubject.status === 200 && bySubject.body.id === startedA.body.case.id, bySubject.body)
  check('...404 for a record with none', (await call(base + '/cases/by-subject/complaint/zz', 'GET', null, A_ADMIN)).status === 404)
  check('GET /cases/:id', (await call(base + '/cases/' + startedA.body.case.id, 'GET', null, A_ADMIN)).body.subjectId === 'c1')
  check('...not another client\'s', (await call(base + '/cases/' + startedA.body.case.id, 'GET', null, B_ADMIN)).status === 404)
  const caseTasks = await call(base + '/cases/' + startedA.body.case.id + '/tasks', 'GET', null, A_ADMIN)
  check('GET /cases/:id/tasks: what it waits for, on its step', caseTasks.status === 200 && caseTasks.body.length === 1 &&
    caseTasks.body[0].stepKey === 'd2' && caseTasks.body[0].status === 'open' && caseTasks.body[0].openedAt, caseTasks.body)
  check('...not another client\'s', (await call(base + '/cases/' + startedA.body.case.id + '/tasks', 'GET', null, B_ADMIN)).status === 404)
  await engine.notices.sweep()
  const caseNotices = await call(base + '/cases/' + startedA.body.case.id + '/notices', 'GET', null, A_ADMIN)
  check('GET /cases/:id/notices: its "assigned" notice, waiting to be tried again, and why', caseNotices.status === 200 &&
    caseNotices.body.some((n) => n.event === 'assigned' && n.status === 'pending' && n.attempts === 1 && /down/.test(n.lastError)), caseNotices.body)
  const failing = await call(base + '/notices?status=pending', 'GET', null, A_ADMIN)
  check('GET /notices?status=pending: the tenant\'s own', failing.status === 200 && failing.body.length >= 1 &&
    failing.body.every((n) => n.mt.mtId1 === 'a'), failing.body.map((n) => n.mt))
  check('...another client sees only theirs', (await call(base + '/notices?status=pending', 'GET', null, B_ADMIN)).body.every((n) => n.mt.mtId1 === 'b'))
  const retried = await call(base + '/notices/' + failing.body[0].id + '/retry', 'POST', {}, A_ADMIN)
  check('POST /notices/:id/retry: tried again now, from the start', retried.status === 200 && retried.body.status === 'pending' && retried.body.attempts === 0, retried.body)
  check('...a notice of another client is a 404', (await call(base + '/notices/' + failing.body[0].id + '/retry', 'POST', {}, B_ADMIN)).status === 404)
  const ungated = await call(gated + '/' + startedA.body.case.id + '/notices', 'GET', null, A_ADMIN)
  check('without "List notices", a case\'s notices are refused', ungated.status === 403, ungated.body)
  const bad = await call(base + '/cases', 'POST', { subjectType: 'complaint', flowKey: 'cms-8d' }, A_ADMIN)
  check('a case without its record is a 400', bad.status === 400 && bad.body.code === 'CASE_INVALID', bad.body)

  console.log('\nwithdraw: its owner takes it back')
  const OWNER = as('u_owner', ['Creator'])
  const OTHER = as('u_other', ['Creator'])
  const mine = await call(base + '/cases', 'POST', { subjectType: 'complaint', subjectId: 'w1', flowKey: 'cms-8d' }, OWNER)
  const cid = mine.body.case.id
  check('someone else may not (403)', (await call(base + '/cases/' + cid + '/withdraw', 'POST', { reason: 'x' }, OTHER)).status === 403)
  check('...not without a reason (400)', (await call(base + '/cases/' + cid + '/withdraw', 'POST', {}, OWNER)).body.code === 'REASON_REQUIRED')
  const back = await call(base + '/cases/' + cid + '/withdraw', 'POST', { reason: 'Replaced by a newer version' }, OWNER)
  check('POST /cases/:id/withdraw by its owner: cancelled, saying why', back.status === 200 && back.body.status === 'cancelled' && back.body.outcome.stopped.reason === 'Replaced by a newer version', back.body)
  check('...a second time: 409', (await call(base + '/cases/' + cid + '/withdraw', 'POST', { reason: 'again' }, OWNER)).status === 409)
  const theirs = await call(base + '/cases', 'POST', { subjectType: 'complaint', subjectId: 'w2', flowKey: 'cms-8d' }, OWNER)
  check('the company\'s admin may withdraw anyone\'s', (await call(base + '/cases/' + theirs.body.case.id + '/withdraw', 'POST', { reason: 'On hold' }, A_ADMIN)).body.status === 'cancelled')
  check('GET /cases/:id carries the outcome', (await call(base + '/cases/' + cid, 'GET', null, OWNER)).body.outcome.stopped.withdrawn === true)

  console.log('\nreset to default')
  const reset = await call(base + '/flows/cms-8d/reset', 'POST', {}, A_ADMIN)
  check('POST /flows/:key/reset goes back to the default', reset.status === 200 && reset.body.scope === 'default', reset.body)
  const next = await call(base + '/cases', 'POST', { subjectType: 'complaint', subjectId: 'c2', flowKey: 'cms-8d' }, A_ADMIN)
  check('...new cases follow it', next.body.case.currentSteps[0].stepKey === 'd1', next.body)

  console.log('\nper-route permissions')
  check('with access on, a listed route is allowed', (await call(gated + '/', 'GET', null, A_ADMIN)).status === 200)
  const denied = await call(gated + '/', 'POST', { subjectType: 'complaint', subjectId: 'c9', flowKey: 'cms-8d' }, A_ADMIN)
  check('...an unlisted one is refused', denied.status === 403 && denied.body.code === 'ACCESS_DENIED', denied.body)

  server.close()
} catch (err) {
  check('no error', false, err.stack || err.message)
} finally {
  await engine.db.conn().destroy().catch(() => {})
  const admin = require('knex')({ client: 'pg', connection: { ...PG, database: 'postgres' } })
  await admin.raw(`DROP DATABASE IF EXISTS "${WF_DB}" WITH (FORCE)`).catch(() => {})
  await admin.destroy()
  const failed = results.filter((c) => !c).length
  console.log(`\n${results.length - failed}/${results.length} passed`)
  process.exit(failed ? 1 : 0)
}
