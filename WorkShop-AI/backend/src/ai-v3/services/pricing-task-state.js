'use strict';
const {taskStateSchema} = require('../schemas/task-state.schema');

// Equality only, never a hash/serialization domain. Compare raw JSON values so
// schema defaults/trimming cannot make different persisted states look equal.
// Fractional numbers are permitted only where the typed Task State allows them.
function sameData(a, b) {
  if (typeof a !== typeof b) return false;
  if (typeof a === 'number') return Number.isFinite(a) && Object.is(a, b);
  if (a === null || b === null || typeof a === 'string' || typeof a === 'boolean') return a === b;
  if (typeof a !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const plain = value => {
    const proto = Object.getPrototypeOf(value);
    return proto === null || Object.getPrototypeOf(proto) === null;
  };
  if (!Array.isArray(a) && (!plain(a) || !plain(b))) return false;
  if (Object.getOwnPropertySymbols(a).length || Object.getOwnPropertySymbols(b).length) return false;
  const ak = Object.keys(a), bk = Object.keys(b);
  if (ak.length !== bk.length || Array.isArray(a) && (a.length !== b.length || ak.length !== a.length)) return false;
  return ak.every(key => {
    const ad = Object.getOwnPropertyDescriptor(a, key), bd = Object.getOwnPropertyDescriptor(b, key);
    return ad && bd && Object.hasOwn(ad, 'value') && Object.hasOwn(bd, 'value') && sameData(ad.value, bd.value);
  });
}
function sameTaskState(a, b) {
  if (!sameData(a, b)) return false;
  taskStateSchema.parse(a);
  taskStateSchema.parse(b);
  return true;
}
module.exports = {sameTaskState};
