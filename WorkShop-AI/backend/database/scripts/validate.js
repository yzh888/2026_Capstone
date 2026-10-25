const fs = require('node:fs');
const path = require('node:path');
const {
  createMigrationTableSql,
  getOrderedSqlFiles,
  migrationDirectory,
  readSqlFile,
  seedDirectory,
} = require('./common');

const repositoryRoot = path.resolve(__dirname, '../../..');
const erdPath = path.join(repositoryRoot, 'docs/week3-erd.md');
const packagePath = path.join(repositoryRoot, 'backend/package.json');

const requiredBusinessTables = [
  'users',
  'roles',
  'user_roles',
  'auth_accounts',
  'refresh_tokens',
  'providers',
  'categories',
  'locations',
  'provider_service_areas',
  'services',
  'availability',
  'service_requests',
  'quotes',
  'bookings',
  'customer_reference_requests',
  'conversations',
  'messages',
  'reviews',
  'review_analyses',
  'payments',
  'notifications',
  'push_devices',
  'push_deliveries',
  'feedback',
  'campaigns',
  'campaign_categories',
  'campaign_services',
  'favorites',
  'user_interactions',
  'recommendation_logs',
  'ai_conversations',
  'ai_messages',
  'ai_tool_events',
];

const requiredColumns = {
  auth_accounts: ['id', 'user_id', 'provider', 'provider_user_id', 'password_hash', 'created_at'],
  providers: [
    'id',
    'user_id',
    'business_name',
    'profile_description',
    'profile_image_storage_key',
    'experience_years',
    'verification_status',
    'operational_status',
    'rating_average',
    'rating_count',
    'created_at',
    'updated_at',
  ],
  services: [
    'id',
    'provider_id',
    'category_id',
    'title',
    'description',
    'price_minor',
    'currency',
    'skills',
    'status',
    'created_at',
    'updated_at',
  ],
  service_requests: [
    'id',
    'customer_id',
    'category_id',
    'location_id',
    'raw_query',
    'description',
    'budget_min_minor',
    'budget_max_minor',
    'preferred_start_at',
    'preferred_end_at',
    'urgency',
    'status',
    'created_at',
    'updated_at',
    'provider_id',
    'service_id',
    'submission_id',
    'submission_fingerprint',
    'provider_response_status',
    'provider_response_note',
    'provider_response_updated_at',
    'provider_response_reason',
  ],
  customer_reference_requests: [
    'id',
    'service_request_id',
    'provider_id',
    'requester_customer_id',
    'reference_customer_id',
    'reference_booking_id',
    'request_message',
    'response_text',
    'status',
    'decision_at',
    'answered_at',
    'created_at',
    'updated_at',
  ],
  feedback: [
    'id',
    'user_id',
    'type',
    'subject',
    'description',
    'status',
    'admin_response',
    'handled_by',
    'created_at',
    'updated_at',
  ],
  campaigns: [
    'id',
    'title',
    'description',
    'target_type',
    'starts_at',
    'ends_at',
    'is_published',
    'created_by',
    'created_at',
    'updated_at',
  ],
  campaign_categories: ['campaign_id', 'target_type', 'category_id'],
  campaign_services: ['campaign_id', 'target_type', 'service_id'],
  reviews: [
    'booking_id',
    'customer_id',
    'provider_id',
    'overall_rating',
    'review_text',
    'service_quality_rating',
    'communication_rating',
    'price_satisfaction_rating',
    'punctuality_rating',
    'created_at',
  ],
  review_analyses: [
    'id',
    'review_id',
    'status',
    'skip_reason',
    'contract_version',
    'input_payload',
    'sentiment',
    'sentiment_score',
    'complaints',
    'strengths',
    'fake_risk_score',
    'is_suspicious',
    'service_reported_suspicious',
    'suspicious_reasons',
    'model_version',
    'risk_threshold',
    'risk_policy_version',
    'attempt_count',
    'next_attempt_at',
    'lease_expires_at',
    'claim_token',
    'last_error_code',
    'analyzed_at',
    'created_at',
    'updated_at',
  ],
  ai_conversations: ['id', 'user_id', 'creation_request_id', 'creation_request_hash', 'task_state', 'state_revision'],
  ai_messages: [
    'id',
    'conversation_id',
    'turn_id',
    'sequence_no',
    'role',
    'client_request_id',
    'request_hash',
    'processing_status',
    'input_revision',
  ],
  ai_tool_events: ['id', 'conversation_id', 'turn_id', 'call_id', 'tool_name', 'task_revision', 'status'],
  user_interactions: [
    'id',
    'user_id',
    'interaction_type',
    'provider_id',
    'service_id',
    'category_id',
    'request_id',
    'metadata',
    'created_at',
  ],
  recommendation_logs: [
    'id',
    'user_id',
    'request_id',
    'provider_id',
    'service_id',
    'rank',
    'score',
    'model_version',
    'created_at',
  ],
};

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function normalizeWhitespace(value) {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeType(value) {
  return value.toUpperCase().replace(/\s+/g, ' ').replace(/\s*,\s*/g, ',').trim();
}

function validateBalancedSql(sql, source) {
  let parentheses = 0;
  let singleQuoted = false;
  let doubleQuoted = false;
  let lineComment = false;
  let blockComment = false;
  let dollarTag = null;

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];

    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }

    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }

    if (dollarTag) {
      if (sql.startsWith(dollarTag, index)) {
        index += dollarTag.length - 1;
        dollarTag = null;
      }
      continue;
    }

    if (singleQuoted) {
      if (char === "'" && next === "'") {
        index += 1;
      } else if (char === "'") {
        singleQuoted = false;
      }
      continue;
    }

    if (doubleQuoted) {
      if (char === '"' && next === '"') {
        index += 1;
      } else if (char === '"') {
        doubleQuoted = false;
      }
      continue;
    }

    if (char === '-' && next === '-') {
      lineComment = true;
      index += 1;
    } else if (char === '/' && next === '*') {
      blockComment = true;
      index += 1;
    } else if (char === "'") {
      singleQuoted = true;
    } else if (char === '"') {
      doubleQuoted = true;
    } else if (char === '$') {
      const tagMatch = sql.slice(index).match(/^\$[a-zA-Z0-9_]*\$/);
      if (tagMatch) {
        dollarTag = tagMatch[0];
        index += dollarTag.length - 1;
      }
    } else if (char === '(') {
      parentheses += 1;
    } else if (char === ')') {
      parentheses -= 1;
      assert(parentheses >= 0, `${source}: unexpected closing parenthesis`);
    }
  }

  assert(!singleQuoted, `${source}: unterminated single-quoted string`);
  assert(!doubleQuoted, `${source}: unterminated double-quoted identifier`);
  assert(!blockComment, `${source}: unterminated block comment`);
  assert(!dollarTag, `${source}: unterminated dollar-quoted body`);
  assert(parentheses === 0, `${source}: unbalanced parentheses`);
  assert(sql.trimEnd().endsWith(';'), `${source}: SQL must end with a semicolon`);
}

function findClosingParenthesis(sql, openingIndex, source) {
  let depth = 0;
  let singleQuoted = false;
  let doubleQuoted = false;

  for (let index = openingIndex; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];

    if (singleQuoted) {
      if (char === "'" && next === "'") index += 1;
      else if (char === "'") singleQuoted = false;
      continue;
    }

    if (doubleQuoted) {
      if (char === '"' && next === '"') index += 1;
      else if (char === '"') doubleQuoted = false;
      continue;
    }

    if (char === "'") singleQuoted = true;
    else if (char === '"') doubleQuoted = true;
    else if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }

  throw new Error(`${source}: CREATE TABLE has no closing parenthesis`);
}

function splitTopLevel(value) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let singleQuoted = false;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    const next = value[index + 1];

    if (singleQuoted) {
      if (char === "'" && next === "'") index += 1;
      else if (char === "'") singleQuoted = false;
      continue;
    }

    if (char === "'") singleQuoted = true;
    else if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }

  parts.push(value.slice(start).trim());
  return parts.filter(Boolean);
}

function parseColumnType(definition, tableName, columnName) {
  const typePatterns = [
    /^TIME\s+WITHOUT\s+TIME\s+ZONE/i,
    /^TIMESTAMPTZ/i,
    /^VARCHAR\s*\(\s*\d+\s*\)/i,
    /^CHAR\s*\(\s*\d+\s*\)/i,
    /^NUMERIC\s*\(\s*\d+\s*,\s*\d+\s*\)/i,
    /^NUMERIC\b/i,
    /^TEXT\[\]/i,
    /^JSONB/i,
    /^SMALLINT/i,
    /^INTEGER/i,
    /^BIGINT/i,
    /^BOOLEAN/i,
    /^UUID/i,
    /^TEXT/i,
    /^DATE/i,
  ];

  const match = typePatterns.map((pattern) => definition.match(pattern)).find(Boolean);
  assert(match, `Unsupported or missing type for ${tableName}.${columnName}`);
  return normalizeType(match[0]);
}

function splitColumns(value) {
  return value.split(',').map((item) => item.trim().replace(/^"|"$/g, '').toLowerCase());
}

function addForeignKey(table, tableName, constraintName, columns, referencedTable, referencedColumns, definition, order) {
  const onDeleteMatch = definition.match(/\bON\s+DELETE\s+(CASCADE|RESTRICT|SET\s+NULL)\b/i);
  assert(onDeleteMatch, `${constraintName}: explicit ON DELETE action is required`);
  table.foreignKeys.push({
    columns,
    onDelete: normalizeWhitespace(onDeleteMatch[1]),
    order,
    referencedTable: referencedTable.toLowerCase(),
    referencedColumns,
    constraintName,
  });
}

// Handles a table constraint written as "CONSTRAINT name ..." or without a name.
function addTableConstraint(table, tableName, constraintName, definition, order) {
  const normalizedDefinition = normalizeWhitespace(definition);
  assert(!table.constraints.has(constraintName), `${tableName}: duplicate constraint ${constraintName}`);
  assert(
    !table.constraintDefinitions.has(normalizedDefinition),
    `${tableName}: duplicate constraint definition ${normalizedDefinition}`,
  );
  table.constraints.set(constraintName, definition);
  table.constraintDefinitions.add(normalizedDefinition);

  const primaryKeyMatch = definition.match(/^PRIMARY\s+KEY\s*\(([^)]+)\)/i);
  const uniqueMatch = definition.match(/^UNIQUE\s*\(([^)]+)\)/i);
  const foreignKeyMatch = definition.match(
    /^FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([a-z_][a-z0-9_]*)\s*\(([^)]+)\)/i,
  );

  if (primaryKeyMatch) {
    assert(table.primaryKey.length === 0, `${tableName}: more than one primary key`);
    table.primaryKey = splitColumns(primaryKeyMatch[1]);
  }
  if (uniqueMatch) table.uniques.push(splitColumns(uniqueMatch[1]));
  if (foreignKeyMatch) {
    addForeignKey(table, tableName, constraintName, splitColumns(foreignKeyMatch[1]), foreignKeyMatch[2], splitColumns(foreignKeyMatch[3]), definition, order);
  }
}

// A column definition may carry its own "REFERENCES table(column)".
function addInlineReference(table, tableName, columnName, definition, order) {
  const referenceMatch = definition.match(/\bREFERENCES\s+([a-z_][a-z0-9_]*)\s*\(([^)]+)\)/i);
  if (!referenceMatch) return;
  addForeignKey(table, tableName, `${tableName}.${columnName} (inline)`, [columnName], referenceMatch[1], splitColumns(referenceMatch[2]), definition, order);
}

function extractTables(sqlSources) {
  const tables = new Map();
  const tableRegex = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\s*\(/gi;

  for (const source of sqlSources) {
    tableRegex.lastIndex = 0;
    let match;

    while ((match = tableRegex.exec(source.sql))) {
      const tableName = match[1].toLowerCase();
      assert(!tables.has(tableName), `Duplicate CREATE TABLE for ${tableName}`);
      const openingIndex = tableRegex.lastIndex - 1;
      const closingIndex = findClosingParenthesis(source.sql, openingIndex, source.filename);
      const entries = splitTopLevel(source.sql.slice(openingIndex + 1, closingIndex));
      const table = {
        columns: new Map(),
        constraints: new Map(),
        constraintDefinitions: new Set(),
        foreignKeys: [],
        order: source.order,
        primaryKey: [],
        source: source.filename,
        uniques: [],
      };

      let unnamedConstraints = 0;
      for (const entry of entries) {
        const constraintMatch = entry.match(/^CONSTRAINT\s+([a-z_][a-z0-9_]*)\s+([\s\S]+)$/i);

        if (constraintMatch) {
          addTableConstraint(table, tableName, constraintMatch[1].toLowerCase(), constraintMatch[2].trim(), source.order);
          continue;
        }

        if (/^(?:CHECK|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY)\s*\(/i.test(entry)) {
          unnamedConstraints += 1;
          addTableConstraint(table, tableName, `${tableName} unnamed constraint ${unnamedConstraints}`, entry, source.order);
          continue;
        }

        const columnMatch = entry.match(/^([a-z_][a-z0-9_]*)\s+([\s\S]+)$/i);
        assert(columnMatch, `${tableName}: unable to parse table entry: ${entry}`);
        const columnName = columnMatch[1].toLowerCase();
        const definition = columnMatch[2];
        assert(!table.columns.has(columnName), `${tableName}: duplicate column ${columnName}`);
        table.columns.set(columnName, {
          nullable: !/\bNOT\s+NULL\b/i.test(definition) && !/\bPRIMARY\s+KEY\b/i.test(definition),
          type: parseColumnType(definition, tableName, columnName),
        });
        if (/\bPRIMARY\s+KEY\b/i.test(definition)) table.primaryKey.push(columnName);
        if (/\bUNIQUE\b/i.test(definition)) table.uniques.push([columnName]);
        addInlineReference(table, tableName, columnName, definition, source.order);
      }

      assert(table.primaryKey.length > 0, `${tableName}: no primary key found`);
      tables.set(tableName, table);
      tableRegex.lastIndex = closingIndex + 1;
    }
  }

  const alterTableRegex =
    /ALTER\s+TABLE\s+([a-z_][a-z0-9_]*)\s+([\s\S]*?);/gi;

  for (const source of sqlSources) {
    alterTableRegex.lastIndex = 0;
    let alterMatch;

    while (
      (alterMatch = alterTableRegex.exec(source.sql))
    ) {
      const tableName = alterMatch[1].toLowerCase();
      const table = tables.get(tableName);

      assert(
        table,
        `${source.filename}: ALTER TABLE references missing table ${tableName}`,
      );

      const entries = splitTopLevel(alterMatch[2]);

      for (const entry of entries) {
        const addConstraintMatch = entry.match(
          /^ADD\s+CONSTRAINT\s+([a-z_][a-z0-9_]*)\s+([\s\S]+)$/i,
        );

        if (addConstraintMatch) {
          addTableConstraint(table, tableName, addConstraintMatch[1].toLowerCase(), addConstraintMatch[2].trim(), source.order);
          continue;
        }

        const addColumnMatch = entry.match(
          /^ADD\s+COLUMN\s+([a-z_][a-z0-9_]*)\s+([\s\S]+)$/i,
        );

        if (!addColumnMatch) {
          continue;
        }

        const columnName =
          addColumnMatch[1].toLowerCase();
        const definition = addColumnMatch[2];

        assert(
          !table.columns.has(columnName),
          `${tableName}: duplicate column ${columnName}`,
        );

        table.columns.set(columnName, {
          nullable:
            !/\bNOT\s+NULL\b/i.test(definition)
            && !/\bPRIMARY\s+KEY\b/i.test(definition),
          type: parseColumnType(
            definition,
            tableName,
            columnName,
          ),
        });
        addInlineReference(table, tableName, columnName, definition, source.order);
      }
    }
  }

  return tables;
}

function extractIndexes(sqlSources, tables) {
  const indexes = new Map();
  const definitions = new Set();
  const indexRegex = /CREATE\s+(UNIQUE\s+)?INDEX\s+([a-z_][a-z0-9_]*)\s+ON\s+([a-z_][a-z0-9_]*)\s*(?:USING\s+([a-z_][a-z0-9_]*)\s*)?\(([^;]+?)\)\s*(WHERE\s+[\s\S]+?)?;/gi;

  for (const source of sqlSources) {
    indexRegex.lastIndex = 0;
    let match;

    while ((match = indexRegex.exec(source.sql))) {
      const name = match[2].toLowerCase();
      const tableName = match[3].toLowerCase();
      const method = (match[4] || 'btree').toLowerCase();
      const expression = normalizeWhitespace(match[5]);
      const predicate = normalizeWhitespace(match[6] || '');
      const definition = `${Boolean(match[1])}|${tableName}|${method}|${expression}|${predicate}`;

      assert(tables.has(tableName), `${name}: index references missing table ${tableName}`);
      assert(!indexes.has(name), `Duplicate index name ${name}`);
      assert(!definitions.has(definition), `Duplicate index definition on ${tableName}: ${expression}`);
      definitions.add(definition);

      const firstExpression = splitTopLevel(match[5])[0];
      const firstColumnMatch = firstExpression.match(/^([a-z_][a-z0-9_]*)\b/i);
      indexes.set(name, {
        firstColumn: firstColumnMatch ? firstColumnMatch[1].toLowerCase() : null,
        tableName,
      });
    }
  }

  return indexes;
}

function validateRoutinesAndTriggers(sqlSources, tables) {
  const combinedSql = sqlSources.map((source) => source.sql).join('\n');
  const functions = new Set();
  const functionRegex = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+([a-z_][a-z0-9_]*)\s*\(/gi;
  let match;

  while ((match = functionRegex.exec(combinedSql))) {
    const functionName = match[1].toLowerCase();
    functions.add(functionName);
  }

  const triggers = new Set();
  const triggerDefinitions = new Map();
  const triggerRegex = /CREATE\s+(CONSTRAINT\s+)?TRIGGER\s+([a-z_][a-z0-9_]*)\s+([^;]*);/gi;
  while ((match = triggerRegex.exec(combinedSql))) {
    const triggerName = match[2].toLowerCase();
    const definition = match[3];
    const tableMatch = definition.match(/\bON\s+([a-z_][a-z0-9_]*)\b/i);
    const functionMatch = definition.match(/\bEXECUTE\s+FUNCTION\s+([a-z_][a-z0-9_]*)\s*\(\s*\)/i);
    assert(tableMatch, `${triggerName}: trigger table is missing`);
    assert(functionMatch, `${triggerName}: trigger function is missing`);
    const tableName = tableMatch[1].toLowerCase();
    const functionName = functionMatch[1].toLowerCase();
    const triggerKey = `${tableName}.${triggerName}`;
    assert(!triggers.has(triggerKey), `Duplicate trigger ${triggerKey}`);
    assert(tables.has(tableName), `${triggerName}: trigger table does not exist: ${tableName}`);
    assert(functions.has(functionName), `${triggerName}: trigger function does not exist: ${functionName}`);
    triggers.add(triggerKey);
    triggerDefinitions.set(triggerKey, { constraint: Boolean(match[1]), definition, functionName });
  }

  for (const tableName of ['campaigns', 'campaign_categories', 'campaign_services']) {
    const triggerKey = `${tableName}.${tableName}_require_target`;
    const trigger = triggerDefinitions.get(triggerKey);
    assert(trigger?.constraint, `${triggerKey}: missing Campaign constraint trigger`);
    assert(
      /\bDEFERRABLE\s+INITIALLY\s+DEFERRED\b/i.test(trigger.definition),
      `${triggerKey}: Campaign target check must be deferred to transaction commit`,
    );
    assert(
      trigger.functionName === 'validate_campaign_has_target',
      `${triggerKey}: wrong Campaign target validation function`,
    );
  }

  for (const [tableName, table] of tables) {
    if (table.columns.has('updated_at')) {
      assert(
        triggers.has(`${tableName}.${tableName}_set_updated_at`),
        `${tableName}: updated_at column has no standard update trigger`,
      );
    }
  }

  return { functionCount: functions.size, triggerCount: triggers.size };
}

function validateForeignKeys(tables, indexes) {
  for (const [tableName, table] of tables) {
    for (const foreignKey of table.foreignKeys) {
      const target = tables.get(foreignKey.referencedTable);
      assert(target, `${foreignKey.constraintName}: missing referenced table ${foreignKey.referencedTable}`);
      assert(
        target.order <= foreignKey.order || foreignKey.referencedTable === tableName,
        `${foreignKey.constraintName}: referenced table is created after ${tableName}`,
      );
      assert(
        foreignKey.columns.length === foreignKey.referencedColumns.length,
        `${foreignKey.constraintName}: FK column count mismatch`,
      );

      foreignKey.columns.forEach((columnName, index) => {
        const sourceColumn = table.columns.get(columnName);
        const targetColumnName = foreignKey.referencedColumns[index];
        const targetColumn = target.columns.get(targetColumnName);
        assert(sourceColumn, `${foreignKey.constraintName}: missing source column ${tableName}.${columnName}`);
        assert(
          targetColumn,
          `${foreignKey.constraintName}: missing target column ${foreignKey.referencedTable}.${targetColumnName}`,
        );
        assert(
          sourceColumn.type === targetColumn.type,
          `${foreignKey.constraintName}: type mismatch ${sourceColumn.type} -> ${targetColumn.type}`,
        );
      });

      const firstColumn = foreignKey.columns[0];
      const coveredByConstraint = [table.primaryKey, ...table.uniques].some(
        (columns) => columns[0] === firstColumn,
      );
      const coveredByIndex = [...indexes.values()].some(
        (index) => index.tableName === tableName && index.firstColumn === firstColumn,
      );
      assert(
        coveredByConstraint || coveredByIndex,
        `${foreignKey.constraintName}: ${tableName}.${firstColumn} has no leading index`,
      );
    }
  }
}

function parseErd(erd) {
  const tables = new Map();
  const tableRegex = /^    ([A-Z_]+) \{\r?\n([\s\S]*?)^    \}/gm;
  let match;

  while ((match = tableRegex.exec(erd))) {
    const fields = match[2]
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split(/\s+/)[1]);
    tables.set(match[1].toLowerCase(), new Set(fields));
  }

  const relationships = new Set();
  const relationshipRegex = /^    ([A-Z_]+)\s+[|o}{.-]+--[|o}{.-]+\s+([A-Z_]+)\s+:/gm;
  while ((match = relationshipRegex.exec(erd))) {
    relationships.add([match[1].toLowerCase(), match[2].toLowerCase()].sort().join('|'));
  }

  return { relationships, tables };
}

function validateErd(tables) {
  const erd = parseErd(fs.readFileSync(erdPath, 'utf8'));
  assert(erd.tables.size === tables.size, `ERD has ${erd.tables.size} tables; SQL has ${tables.size}`);

  for (const [tableName, table] of tables) {
    const erdFields = erd.tables.get(tableName);
    assert(erdFields, `ERD is missing table ${tableName}`);
    const sqlFields = new Set(table.columns.keys());
    assert(
      erdFields.size === sqlFields.size,
      `ERD/SQL column count differs for ${tableName}: ${erdFields.size} vs ${sqlFields.size}`,
    );
    for (const columnName of sqlFields) {
      assert(erdFields.has(columnName), `ERD is missing ${tableName}.${columnName}`);
    }

    for (const foreignKey of table.foreignKeys) {
      const relationship = [tableName, foreignKey.referencedTable].sort().join('|');
      assert(
        erd.relationships.has(relationship),
        `ERD is missing relationship ${tableName} -> ${foreignKey.referencedTable}`,
      );
    }
  }
}

const allowedJsonbColumns = new Set([
  'notifications.metadata',
  'user_interactions.metadata',
  'recommendation_logs.context',
  'review_analyses.input_payload',
  'ai_conversations.task_state',
  'ai_messages.structured_content',
  'ai_messages.task_snapshot',
  'ai_messages.execution_metadata',
  'ai_tool_events.arguments',
  'ai_tool_events.result',
  // Pricing (028/029): confirmed declaration terms, event snapshots and
  // versioned registry configuration, each constrained to a JSON object.
  'pricing_declarations.details',
  'pricing_declaration_events.snapshot',
  'pricing_registry_versions.configuration',
  'pricing_registry_versions.analytics_policy',
]);

function validateJsonbColumns(tables) {
  for (const [tableName, table] of tables) {
    for (const [columnName, column] of table.columns) {
      if (column.type === 'JSONB') {
        assert(
          allowedJsonbColumns.has(`${tableName}.${columnName}`),
          `Unapproved JSONB column ${tableName}.${columnName}`,
        );
      }
    }
  }
}

function validateRequiredSchema(tables, combinedSql) {
  for (const tableName of requiredBusinessTables) {
    assert(tables.has(tableName), `Missing required business table ${tableName}`);
    const table = tables.get(tableName);
    for (const primaryKeyColumn of table.primaryKey) {
      assert(
        table.columns.get(primaryKeyColumn).type === 'UUID',
        `${tableName}.${primaryKeyColumn} business primary key must use UUID`,
      );
    }
  }
  assert(tables.has('schema_migrations'), 'Missing technical schema_migrations table');

  for (const [tableName, columnNames] of Object.entries(requiredColumns)) {
    const table = tables.get(tableName);
    for (const columnName of columnNames) {
      assert(table.columns.has(columnName), `Missing required column ${tableName}.${columnName}`);
    }
  }

  assert(tables.get('service_requests').columns.get('category_id').nullable, 'category_id must be nullable');
  assert(tables.get('services').columns.get('skills').type === 'TEXT[]', 'services.skills must use TEXT[]');
  assert(!tables.get('providers').columns.has('email'), 'providers must not duplicate user email');
  assert(!tables.get('providers').columns.has('phone'), 'providers must not duplicate user phone');
  assert(!tables.get('providers').columns.has('password_hash'), 'providers must not contain passwords');
  const providerOperationalStatus = tables
    .get('providers')
    .columns.get('operational_status');

  assert(
    providerOperationalStatus.type === 'VARCHAR(20)',
    'providers.operational_status must use VARCHAR(20)',
  );
  assert(
    !providerOperationalStatus.nullable,
    'providers.operational_status must be NOT NULL',
  );
  assert(
    /ADD\s+COLUMN\s+operational_status\s+VARCHAR\s*\(\s*20\s*\)\s+NOT\s+NULL\s+DEFAULT\s+'active'/i
      .test(combinedSql),
    "providers.operational_status must default to 'active'",
  );
  assert(
    /ADD\s+CONSTRAINT\s+providers_operational_status_check\s+CHECK\s*\(\s*operational_status\s+IN\s*\(\s*'active'\s*,\s*'suspended'\s*\)\s*\)/i
      .test(combinedSql),
    'providers.operational_status must allow only active and suspended',
  );
  assert(
    /UPDATE\s+providers\s+SET\s+operational_status\s*=\s*'suspended'\s+WHERE\s+verification_status\s*=\s*'suspended'\s*;/i
      .test(combinedSql),
    'Legacy verification-suspended Providers must remain operationally suspended',
  );
  assert(
    /CREATE\s+INDEX\s+idx_providers_operational_created\s+ON\s+providers\s*\(\s*operational_status\s*,\s*created_at\s+DESC\s*,\s*id\s+DESC\s*\)/i
      .test(combinedSql),
    'Missing Provider operating-status admin-list index',
  );
  assert(
    tables.get('auth_accounts').columns.get('password_hash').nullable,
    'auth_accounts.password_hash must be nullable for OAuth accounts',
  );
  assert(
    tables.get('auth_accounts').columns.get('provider_user_id').nullable,
    'auth_accounts.provider_user_id must be nullable for password accounts',
  );

  for (const table of tables.values()) {
    for (const [columnName, column] of table.columns) {
      if (columnName.endsWith('_minor')) {
        assert(column.type === 'BIGINT', `Money column must be BIGINT: ${columnName}`);
      }
    }
  }

  validateJsonbColumns(tables);

  assert(!/\b(?:FLOAT|REAL|DOUBLE\s+PRECISION)\b/i.test(combinedSql), 'Floating-point SQL type found');
  assert(!/\bVECTOR\s*\(/i.test(combinedSql), 'Vector column found in Week 3 SQL');
  assert(!/CREATE\s+INDEX[^;]*embedding/i.test(combinedSql), 'Embedding/vector index found');
  assert(/UNIQUE\s*\(user_id,\s*provider\)/i.test(combinedSql), 'Missing auth user/provider uniqueness');
  assert(/password_hash\s+LIKE\s+'\$argon2%'/i.test(combinedSql), 'Missing Argon2 hash constraint');
  assert(/idx_services_skills_gin/i.test(combinedSql), 'Missing services skills GIN index');
}

function validateSeeds(tables) {
  const seedFiles = getOrderedSqlFiles(seedDirectory).map(readSqlFile);
  assert(seedFiles.length === 1, `Expected one seed file, found ${seedFiles.length}`);
  const sql = seedFiles.map((file) => file.sql).join('\n');
  validateBalancedSql(sql, 'combined seeds');

  const insertRegex = /INSERT\s+INTO\s+([a-z_][a-z0-9_]*)\s*\(([^)]+)\)/gi;
  let insertMatch;
  let insertCount = 0;
  while ((insertMatch = insertRegex.exec(sql))) {
    insertCount += 1;
    const tableName = insertMatch[1].toLowerCase();
    const table = tables.get(tableName);
    assert(table, `Seed references missing table ${tableName}`);
    for (const columnName of insertMatch[2].split(',').map((item) => item.trim())) {
      assert(table.columns.has(columnName), `Seed references missing column ${tableName}.${columnName}`);
    }
  }
  assert(insertCount === 2, `Expected two seed INSERT statements, found ${insertCount}`);
  assert((sql.match(/ON\s+CONFLICT/gi) || []).length === 2, 'Both seed inserts must be repeatable');

  for (const role of ['customer', 'provider', 'admin']) {
    assert(sql.includes(`'${role}'`), `Seed is missing role ${role}`);
  }
  for (const category of [
    'Cleaning',
    'Electrician',
    'Plumbing',
    'Locksmith',
    'Air-conditioner Maintenance',
    'Home Appliance Repair',
  ]) {
    assert(sql.includes(`'${category}'`), `Seed is missing category ${category}`);
  }
}

function validatePackageScripts() {
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const expectedScripts = {
    'db:migrate': 'node database/scripts/migrate.js',
    'db:seed': 'node database/scripts/seed.js',
    'db:status': 'node database/scripts/status.js',
    'db:validate': 'node database/scripts/validate.js',
  };

  for (const [name, command] of Object.entries(expectedScripts)) {
    assert(packageJson.scripts[name] === command, `package.json script ${name} is incorrect`);
    const scriptPath = command.replace(/^node\s+/, '');
    assert(
      fs.existsSync(path.join(repositoryRoot, 'backend', scriptPath)),
      `package.json script target is missing: ${scriptPath}`,
    );
  }
}

function validateDatabaseArtifacts() {
  const migrationFiles = getOrderedSqlFiles(migrationDirectory).map(readSqlFile);
  assert(migrationFiles.length >= 7, `Expected seven migrations, found ${migrationFiles.length}`);

  // Numbers must be unique and increasing. Gaps are allowed because numbers
  // can be reserved for migrations that live on other branches.
  let previousNumber = 0;
  migrationFiles.forEach((file) => {
    const number = Number(file.filename.slice(0, 3));
    assert(number > previousNumber, `Migration number is duplicated or out of order at ${file.filename}`);
    previousNumber = number;
    validateBalancedSql(file.sql, file.filename);
  });

  const sqlSources = [
    { filename: 'migration runner bootstrap', order: 0, sql: `${createMigrationTableSql};` },
    ...migrationFiles.map((file, index) => ({ ...file, order: index + 1 })),
  ];
  const combinedSql = sqlSources.map((source) => source.sql).join('\n');
  const tables = extractTables(sqlSources);
  const indexes = extractIndexes(sqlSources, tables);
  const routines = validateRoutinesAndTriggers(sqlSources, tables);

  validateForeignKeys(tables, indexes);
  validateRequiredSchema(tables, combinedSql);
  validateErd(tables);
  validateSeeds(tables);
  validatePackageScripts();

  return {
    businessTableCount: tables.size - 1,
    foreignKeyCount: [...tables.values()].reduce((total, table) => total + table.foreignKeys.length, 0),
    functionCount: routines.functionCount,
    indexCount: indexes.size,
    migrationCount: migrationFiles.length,
    tableCount: tables.size,
    triggerCount: routines.triggerCount,
  };
}

if (require.main === module) {
  try {
    const result = validateDatabaseArtifacts();
    console.log('Database V1 static validation passed.');
    console.log(`  migrations: ${result.migrationCount}`);
    console.log(`  tables: ${result.tableCount} (${result.businessTableCount} business + 1 technical)`);
    console.log(`  foreign keys: ${result.foreignKeyCount}`);
    console.log(`  explicit indexes: ${result.indexCount}`);
    console.log(`  functions/triggers: ${result.functionCount}/${result.triggerCount}`);
    console.log('  ERD, seeds, FK types/order, constraints, indexes, and npm scripts: consistent');
  } catch (error) {
    console.error('Database V1 static validation failed:', error.message);
    process.exitCode = 1;
  }
}

module.exports = {
  extractIndexes,
  extractTables,
  validateDatabaseArtifacts,
  validateForeignKeys,
  validateJsonbColumns,
  validateRoutinesAndTriggers,
};
