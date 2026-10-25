import { en, tr } from '../index';

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') result[path] = value;
    else Object.assign(result, flatten(value, path));
  }
  return result;
}

function placeholders(text: string) {
  return [...text.matchAll(/{{\s*([\w.]+)\s*}}/g)].map((match) => match[1]).sort();
}

const english = flatten(en as unknown as Tree);
const turkish = flatten(tr as unknown as Tree);

it('has the same keys in English and Turkish', () => {
  expect(Object.keys(turkish).sort()).toEqual(Object.keys(english).sort());
});

it('uses the same placeholders in both languages', () => {
  const mismatches = Object.keys(english).filter(
    (key) => key in turkish && placeholders(english[key]).join() !== placeholders(turkish[key]).join(),
  );
  expect(mismatches).toEqual([]);
});

it('has no empty translations', () => {
  const empty = Object.entries({ ...english, ...turkish }).filter(([, value]) => !value.trim());
  expect(empty).toEqual([]);
});
