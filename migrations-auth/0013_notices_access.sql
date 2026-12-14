-- 0013_notices_access.sql
-- The `apis` rows for NOTICES (lib/noticesRouter.js, and a case's own):
--
--   GET  /notices, /cases/:id/notices    List notices        workflows:admin
--   POST /notices/:id/retry              Send notice again   workflows:admin
--
-- What went out, what is waiting, what failed and why: for the people who run
-- the install (Super Admin, CompanyAdmin). An app grants its own roles more.
-- Every insert is insert-if-absent, safe to re-run.

INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), name, "group", false, true, '*', now(), now()
FROM (VALUES
  ('List notices', 'workflows:admin'),
  ('Send notice again', 'workflows:admin')
) AS v(name, "group")
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = v."group" AND a.name = v.name);

UPDATE "apis" SET "licenseModule" = 'workflow'
WHERE "apiGroup" LIKE 'workflows:%' AND "licenseModule" <> 'workflow';

INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM "roles" r CROSS JOIN "apis" a
WHERE r.name IN ('Super Admin', 'CompanyAdmin')
  AND a."apiGroup" = 'workflows:admin' AND a.name IN ('List notices', 'Send notice again')
  AND NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
