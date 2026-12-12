-- 0012_cases_access.sql
-- The `apis` rows for CASES (lib/casesRouter.js) and for RESET TO DEFAULT
-- (lib/flowsRouter.js):
--
--   GET  /cases, /cases/:id, /cases/by-subject/:type/:id   List cases, Get case        workflows:view
--   POST /cases                                            Start case                  workflows:run
--   POST /flows/:key/reset                                 Reset flow to default       workflows:create
--
-- Granted as the flows rows are: seeing and starting to the roles that see
-- and answer screens (Super Admin, CompanyAdmin, Creator, Viewer); reset to
-- those that design flows (Super Admin, CompanyAdmin, Creator). Who may change
-- the DEFAULT flow is not a row here — the router allows it to Super Admin
-- only, whatever the role mapping says.
-- Every insert is insert-if-absent, safe to re-run.

INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), name, "group", false, true, '*', now(), now()
FROM (VALUES
  ('List cases', 'workflows:view'),
  ('Get case', 'workflows:view'),
  ('Start case', 'workflows:run'),
  ('Reset flow to default', 'workflows:create')
) AS v(name, "group")
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = v."group" AND a.name = v.name);

-- Licensed with the rest of Xeplr Workflow, as 0005 tags every workflows:* row.
UPDATE "apis" SET "licenseModule" = 'workflow'
WHERE "apiGroup" LIKE 'workflows:%' AND "licenseModule" <> 'workflow';

INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM "roles" r CROSS JOIN "apis" a
WHERE (
    (r.name IN ('Super Admin', 'CompanyAdmin', 'Creator', 'Viewer')
      AND ((a."apiGroup" = 'workflows:view' AND a.name IN ('List cases', 'Get case'))
        OR (a."apiGroup" = 'workflows:run' AND a.name = 'Start case')))
    OR (r.name IN ('Super Admin', 'CompanyAdmin', 'Creator')
      AND a."apiGroup" = 'workflows:create' AND a.name = 'Reset flow to default')
  )
  AND NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
