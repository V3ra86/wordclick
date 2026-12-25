const cardExamples = (() => {
  const limit = 4;
  const pinLimit = 3;
  const isFixed = (record, id) => id === record.mainExampleId || Boolean(record.pinnedExampleIds?.includes(id));
  function snapshot(record, id) {
    return {
      id, context: record.context, targetStart: record.targetStart ?? null,
      ...(record.targetOffsets ? { targetOffsets: record.targetOffsets } : {}),
      videoId: record.videoId || '', title: record.title || '', time: record.time || 0,
      clipStart: record.clipStart, clipEnd: record.clipEnd,
      url: record.webExample?.context === record.context && !record.videoId ? record.webExample?.url || '' : '',
      sentence: record.sentence || '', meaning: record.meaning || ''
    };
  }

  function list(record) {
    if (!record) return [];
    if (Array.isArray(record.examples)) return record.examples;
    const examples = record.context ? [snapshot(record, 'legacy-main')] : [];
    const web = record.webExample;
    if (web?.context) {
      const first = examples[0];
      if (!first || !duplicate(first, web, record.term)) examples.push({ ...web, id: 'legacy-web', videoId: '', sentence: '', meaning: '' });
      else if (!first.videoId && !first.url) first.url = web.url;
    }
    return examples;
  }

  function main(record, examples = list(record)) {
    const pins = record.pinnedExampleIds || [];
    return examples.find(item => item.id === record.mainExampleId) ||
      examples.find(item => !pins.includes(item.id)) || examples[0];
  }

  function forReview(record) {
    const examples = list(record);
    const selected = main(record, examples);
    if (!selected) return examples;
    const primary = record.context === selected.context ? { ...selected, ...snapshot(record, selected.id) } : selected;
    return [primary, ...examples.filter(item => item !== selected)];
  }

  function normalize(text) {
    return dictionary.normalize(text).replace(/[.!?…]+$/, '').trimEnd();
  }

  function sentenceKey(item, term) {
    return normalize(reviewTarget.focus(item.context, term, item.targetStart, item.targetOffsets)?.sentence || item.context);
  }

  function duplicate(a, b, term) {
    return sentenceKey(a, term) === sentenceKey(b, term);
  }

  function apply(record, examples, pin = record.mainExampleId) {
    if (pin && examples.some(item => item.id === pin)) record.mainExampleId = pin;
    else delete record.mainExampleId;
    const selected = main(record, examples);
    const pins = [...new Set(record.pinnedExampleIds || [])]
      .filter(id => id !== selected?.id && examples.some(item => item.id === id)).slice(0, pinLimit);
    const retained = new Set(pins);
    if (selected) retained.add(selected.id);
    const recent = examples.filter(item => !retained.has(item.id)).slice(0, limit - retained.size);
    for (const item of recent) retained.add(item.id);
    record.examples = examples.filter(item => retained.has(item.id));
    if (pins.length) record.pinnedExampleIds = pins;
    else delete record.pinnedExampleIds;
    if (!selected) return;
    const { context, targetStart, videoId, title, time, clipStart, clipEnd, sentence, meaning, url } = selected;
    Object.assign(record, { context, targetStart, videoId: videoId || '', title: title || '', time: time || 0,
      clipStart: clipStart ?? null, clipEnd: clipEnd ?? null, sentence: sentence || '', meaning: meaning || '' });
    if (selected.targetOffsets) record.targetOffsets = selected.targetOffsets;
    else delete record.targetOffsets;
    if (url) record.webExample = { url, context, targetStart };
    else delete record.webExample;
  }

  function source(item) {
    if (/^[\w-]{11}$/.test(item?.videoId || '')) {
      const url = new URL('https://www.youtube.com/watch');
      url.search = new URLSearchParams({ v: item.videoId, t: `${Math.floor(item.clipStart ?? item.time ?? 0)}s` });
      const seconds = Math.floor(item.time || 0);
      return { url: url.href, label: `YouTube · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` };
    }
    const url = dictionary.pageUrl(item?.url);
    return url ? { url, label: '网页' } : { url: '', label: '手动添加' };
  }

  return { limit, pinLimit, list, main, forReview, snapshot, duplicate, isFixed, apply, source };
})();
