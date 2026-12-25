const wordbookBackup = (() => {
  const format = 'subtitle-wordbook';
  const maxCards = 10000;
  const maxBytes = 10 * 1024 * 1024;
  const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const number = (value, max = Number.MAX_SAFE_INTEGER) => Number.isFinite(value) && value >= 0 ? Math.min(value, max) : 0;
  const isoDate = (value, fallback) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : fallback;
  const normalize = value => dictionary.normalize(value || '');

  function source(raw, term) {
    const context = text(raw.context, 800);
    const target = reviewTarget.resolve(context, term, raw.targetStart, raw.targetOffsets);
    const videoId = /^[\w-]{11}$/.test(raw.videoId || '') ? raw.videoId : '';
    const time = videoId ? number(raw.time, 86400000) : 0;
    const clipStart = videoId && Number.isFinite(raw.clipStart) && raw.clipStart >= 0 && raw.clipStart <= time + 0.99 ? raw.clipStart : null;
    const clipEnd = videoId && Number.isFinite(raw.clipEnd) && raw.clipEnd > (clipStart ?? Math.max(0, time - 3)) &&
      raw.clipEnd - (clipStart ?? Math.max(0, time - 3)) <= 20 ? raw.clipEnd : null;
    return {
      context, targetStart: target?.start ?? null,
      ...(target?.parts ? { targetOffsets: target.parts.map(part => part.start) } : {}),
      videoId, time, clipStart, clipEnd, title: text(raw.title, 200),
      sentence: text(raw.sentence, 800), meaning: text(raw.meaning, 250),
      url: !videoId && target ? dictionary.pageUrl(raw.url) : ''
    };
  }

  function card(raw, cleanSenses, now) {
    const term = dictionary.queryTerm(raw?.term);
    if (!term) return;
    const data = source({ ...raw, url: raw.webExample?.context === raw.context ? raw.webExample?.url : '' }, term);
    const { url, ...main } = data;
    const record = {
      ...main, term, senses: cleanSenses(raw.senses, term),
      senseMatch: ['context', 'uncertain', 'manual', 'common'].includes(raw.senseMatch) ? raw.senseMatch : '',
      myMeaning: text(raw.myMeaning, 1000), example: text(raw.example, 500),
      firstSeen: isoDate(raw.firstSeen, now), lastSeen: isoDate(raw.lastSeen, now), count: Math.floor(number(raw.count)),
      status: raw.status === '已会' ? '已会' : '不会', listeningHard: raw.listeningHard === true,
      reviewAt: number(raw.reviewAt, 8640000000000000), reviewLevel: Math.floor(number(raw.reviewLevel, 4))
    };
    if (raw.comparison) {
      const [linked] = cleanSenses([raw.comparison.sense], term);
      if (linked) {
        record.comparison = { primary: raw.comparison.primary, sense: linked };
        if (!dictionary.comparison(record)) delete record.comparison;
      }
    }
    if (url) record.webExample = { url, context: record.context, targetStart: record.targetStart };
    else if (raw.webExample) {
      const web = source(raw.webExample, term);
      if (web.url) record.webExample = { url: web.url, context: web.context, targetStart: web.targetStart };
    }
    const seen = new Set();
    const inputExamples = Array.isArray(raw.examples) ? raw.examples : cardExamples.list(record);
    const examples = inputExamples.slice(0, cardExamples.limit + 12).flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const id = text(item.id, 64) || `import-${seen.size}`;
      if (seen.has(id)) return [];
      seen.add(id);
      const example = { id, ...source(item, term) };
      return example.context ? [example] : [];
    });
    if (examples.length) {
      record.pinnedExampleIds = Array.isArray(raw.pinnedExampleIds) ? raw.pinnedExampleIds.filter(id => seen.has(id)) : [];
      cardExamples.apply(record, examples, raw.mainExampleId);
    }
    return record;
  }

  function lookupCounts(storage) {
    const result = {};
    for (const [key, record] of Object.entries(storage)) {
      if (!key.startsWith('lookups:') || !dictionary.queryTerm(key.slice(8)) || !record?.counts) continue;
      const counts = Object.fromEntries(Object.entries(record.counts).filter(([id, count]) =>
        /^[^|]{0,40}\|.{1,900}$/s.test(id) && Number.isSafeInteger(count) && count > 0));
      if (Object.keys(counts).length) result[dictionary.lookupKey(key.slice(8))] = { counts };
    }
    return result;
  }

  function exportData(storage) {
    const cards = Object.entries(storage).filter(([key, record]) => key.startsWith('unknown:') && record)
      .map(([, { revision, ...record }]) => record);
    return { format, version: 1, createdAt: new Date().toISOString(), cards, lookups: lookupCounts(storage) };
  }

  function sameCard(saved, record) {
    const sense = dictionary.senseId(record.senses[0]);
    const previous = dictionary.senseId(saved.senses?.[0]);
    return sense ? sense === previous : !previous &&
      normalize(saved.myMeaning || saved.meaning) === normalize(record.myMeaning || record.meaning) && reviewTarget.same(saved, record);
  }

  async function plan(input, storage, replace, cleanSenses) {
    if (typeof input !== 'string' || new TextEncoder().encode(input).length > maxBytes) throw new Error('备份文件过大。');
    let data;
    try { data = JSON.parse(input); } catch { throw new Error('无法读取 JSON 备份。'); }
    const rows = Array.isArray(data) ? data : data?.format === format && data.version === 1 ? data.cards : null;
    if (!Array.isArray(rows) || rows.length > maxCards) throw new Error('请选择字幕点词导出的备份文件。');
    const byTerm = new Map();
    for (const [key, record] of Object.entries(storage)) {
      if (!key.startsWith('unknown:') || !record?.term) continue;
      const term = normalize(record.term);
      if (!byTerm.has(term)) byTerm.set(term, []);
      byTerm.get(term).push({ key, record });
    }
    const now = new Date().toISOString();
    const records = rows.map(raw => card(raw, cleanSenses, now)).filter(Boolean);
    const summary = { added: 0, duplicates: 0, replaced: 0, invalid: rows.length - records.length, repeated: 0, lookupWords: 0,
      linkedDuplicates: 0, skippedComparisons: 0, conflicts: [] };
    const changes = [];
    const affected = [];
    const fileSenses = new Map();
    const pending = records.map(record => {
      const term = normalize(record.term);
      if (!byTerm.has(term)) byTerm.set(term, []);
      const group = byTerm.get(term);
      if (!fileSenses.has(term)) fileSenses.set(term, new Set());
      const sense = dictionary.senseId(record.senses[0]);
      if (sense) fileSenses.get(term).add(sense);
      return { record, group, term, sense, current: group.find(item => sameCard(item.record, record)) };
    });
    // Plan replacements before checking links on new cards. File order then cannot hide a standalone card.
    const ordered = replace ? [...pending.filter(item => item.current), ...pending.filter(item => !item.current)] : pending;
    for (const { record, group, term, sense, current } of ordered) {
      const existing = current || group.find(item => sameCard(item.record, record));
      const sourceSense = dictionary.senseSourceId(record.senses[0]);
      const linked = !existing && sourceSense && group.find(item => dictionary.senseSourceId(dictionary.comparison(item.record)) === sourceSense);
      const conflict = existing || linked;
      if (conflict) {
        if (!conflict.key || (existing && existing.imported)) { summary.repeated++; continue; }
        if (existing) existing.imported = true;
        summary.duplicates++;
        if (summary.conflicts.length < 12) summary.conflicts.push({ term: record.term, sense: record.senses[0]?.zh || record.senses[0]?.text || record.myMeaning || record.meaning });
        affected.push([conflict.key, storage[conflict.key]]);
        if (linked) { summary.linkedDuplicates++; continue; }
        if (!replace) continue;
      }

      const comparison = dictionary.comparison(record);
      if (comparison) {
        const otherSense = dictionary.senseId(comparison);
        const otherSource = dictionary.senseSourceId(comparison);
        const taken = group.find(item => item !== existing && (dictionary.senseId(item.record.senses?.[0]) === otherSense ||
          dictionary.senseSourceId(dictionary.comparison(item.record)) === otherSource));
        if (taken || (otherSense !== sense && fileSenses.get(term).has(otherSense))) {
          delete record.comparison;
          summary.skippedComparisons++;
          if (taken?.key) affected.push([taken.key, storage[taken.key]]);
        }
      }
      if (existing) {
        changes.push({ key: existing.key, record });
        existing.record = record;
        summary.replaced++;
      } else {
        summary.added++;
        group.push({ record });
        changes.push({ record });
      }
    }
    const stats = {};
    for (const [key, { counts }] of Object.entries(lookupCounts(data?.lookups || {}))) {
      const existing = storage[key] || { counts: {}, recent: {} };
      const merged = { ...existing.counts };
      for (const [sense, count] of Object.entries(counts)) merged[sense] = Math.max(merged[sense] || 0, count);
      if (Object.entries(merged).some(([sense, count]) => count !== existing.counts[sense])) {
        stats[key] = { ...existing, counts: merged };
        affected.push([key, existing]);
      }
    }
    summary.lookupWords = Object.keys(stats).length;
    const bytes = new TextEncoder().encode(JSON.stringify({ input, replace, affected, summary }));
    const token = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    return { summary, changes, stats, token };
  }

  return { exportData, plan };
})();
