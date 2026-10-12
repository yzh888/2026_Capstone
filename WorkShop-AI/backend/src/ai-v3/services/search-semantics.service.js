// A text predicate is model exploration, never an extra confirmed task constraint.
// Scope is derived from validated dispatch/event arguments, not model output.
function searchScope(args) {
  if (!args || !Object.hasOwn(args, 'query_text')
      || (args.query_text !== null && typeof args.query_text !== 'string')) {
    throw new Error('Validated search arguments required.');
  }
  return args.query_text === null ? 'base_confirmed_constraints' : 'exploratory_text_filter';
}
function searchSemantics(result, scope) {
  if (result.tool_name !== 'search_providers' || result.status === 'error'
      || !['base_confirmed_constraints', 'exploratory_text_filter'].includes(scope)) {
    throw new Error('Validated successful search and scope required.');
  }
  const complete = !result.data.has_more && !result.data.truncated;
  return {
    search_scope: scope,
    search_complete: complete,
    candidate_count: result.data.candidates.length,
    no_match_authority: scope === 'base_confirmed_constraints' && complete && result.data.candidates.length === 0,
  };
}
module.exports = { searchScope, searchSemantics };
