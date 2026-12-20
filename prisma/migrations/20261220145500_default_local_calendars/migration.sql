-- Give every existing user a local Momentum calendar for events that are not
-- backed by an external provider. New users get one in the registration/setup flow.
INSERT INTO "CalendarFeed" (
    "id",
    "name",
    "type",
    "color",
    "enabled",
    "createdAt",
    "updatedAt",
    "userId"
)
SELECT
    gen_random_uuid()::text,
    'Momentum',
    'LOCAL',
    '#3b82f6',
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    u."id"
FROM "User" u
WHERE NOT EXISTS (
    SELECT 1
    FROM "CalendarFeed" existing
    WHERE existing."userId" = u."id"
      AND existing."type" = 'LOCAL'
);
