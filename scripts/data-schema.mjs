// Describe observed JSON field shapes without retaining upstream content.
export function describeSchema(value) {
  const fields = new Map();
  function visit(item, path, depth) {
    const type = item === null ? "null" : Array.isArray(item) ? "array" : typeof item;
    if (!fields.has(path)) fields.set(path, new Set());
    fields.get(path).add(type);
    if (depth >= 10 || item === null) return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child, path + "[]", depth + 1);
    } else if (type === "object") {
      for (const [key, child] of Object.entries(item))
        visit(child, path + "." + (/^\d+$/.test(key) ? "*" : key), depth + 1);
    }
  }
  visit(value, "$", 0);
  return Object.fromEntries([...fields].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([path, types]) => [path, [...types].sort()]));
}

export function compareSchemas(before, after) {
  const added = Object.keys(after).filter((key) => !(key in before));
  const removed = Object.keys(before).filter((key) => !(key in after));
  const changed = Object.keys(after).filter((key) => key in before &&
    JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  return { added, removed, changed };
}
