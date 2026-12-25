const fs = require('node:fs/promises');
const path = require('node:path');

async function createStore(filename, onChanged) {
  let records = {};
  if (filename) {
    try {
      records = JSON.parse(await fs.readFile(filename, 'utf8'));
      if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error('Invalid wordbook');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  let writes = Promise.resolve();

  function update(values, removals = []) {
    const result = writes.then(async () => {
      const next = { ...records, ...structuredClone(values) };
      for (const key of removals) delete next[key];
      const changes = Object.fromEntries([...new Set([...Object.keys(values), ...removals])]
        .map(key => [key, { oldValue: records[key], newValue: next[key] }]));
      if (filename) {
        await fs.mkdir(path.dirname(filename), { recursive: true });
        const temporary = filename + '.tmp';
        await fs.writeFile(temporary, JSON.stringify(next), 'utf8');
        await fs.rename(temporary, filename);
      }
      records = next;
      if (Object.keys(changes).length) onChanged(structuredClone(changes));
    });
    writes = result.catch(() => {});
    return result;
  }

  return {
    async get(keys) {
      if (keys == null) return structuredClone(records);
      const selected = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
      const defaults = typeof keys === 'object' && !Array.isArray(keys) ? keys : {};
      return structuredClone({ ...defaults, ...Object.fromEntries(selected.filter(key => Object.hasOwn(records, key)).map(key => [key, records[key]])) });
    },
    async getKeys() { return Object.keys(records); },
    set: values => update(values),
    remove: keys => update({}, [].concat(keys)),
    setAccessLevel: async () => {}
  };
}

module.exports = { createStore };
