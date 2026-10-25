const { z } = require('zod');
const { taskFields } = require('./task-state.schema');
const AI_V3_DECISION_SCHEMA_VERSION = 'ai-v3-phase3-decision-v1';
// Closed task-only wording prevents arbitrary provider claims in public prose.
// The model selects the relevant question; it does not follow a fixed tool order.
const questionFields = Object.freeze({
  'What type of local service do you need?': ['category_ids'],
  'Is the leak coming from a tap or from the drain?': ['category_ids', 'problem_description'],
  'What part of the electrical installation needs attention?': ['category_ids', 'problem_description'],
  'What needs cleaning, and how large is the area?': ['category_ids', 'problem_description'],
  'Which city or district is this service needed in?': ['location_ref'],
  'Which city or district is the leaking sink in?': ['location_ref'],
  'Which of the locations you mentioned should I use?': ['location_ref'],
  'What would you like repaired or changed?': ['problem_description', 'category_ids'],
  'What budget range would you like to use?': ['budget_min_minor', 'budget_max_minor', 'currency'],
  'Which currency is your budget in?': ['currency'],
  'What date and time interval do you want to use?': ['starts_at', 'ends_at'],
  'Which timezone should I use for that interval?': ['timezone'],
  'How urgent is the work?': ['urgency'],
  'Are there any specific requirements for the work?': ['needs'],
  'What specific requirements do you have?': ['needs'],
  'Should I keep the current service objective and add details, or would you like to confirm a replacement in Search?': ['needs', 'problem_description'],
  'Do you want only verified providers?': ['verified_only'],
  'Is published schedule overlap a requirement?': ['require_schedule_overlap'],
  'Would you like to adjust your service requirements or location?': ['category_ids', 'location_ref', 'needs'],
});
const optionValues = ['Tap', 'Drain', 'Not sure', 'Low', 'Normal', 'High', 'Yes', 'No'];
const decisionSchema = z.object({
  status: z.enum(['clarification', 'out_of_scope', 'unavailable']),
  clarification: z.object({
    missing_fields: z.array(z.enum(taskFields)).min(1).max(3),
    question: z.enum(Object.keys(questionFields)),
    options: z.array(z.enum(optionValues)).max(4),
  }).strict().nullable(),
}).strict().superRefine((v, ctx) => {
  if ((v.status === 'clarification') !== (v.clarification !== null)) ctx.addIssue({ code: 'custom', message: 'Status/clarification mismatch.' });
  if (v.clarification && (new Set(v.clarification.missing_fields).size !== v.clarification.missing_fields.length
    || v.clarification.missing_fields.some(field => !questionFields[v.clarification.question].includes(field))
    || new Set(v.clarification.options).size !== v.clarification.options.length)) ctx.addIssue({ code: 'custom', message: 'Question/field mismatch.' });
});
function responsesSchema(schema) {
  const value = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' });
  function clean(node) {
    if (!node || typeof node !== 'object') return;
    delete node.$schema;
    // Responses supports pattern; UUID format is not in its supported format subset.
    if (node.format === 'uuid') delete node.format;
    // Zod omits required for an empty strict object; Responses expects it explicitly.
    if (node.type === 'object' && Object.keys(node.properties || {}).length === 0
      && node.required === undefined) node.required = [];
    if (node.type === 'object' && (node.additionalProperties !== false
      || node.required?.length !== Object.keys(node.properties).length)) throw new Error('Non-strict model object.');
    Object.values(node).forEach(item => Array.isArray(item) ? item.forEach(clean) : clean(item));
  }
  clean(value);
  if (schema === decisionSchema || value.properties?.recommendations) {
    // Zod refinements do not become JSON Schema. Encode the static question/field
    // relationship in supported nested anyOf branches; keep the server guard.
    const clarification = value.properties.clarification.anyOf.find(node => node.type === 'object');
    value.properties.clarification.anyOf = Object.entries(questionFields).map(([question, fields]) => {
      const branch = structuredClone(clarification);
      branch.properties.question.enum = [question];
      branch.properties.missing_fields.items.enum = [...fields];
      return branch;
    }).concat({ type: 'null' });
  }
  return value;
}
module.exports = { decisionSchema, responsesSchema, questionFields, AI_V3_DECISION_SCHEMA_VERSION };
