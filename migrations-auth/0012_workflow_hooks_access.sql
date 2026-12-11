-- A WORKFLOW'S ADDRESS: POST /public/hooks/:hookId — another system posts and
-- a run starts (the engine's lib/hooks.js). Public like the resume link: the
-- long random id is the only thing naming it, so no role is mapped; grouped
-- for bookkeeping. Idempotent.
INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), 'Post to a workflow address', 'workflows:public', true, true, '*', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = 'workflows:public' AND a.name = 'Post to a workflow address');

-- Workflow's module, like every workflows:* row (0005).
UPDATE "apis" SET "licenseModule" = 'workflow'
WHERE "apiGroup" LIKE 'workflows:%' AND "licenseModule" <> 'workflow';

-- Super Admin (every row) and the company admin (every workflows:* row) are
-- mapped as 0001 maps them, so running 0001 again adds nothing.
INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM "roles" r CROSS JOIN "apis" a
WHERE r.name IN ('Super Admin', 'CompanyAdmin')
  AND a."apiGroup" = 'workflows:public'
  AND a.name = 'Post to a workflow address'
  AND NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
