-- A WORKFLOW'S ADDRESS WITH ITS IDS: POST /public/hooks/:hookId/*parts — the
-- same address as 0012, with mtId1–mtId4 as parts of the path
-- (/public/hooks/<hookId>/acme/store-7). Public like 0012: the long random id
-- and the address's key and secret say who may call; no role needed, mapped
-- as 0012 is for bookkeeping. Idempotent.
INSERT INTO "apis" (id, name, "apiGroup", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), 'Post to a workflow address with its ids', 'workflows:public', true, true, '*', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "apis" a WHERE a."apiGroup" = 'workflows:public' AND a.name = 'Post to a workflow address with its ids');

-- Workflow's module, like every workflows:* row (0005).
UPDATE "apis" SET "licenseModule" = 'workflow'
WHERE "apiGroup" LIKE 'workflows:%' AND "licenseModule" <> 'workflow';

INSERT INTO "apisRolesMapping" (id, "roleId", "apiId", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), r.id, a.id, true, '*', now(), now()
FROM "roles" r CROSS JOIN "apis" a
WHERE r.name IN ('Super Admin', 'CompanyAdmin')
  AND a."apiGroup" = 'workflows:public'
  AND a.name = 'Post to a workflow address with its ids'
  AND NOT EXISTS (SELECT 1 FROM "apisRolesMapping" m WHERE m."roleId" = r.id AND m."apiId" = a.id);
