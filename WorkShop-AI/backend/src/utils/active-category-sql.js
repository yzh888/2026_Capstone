'use strict';

// Shared platform rule: a public category and every ancestor must be active.
// Alias is internal SQL structure, never a customer-supplied value.
function activeCategoryPathSql(alias = 'c') {
  if (!/^[a-z_][a-z0-9_]*$/.test(alias)) throw new TypeError('Internal category alias required.');
  return `NOT EXISTS (
    WITH RECURSIVE ancestors AS (
      SELECT parent.id,parent.parent_id,parent.is_active
      FROM categories parent WHERE parent.id=${alias}.parent_id
      UNION
      SELECT parent.id,parent.parent_id,parent.is_active
      FROM categories parent JOIN ancestors child ON child.parent_id=parent.id
    )
    SELECT 1 FROM ancestors WHERE is_active=FALSE
  )`;
}

module.exports = { activeCategoryPathSql };
