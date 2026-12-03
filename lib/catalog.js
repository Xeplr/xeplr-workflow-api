// What the workflow routers serve, by group — for the app that mounts them.
//
// The app mounts a router and its catalog together (@xeplr/base-apis 3.3):
//
//   var wf = await registerWorkflow({ db, ... });           // no app, no port
//   routes: {
//     '/workflow': { router: wf.router,      catalog: catalog },        // everything
//     '/flows':    { router: wf.flowsRouter, catalog: catalog.flows }   // optional 2nd mount
//   }
//
// and base-apis registers each route with the app's auth, with the app's
// prefix in front. Auth adds the rows it lacks, mapped to Super Admin only;
// the app grants these groups to its roles (its migrations-auth/, or the
// Access Matrix).
//
// `catalog` is lib/router.js — every route, the /flows and /tasks facades
// inside it included. `catalog.flows` is lib/flowsRouter.js on its own, for a
// host that also mounts `flowsRouter` at a path of its own. The flows lines
// are written once, here, and prefixed with /flows for the main router.
//
// Every route the routers serve is here, and nothing else:
// test/catalog.test.js lists the real routers and fails when they differ.
// The /email-templates lines are served only when @xeplr/email's template
// store is ready (lib/router.js); the test mounts that router too.
//
//   workflows:view     see workflows, runs, triggers, actions, flows; own inbox
//   workflows:create   design: save/delete workflows and flows, step samples
//   workflows:run      run a workflow or flow, answer a screen, take a task
//   workflows:admin    cancel/retry runs, reassign tasks, companies/workspaces,
//                      email templates
//   (public)           POST /public/resume/:key — the resume link, its key is the secret
var GROUPS = ['workflows:view', 'workflows:create', 'workflows:run', 'workflows:admin'];

var flowsRoutes = [
  { method: 'GET',  path: '/',                    group: 'workflows:view' },    // List flows
  { method: 'GET',  path: '/:key',                group: 'workflows:view' },    // Get flow
  { method: 'GET',  path: '/:key/runs',           group: 'workflows:view' },    // List flow runs
  { method: 'GET',  path: '/runs/:runId',         group: 'workflows:view' },    // Get flow run
  { method: 'GET',  path: '/waiting',             group: 'workflows:view' },    // List screens waiting
  { method: 'POST', path: '/',                    group: 'workflows:create' },  // Create flow
  { method: 'PUT',  path: '/:key',                group: 'workflows:create' },  // Replace flow steps
  { method: 'POST', path: '/:key/publish',        group: 'workflows:create' },  // Publish flow
  { method: 'POST', path: '/:key/runs',           group: 'workflows:run' },     // Start flow run
  { method: 'POST', path: '/runs/:runId/submit',  group: 'workflows:run' }      // Submit flow screen
];

var routes = [
  { method: 'GET',  path: '/',                                  group: 'workflows:view' },
  { method: 'GET',  path: '/me',                                group: 'workflows:view' },
  { method: 'GET',  path: '/actions',                           group: 'workflows:view' },  // List actions
  { method: 'GET',  path: '/companies',                         group: 'workflows:view' },
  { method: 'GET',  path: '/companies/:id',                     group: 'workflows:view' },
  { method: 'GET',  path: '/workspaces',                        group: 'workflows:view' },
  { method: 'GET',  path: '/workspaces/:id',                    group: 'workflows:view' },
  { method: 'GET',  path: '/workflows',                         group: 'workflows:view' },  // List workflows
  { method: 'GET',  path: '/workflows/:id',                     group: 'workflows:view' },  // Get workflow
  { method: 'GET',  path: '/workflows/by-key/:key',             group: 'workflows:view' },  // Get workflow
  { method: 'GET',  path: '/workflows/by-trigger',              group: 'workflows:view' },  // Find workflows by trigger
  { method: 'GET',  path: '/workflows/:id/trigger',             group: 'workflows:view' },  // Get workflow trigger
  { method: 'GET',  path: '/workflows/:id/runs',                group: 'workflows:view' },  // List workflow runs
  { method: 'GET',  path: '/runs/:runId',                       group: 'workflows:view' },  // Get workflow run
  { method: 'GET',  path: '/triggers',                          group: 'workflows:view' },  // List trigger kinds
  { method: 'GET',  path: '/tasks/mine',                        group: 'workflows:view' },  // List my tasks
  { method: 'GET',  path: '/email-templates',                   group: 'workflows:view' },
  { method: 'GET',  path: '/email-templates/:name',             group: 'workflows:view' },
  { method: 'POST', path: '/workflows/save',                    group: 'workflows:create' },  // Save workflow
  { method: 'POST', path: '/workflows/delete',                  group: 'workflows:create' },  // Delete workflow
  { method: 'GET',  path: '/workflows/:id/steps/:stepKey/last-output', group: 'workflows:create' },
  { method: 'POST', path: '/workflows/:id/steps/preview',       group: 'workflows:create' },  // Preview workflow step
  { method: 'POST', path: '/workflows/:id/steps/try',           group: 'workflows:create' },
  { method: 'POST', path: '/email-templates/:name/preview',     group: 'workflows:create' },
  { method: 'POST', path: '/workflows/:id/run',                 group: 'workflows:run' },     // Run workflow
  { method: 'POST', path: '/tasks/:id/claim',                   group: 'workflows:run' },     // Take task
  { method: 'POST', path: '/tasks/:id/release',                 group: 'workflows:run' },     // Put task back
  { method: 'POST', path: '/tasks/:id/answer',                  group: 'workflows:run' },     // Answer task
  { method: 'POST', path: '/tasks/:id/reassign',                group: 'workflows:admin' },   // Reassign task
  { method: 'POST', path: '/runs/:runId/cancel',                group: 'workflows:admin' },   // Cancel run
  { method: 'POST', path: '/runs/:runId/retry',                 group: 'workflows:admin' },   // Retry run
  { method: 'POST', path: '/companies/save',                    group: 'workflows:admin' },
  { method: 'POST', path: '/companies/delete',                  group: 'workflows:admin' },
  { method: 'POST', path: '/workspaces/save',                   group: 'workflows:admin' },
  { method: 'POST', path: '/workspaces/delete',                 group: 'workflows:admin' },
  { method: 'POST', path: '/email-templates/save',              group: 'workflows:admin' },
  { method: 'POST', path: '/email-templates/delete',            group: 'workflows:admin' },
  { method: 'POST', path: '/public/resume/:key',                public: true }                 // Resume workflow step
].concat(flowsRoutes.map(function(r) {
  return { method: r.method, path: '/flows' + (r.path === '/' ? '' : r.path), group: r.group };
}));

// The menu rows migrations-auth/0001 and 0003 insert, same names and groups.
var menus = [
  { name: 'Home',             group: 'workflows:view' },
  { name: 'Dashboards',       group: 'workflows:view' },
  { name: 'Jobs',             group: 'workflows:view' },
  { name: 'Actions',          group: 'workflows:view' },
  { name: 'Select Workspace', group: 'workflows:view' },
  { name: 'Select Company',   group: 'workflows:view' },
  { name: 'Configuration',    group: 'configuration:view' },
  { name: 'Access Control',   group: 'configuration:access:view' }
];

module.exports = {
  source: '@xeplr/workflow-api',
  groups: GROUPS.concat(['configuration:view', 'configuration:access:view']),
  routes: routes,
  menus: menus,
  flows: {
    source: '@xeplr/workflow-api',
    groups: ['workflows:view', 'workflows:create', 'workflows:run'],
    routes: flowsRoutes,
    menus: []
  }
};
