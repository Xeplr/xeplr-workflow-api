-- 0014_case_withdraw_access.sql
-- The `apis` row for WITHDRAWING A CASE (lib/casesRouter.js):
--
--   POST /cases/:id/withdraw     Withdraw case     workflows:run
--
-- The person who started a case takes it back — a newer version replaces the
-- one sent for approval. Granted as Start case is (Super Admin, CompanyAdmin,
-- Creator, Viewer): the route itself lets only the case's owner, or the
-- company's admin, withdraw it.
-- Every insert is insert-if-absent, safe to re-run.

INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), name, "group", false, true, '*', now(), now()
FROM (VALUES ('Withdraw case', 'workflows:run')) AS v(name, "group")
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = v."group" AND a.name = v.name);

UPDATE "apis" SET "licenseModule" = 'workflow'
WHERE "apiGroup" LIKE 'workflows:%' AND "licenseModule" <> 'workflow';

INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM "roles" r CROSS JOIN "apis" a
WHERE r.name IN ('Super Admin', 'CompanyAdmin', 'Creator', 'Viewer')
  AND a."apiGroup" = 'workflows:run' AND a.name = 'Withdraw case'
  AND NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
