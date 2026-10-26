const { objectiveChangeSchema } = require('../schemas/api.schemas');
const { AppError } = require('../../utils/app-error');

// This operation belongs to the authenticated user's immutable request context.
// Exact text alone, model labels and historical context grant no edit permission.
function validateObjectiveChange(change, state, text) {
  if (change === undefined) return null;
  const parsed = objectiveChangeSchema.safeParse(change);
  const objective = state.needs.find(need => need.id === 'basic_service');
  if (!parsed.success || !objective || objective.importance !== 'preference'
    || parsed.data.need_id !== objective.id || !text.includes(parsed.data.description)) {
    throw new AppError(400, 'INVALID_AI_INPUT', 'Confirm the current service objective and exact replacement wording.');
  }
  return parsed.data;
}

function currentObjectiveChange(ctx) {
  if (ctx.turn.id !== ctx.scope.turn_id || ctx.turn.role !== 'user') return null;
  return validateObjectiveChange(ctx.turn.structured_content?.context?.objective_change, ctx.state, ctx.turn.body);
}

module.exports = { validateObjectiveChange, currentObjectiveChange };
