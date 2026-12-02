-- "Can" unit (e.g. 5-litre cans) for every organization that does not have it yet.
INSERT INTO "units" ("organization_id", "code", "name", "allows_fraction")
SELECT o."id", 'can', 'Can', false FROM "organizations" o
WHERE NOT EXISTS (SELECT 1 FROM "units" u WHERE u."organization_id" = o."id" AND u."code" = 'can');
