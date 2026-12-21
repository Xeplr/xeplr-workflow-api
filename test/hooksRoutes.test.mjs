// @flags: --preserve-symlinks
//
// A workflow's address over HTTP, on the real engine and a real Postgres:
// POST /public/hooks/:hookId starts a run and answers 202 at once, refusals
// by status; and runsList — a workflow's runs as a screen's rows (chips,
// search, one row for a press) and "Send again" as a new run.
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
const { registerApplication } = require('@xeplr/db')
const actions = require('@xeplr/actions')
const engine = require('@xeplr/workflow-engine')
const buildWorkflowRouter = require('../lib/router')
const { runsList } = require('../index.js')

const results = []
const check = (n, c, extra) => { results.push(c); console.log((c ? '  ok   ' : '  FAIL ') + n + (c || extra === undefined ? '' : ' — ' + JSON.stringify(extra).slice(0, 400))) }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(40) }
  return null
}

const WF_DB = 'xeplr_wf_hooks_routes_test_' + Date.now()
registerApplication('xeplr-workflow-test')
actions.register({
  name: 'wf-hook-say',
  inputSchema: [{ name: 'body', type: 'object' }],
  execute: async (ctx) => {
    if (ctx.input.body && ctx.input.body.fail) throw Object.assign(new Error('Slack said no'), { output: { sent: 0, failed: 1 } })
    return { sent: 1, said: ctx.input.body && ctx.input.body.order }
  }
})
await engine.startEngine({ db: { name: WF_DB, connection: PG, connectionName: 'workflow_hooks_routes_test' }, tenantTables: false })

let server
try {
  const app = express()
  app.use(express.json())
  app.use('/workflow', buildWorkflowRouter({}))
  server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
  const base = `http://127.0.0.1:${server.address().port}/workflow`
  const post = async (path, body, headers) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(headers || {}) }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  const kept = await engine.keepWorkflow({
    key: 'say', name: 'Say', trigger: { kind: 'hook', secret: 'pw' },
    steps: [{ stepKey: 'say', actionName: 'wf-hook-say', values: { body: '{trigger.body}' }, transitions: [{ condition: null, mode: 'single', target: 'end_success' }] }]
  })
  const hookId = kept.workflow.trigger.hookId
  const Run = engine.db.model('WorkflowRun')
  const settled = (id) => until(async () => { const r = await Run.query().findById(id); return r && (r.status === 'success' || r.status === 'failed') ? r : null })

  console.log('POST /public/hooks/:hookId')
  let r = await post('/public/hooks/' + hookId, { order: 42 }, { 'x-hook-secret': 'pw' })
  check('answers 202 at once with the run it started', r.status === 202 && r.body.dataArray[0].received === true && Boolean(r.body.dataArray[0].runId), r)
  const first = await settled(r.body.dataArray[0].runId)
  check('the run does what the workflow says with what was posted', first && first.status === 'success', first && first.status)
  r = await post('/public/hooks/' + hookId, { order: 1 })
  check('no secret: 403, said', r.status === 403 && /X-Hook-Secret/.test(r.body.message), r)
  r = await post('/public/hooks/' + 'Z'.repeat(24), { order: 1 })
  check('nothing at the address: 404', r.status === 404, r)
  r = await post('/public/hooks/' + hookId, [1], { 'x-hook-secret': 'pw' })
  check('not a JSON object: 400', r.status === 400, r)
  r = await post('/public/hooks/' + hookId, { fail: true, order: 7 }, { 'x-hook-secret': 'pw' })
  const failedRun = await settled(r.body.dataArray[0].runId)
  check('a run whose step fails still started (202) and is failed', r.status === 202 && failedRun.status === 'failed')

  console.log('\nthe ids an address carries: mtId1–mtId4, from the path or the query')
  const mtOf = async (res) => (await settled(res.body.dataArray[0].runId)).triggerData.mt
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  r = await post('/public/hooks/' + hookId + '/acme/store-7', { order: 8 }, { 'x-hook-secret': 'pw' })
  let mt = r.status === 202 && await mtOf(r)
  check('the path\'s parts after the id are mtId1, mtId2…', same(mt, { mtId1: 'acme', mtId2: 'store-7' }), [r, mt])
  r = await post('/public/hooks/' + hookId + '?mtId1=acme&mtId3=eu&other=x', { order: 8 }, { 'x-hook-secret': 'pw' })
  mt = r.status === 202 && await mtOf(r)
  check('the query\'s mtId1…mtId4; other names left alone', same(mt, { mtId1: 'acme', mtId3: 'eu' }), [r, mt])
  r = await post('/public/hooks/' + hookId + '?mtid1=61608ca3&MTID2=s-2', { order: 8 }, { 'x-hook-secret': 'pw' })
  mt = r.status === 202 && await mtOf(r)
  check('names in any letter case', same(mt, { mtId1: '61608ca3', mtId2: 's-2' }), [r, mt])
  r = await post('/public/hooks/' + hookId + '?mtid1=a&mtId1=b', { order: 8 }, { 'x-hook-secret': 'pw' })
  check('two spellings, two values: 400', r.status === 400 && /mtId1 is in the address twice/.test(r.body.message), r)
  r = await post('/public/hooks/' + hookId + '/acme?mtId2=store-9', { order: 8 }, { 'x-hook-secret': 'pw' })
  mt = r.status === 202 && await mtOf(r)
  check('both together', same(mt, { mtId1: 'acme', mtId2: 'store-9' }), [r, mt])
  r = await post('/public/hooks/' + hookId + '/acme?mtId1=acme', { order: 8 }, { 'x-hook-secret': 'pw' })
  check('the same value both ways is one', r.status === 202 && same(await mtOf(r), { mtId1: 'acme' }), r)
  r = await post('/public/hooks/' + hookId + '/acme?mtId1=other', { order: 8 }, { 'x-hook-secret': 'pw' })
  check('two values for one id: 400', r.status === 400 && r.body.code === 'HOOK_MT' && /mtId1 is in the address twice/.test(r.body.message), r)
  r = await post('/public/hooks/' + hookId + '?mtId1=a&mtId1=b', { order: 8 }, { 'x-hook-secret': 'pw' })
  check('an id given twice in the query: 400', r.status === 400 && /more than once/.test(r.body.message), r)
  r = await post('/public/hooks/' + hookId + '/a/b/c/d/e', { order: 8 }, { 'x-hook-secret': 'pw' })
  check('more than four parts: 404', r.status === 404, r)
  r = await post('/public/hooks/' + hookId + '/a%20b', { order: 8 }, { 'x-hook-secret': 'pw' })
  check('a value the engine does not allow: 400, said', r.status === 400 && r.body.code === 'HOOK_MT' && /mtId1 may hold/.test(r.body.message), r)
  r = await post('/public/hooks/' + hookId + '/acme', { order: 8 })
  check('the caller is still checked: no secret, 403', r.status === 403, r)
  // Rows made here are not part of the runs list below.
  await Run.query().delete().whereRaw("\"triggerData\"->'body'->>'order' = '8'")


  console.log('\nrunsList: the runs as a screen\'s rows')
  const fns = runsList({ workflowKey: 'say', list: 'sayCalls', again: 'sayAgain', timeZone: 'Asia/Kolkata',
    row: (run) => ({ order: run.triggerData.body.order, said: run.steps.say && run.steps.say.output ? run.steps.say.output.sent + ' sent' : '' }) })
  check('two functions, named as asked, by event', fns.map((f) => f.name + ':' + f.event).join() === 'sayCalls:listRows,sayAgain:button')
  let out = await fns[0].execute({ query: { q: '', filter: 'all', from: '', to: '' } })
  check('every run, newest first, with the app\'s words', out.rows.map((x) => x.order).join() === '7,42' && out.rows[1].said === '1 sent', out.rows)
  check('…status said and toned, times in the zone', out.rows[1].statusText === 'Done' && out.rows[1].tone === 'success' && out.rows[0].tone === 'danger' && /\d/.test(out.rows[1].startedText))
  check('…the failure said', /Slack said no/.test(out.rows[0].error), out.rows[0])
  check('counts for the chips', JSON.stringify(out.counts) === JSON.stringify({ all: 2, success: 1, failed: 1, running: 0 }), out.counts)
  out = await fns[0].execute({ query: { filter: 'failed' } })
  check('a chip narrows the rows', out.rows.length === 1 && out.rows[0].order === 7)
  out = await fns[0].execute({ query: { q: '"order": 42' } })
  check('the search looks in what was posted', out.rows.length === 1 && out.rows[0].order === 42, out.rows)
  out = await fns[0].execute({ query: { row: first.id } })
  check('asked for one row (a press), it gives that row', out.rows.length === 1 && out.rows[0].id === first.id)
  const today = new Date().toISOString().slice(0, 10)
  out = await fns[0].execute({ query: { from: '2001-01-01', to: '2001-01-02' } })
  check('a date range outside the runs gives none', out.rows.length === 0)
  out = await fns[0].execute({ query: { from: today } })
  check('…and around today gives them', out.rows.length === 2)

  const again = await fns[1].execute({ system: { id: first.id, reject: (m) => { throw new Error('rejected: ' + m) } } })
  check('Send again starts a new run', again.message === 'Sent again' && again.runId && again.runId !== first.id)
  await settled(again.runId)
  out = await fns[0].execute({ query: {} })
  check('…which is listed too', out.rows.length === 3 && out.rows[0].order === 42)
  let rejected = null
  await fns[1].execute({ system: { id: 'gone', reject: (m) => { rejected = m; throw new Error(m) } } }).catch(() => {})
  check('…a run that is not there is refused in words', rejected === 'No such run', rejected)

  const none = runsList({ workflowKey: 'nobody', list: 'x' })
  out = await none[0].execute({ query: {} })
  check('a workflow not kept yet lists nothing, and offers no Send again unless asked', out.rows.length === 0 && none.length === 1)
  let threw = null
  try { runsList({}) } catch (e) { threw = e }
  check('runsList needs a workflow and a name', threw && /workflowKey, list/.test(threw.message))
  console.log('\nan address with its own API key and secret (a host\'s source)')
  const key = engine.hooks.newApiKey()
  const secret = engine.hooks.newApiSecret()
  const keyedId = 'k'.repeat(24)
  const off = engine.registerHookSource(async (id) => id === keyedId ? { workflowKey: 'say', apiKey: key, secretHash: engine.hooks.hashSecret(secret) } : null)
  r = await post('/public/hooks/' + keyedId, { order: 5 }, { 'x-api-key': key, 'x-api-secret': secret })
  check('the key and secret in their headers: 202, a run started', r.status === 202 && Boolean(r.body.dataArray[0].runId), r)
  await settled(r.body.dataArray[0].runId)
  r = await post('/public/hooks/' + keyedId, { order: 5 }, { 'x-api-key': key, 'x-api-secret': 'nope' })
  check('a wrong secret: 401, the headers named, not which was wrong', r.status === 401 && r.body.code === 'HOOK_UNAUTHORIZED' && /X-Api-Key and X-Api-Secret/.test(r.body.message), r)
  r = await post('/public/hooks/' + keyedId, { order: 5 })
  check('none at all: 401', r.status === 401, r)
  off()
} catch (err) {
  check('no error', false, err.stack || err.message)
} finally {
  if (server) server.close()
  await engine.db.conn().destroy().catch(() => {})
  const admin = require('knex')({ client: 'pg', connection: { ...PG, database: 'postgres' } })
  await admin.raw(`DROP DATABASE IF EXISTS "${WF_DB}" WITH (FORCE)`).catch(() => {})
  await admin.destroy()
  const failed = results.filter((c) => !c).length
  console.log(`\n${results.length - failed}/${results.length} passed`)
  process.exit(failed ? 1 : 0)
}
