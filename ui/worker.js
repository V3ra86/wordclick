importScripts('dictionary.js', 'youdao-dictionary.js', 'review-target.js', 'web-selection.js', 'card-examples.js', 'wordbook-backup.js');

const prefix = 'unknown:';
const reviewDays = [1, 3, 7, 14, 30];
const lookupMenu = 'lookup-selection';
const lookupPage = 'lookup.html';
const quickOrigins = ['http://*/*', 'https://*/*'];
const quickScript = 'subtitle-wordbook-quick-lookup';
const historyKey = 'lookupHistory';
const historyClearedKey = 'lookupHistoryClearedAt';
let writes = Promise.resolve();
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    if (chrome.runtime.lastError) return;
    chrome.contextMenus.create({ id: lookupMenu, title: '用字幕点词查询', contexts: ['selection'] });
  });
  write(trimExistingExamples).catch(() => {});
  write(syncQuickLookup).catch(() => {});
});

chrome.runtime.onStartup?.addListener(() => { write(syncQuickLookup).catch(() => {}); });
chrome.permissions?.onRemoved?.addListener(() => { write(syncQuickLookup).catch(() => {}); });

chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== 'local') return;
  const values = {};
  for (const key of ['appearance', 'fontScale']) {
    if (changes[key]) values[key] = changes[key].newValue ?? null;
  }
  if (changes.quickLookup) values.quickLookup = changes.quickLookup.newValue === true;
  if (!Object.keys(values).length) return;
  chrome.tabs.query({}).then(tabs => Promise.allSettled(tabs.filter(tab => Number.isInteger(tab.id))
    .map(tab => chrome.tabs.sendMessage(tab.id, { type: 'appearance-changed', values })))).catch(() => {});
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const windowId = tab?.windowId;
  if (info.menuItemId !== lookupMenu || !Number.isInteger(windowId) || windowId < 0) return;
  const key = `lookup:${windowId}`;
  const term = dictionary.queryTerm(info.selectionText);
  const sourceUrl = dictionary.pageUrl(info.frameUrl || info.pageUrl);
  const canRead = term && !info.editable && Number.isInteger(tab.id) && chrome.scripting && sourceUrl;
  const query = { id: crypto.randomUUID(), term, startedAt: Date.now(),
    contextState: info.editable ? 'editable' : canRead ? 'pending' : 'unavailable' };
  const stored = write(() => chrome.storage.session.set({ [key]: query }));
  if (canRead) {
    chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [info.frameId || 0] }, func: readWebSelection })
      .then(([frame]) => dictionary.pageUrl(frame?.result?.url) === sourceUrl ? pageExample(frame.result, term) : null)
      .catch(() => null)
      .then(example => write(async () => {
        const current = (await chrome.storage.session.get(key))[key];
        if (current?.id === query.id) {
          await chrome.storage.session.set({ [key]: { ...query, contextState: example ? 'ready' : 'unavailable',
            ...(example ? { example } : {}) } });
        }
      })).catch(() => {});
  }
  const openTab = () => stored.then(() => write(() => openLookupTab(windowId)));
  // The browser requires this call to run directly inside the menu click.
  const opened = chrome.sidePanel?.open ? chrome.sidePanel.open({ windowId }).catch(openTab) : openTab();
  Promise.all([stored, opened]).catch(() => {});
});

async function openLookupTab(windowId) {
  const url = chrome.runtime.getURL(lookupPage);
  const tabs = await chrome.tabs.query({ windowId }).catch(() => []);
  const current = tabs.find(tab => tab.url === url || tab.pendingUrl === url);
  if (current) {
    try { return await chrome.tabs.update(current.id, { active: true }); } catch {}
  }
  return chrome.tabs.create({ windowId, url });
}

chrome.windows.onRemoved.addListener(windowId => {
  write(() => chrome.storage.session.remove(`lookup:${windowId}`)).catch(() => {});
});

function write(task) {
  const result = writes.then(task);
  writes = result.catch(() => {});
  return result;
}

function clean(text, limit) {
  return typeof text === 'string' ? text.trim().slice(0, limit) : '';
}

async function syncQuickLookup(enabled) {
  if (!chrome.scripting?.getRegisteredContentScripts) return false;
  const saved = (await chrome.storage.local.get('quickLookup')).quickLookup === true;
  const allowed = (enabled ?? saved) && await chrome.permissions.contains({ origins: quickOrigins });
  if (!allowed && saved) await chrome.storage.local.set({ quickLookup: false });
  const registered = (await chrome.scripting.getRegisteredContentScripts({ ids: [quickScript] })).length > 0;
  if (allowed && !registered) {
    await chrome.scripting.registerContentScripts([{
      id: quickScript, matches: quickOrigins, excludeMatches: ['*://*.youtube.com/*', '*://chromewebstore.google.com/*'],
      js: ['theme.js', 'dictionary.js', 'review-target.js', 'lookup-card.js', 'web-selection.js', 'quick-lookup.js'],
      runAt: 'document_idle'
    }]);
  } else if (!allowed) {
    try {
      if (registered) await chrome.scripting.unregisterContentScripts({ ids: [quickScript] });
    } finally {
      if (enabled === false) await chrome.permissions.remove({ origins: quickOrigins }).catch(() => {});
    }
  }
  if (allowed && !saved) await chrome.storage.local.set({ quickLookup: true });
  return Boolean(allowed);
}

async function restoreBackup({ input, replace, token }, commit) {
  const storage = await chrome.storage.local.get(null);
  const plan = await wordbookBackup.plan(input, storage, replace === true, cleanSenses);
  if (!commit) return { ...plan.summary, token: plan.token };
  if (token !== plan.token) throw new Error('生词本已有更新，请重新预览后导入。');
  const output = { ...plan.stats };
  for (const { key, record } of plan.changes) {
    const base = wordKey(record.term);
    const target = key || (!storage[base] && !output[base] ? base : `${base}|${crypto.randomUUID()}`);
    output[target] = { ...record, revision: crypto.randomUUID() };
  }
  if (Object.keys(output).length) await chrome.storage.local.set(output);
  return plan.summary;
}

async function trimExistingExamples() {
  const keys = (await chrome.storage.local.getKeys()).filter(key => key.startsWith(prefix));
  const all = keys.length ? await chrome.storage.local.get(keys) : {};
  const changed = {};
  for (const [key, record] of Object.entries(all)) {
    if (record?.examples?.length > cardExamples.limit) {
      cardExamples.apply(record, record.examples);
      changed[key] = record;
    }
  }
  if (Object.keys(changed).length) await chrome.storage.local.set(changed);
}

function pageExample(raw, term) {
  if (!raw || dictionary.normalize(dictionary.queryTerm(raw.selected)) !== dictionary.normalize(term)) return null;
  const url = dictionary.pageUrl(raw.url);
  if (!url) return null;
  const space = value => value.replace(/\s+/g, ' ').trimStart();
  const before = typeof raw.before === 'string' ? raw.before.slice(-1000) : '';
  const after = typeof raw.after === 'string' ? raw.after.slice(0, 1000) : '';
  const through = before + raw.selected;
  const context = space(through + after).trimEnd();
  const start = space(before).length;
  const end = space(through).length;
  const selected = reviewTarget.matches(context, term).filter(range => range.start >= start && range.end <= end);
  if (selected.length !== 1) return null;
  const focus = reviewTarget.focus(context, term, selected[0].start);
  if (!focus?.cloze || focus.sentence.length > 800) return null;
  return { context: focus.sentence, targetStart: focus.before.length, url };
}

function safeWebExample(example, term) {
  const url = dictionary.pageUrl(example?.url);
  const context = clean(example?.context, 800);
  const focus = reviewTarget.focus(context, term, example?.targetStart);
  if (!url || !focus?.cloze || focus.sentence !== context || focus.before.length !== example.targetStart) return null;
  return { context, targetStart: focus.before.length, url };
}

function webCapture(capture, pageUrl) {
  const term = dictionary.queryTerm(capture?.term);
  const input = capture?.webExample;
  const webExample = term && safeWebExample(pageUrl && input ? { ...input, url: pageUrl } : input, term);
  const source = capture?.desktopExample;
  const text = term && source && clean(source.context, 800);
  const focus = text && reviewTarget.focus(text, term, source.targetStart);
  const desktopExample = focus?.word && focus.sentence === text && focus.before.length === source.targetStart ?
    { context: text, targetStart: source.targetStart } : undefined;
  const example = webExample || desktopExample;
  return { term, context: example?.context || '', targetStart: example?.targetStart,
    videoId: '', standalone: true, webExample, desktopExample };
}

async function recordLookupHistory({ queryId, startedAt, capture, senses, match, state }) {
  const term = dictionary.queryTerm(capture?.term);
  if (!term || !/^[\da-f-]{36}$/i.test(queryId || '')) return false;
  const data = await chrome.storage.local.get([historyKey, historyClearedKey]);
  if (Number.isFinite(startedAt) && startedAt <= (data[historyClearedKey] || 0)) return false;
  const history = data[historyKey] || [];
  const previous = history.find(row => row.id === queryId);
  const videoId = /^[\w-]{11}$/.test(capture.videoId || '') ? capture.videoId : '';
  let source = webCapture(capture);
  if (videoId) {
    const context = clean(capture.context, 800);
    const target = reviewTarget.resolve(context, term, capture.targetStart, capture.targetOffsets);
    const time = Number.isFinite(capture.time) ? Math.max(0, capture.time) : 0;
    source = { term, context, videoId, time, title: clean(capture.title, 200), targetStart: target?.start,
      ...(target?.parts ? { targetOffsets: target.parts.map(part => part.start) } : {}), ...clipFor(capture, time) };
  }
  const incoming = cleanSenses(senses, term);
  const row = { id: queryId, at: previous?.at || new Date().toISOString(), capture: source,
    senses: fillSavedTranslations(incoming, previous?.senses), match: senseMatch(match),
    state: ['found', 'missing', 'unavailable', 'quota'].includes(state) ? state : '' };
  const next = [...history.filter(item => item.id !== queryId), row].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  await chrome.storage.local.set({ [historyKey]: next });
  return true;
}

async function saveHistory(id) {
  const history = (await chrome.storage.local.get(historyKey))[historyKey] || [];
  const row = history.find(item => item.id === id);
  if (!row) throw new Error('这条查询已经不在历史记录中。');
  const existing = matchingCard(await wordCards(row.capture.term), row.capture, row.senses);
  if (existing) return { key: existing[0], existing: true };
  return save({ ...row.capture, senses: row.senses, match: row.match });
}

async function clearHistory() {
  await chrome.storage.local.set({ [historyClearedKey]: Date.now() });
  await chrome.storage.local.remove(historyKey);
}

async function lookupStat({ term, sense, queryId, reassign }) {
  term = dictionary.queryTerm(term);
  const text = clean(sense?.text, 900);
  if (!term || !text || !/^[\da-f-]{36}$/i.test(queryId || '')) return null;
  const key = dictionary.lookupKey(term);
  const id = dictionary.senseId({ part: clean(sense.part, 40), text });
  const data = (await chrome.storage.local.get(key))[key] || { counts: {}, recent: {} };
  const previous = data.recent[queryId];
  if (!previous || (previous !== id && reassign === true)) {
    if (previous && --data.counts[previous] <= 0) delete data.counts[previous];
    data.counts[id] = (data.counts[id] || 0) + 1;
    data.recent[queryId] = id;
    const recent = Object.keys(data.recent);
    if (recent.length > 128) delete data.recent[recent[0]];
    await chrome.storage.local.set({ [key]: data });
  }
  return data.counts[id] || 0;
}

function wordKey(term) {
  return prefix + dictionary.normalize(clean(term, 90));
}

async function wordCards(term) {
  const base = wordKey(term);
  const keys = (await chrome.storage.local.getKeys()).filter(key => key === base || key.startsWith(`${base}|`));
  if (!keys.length) return [];
  return Object.entries(await chrome.storage.local.get(keys)).filter(([, record]) => record);
}

function matchingExample(record, capture) {
  return cardExamples.list(record).find(item => reviewTarget.same({ ...item, term: record.term }, capture));
}

function matchingCard(cards, capture, senses) {
  const sense = dictionary.senseId(senses?.[0]);
  const sameSense = sense && cards.find(([, record]) => dictionary.senseId(record.senses?.[0]) === sense);
  if (sameSense) return sameSense;
  const sourceSense = dictionary.senseSourceId(senses?.[0]);
  const linked = sourceSense && cards.find(([, record]) => dictionary.senseSourceId(dictionary.comparison(record)) === sourceSense);
  if (linked) return linked;
  const contexts = cards.filter(([, record]) => (!sense || !record.senses?.length) &&
    (reviewTarget.same(record, capture) || matchingExample(record, capture)));
  if (contexts.length === 1) return contexts[0];
  if (!sense && cards.length === 1 && !cards[0][1].senses?.length) return cards[0];
}

async function findWord(capture) {
  const cards = await wordCards(capture.term);
  const relevant = typeof capture.context === 'string' ? cards.filter(([, record]) =>
    reviewTarget.same(record, capture) || matchingExample(record, capture)) : (cards.length === 1 ? cards : []);
  const [, saved] = relevant.sort(([, a], [, b]) => b.lastSeen.localeCompare(a.lastSeen))[0] || [];
  if (!saved) return null;
  const { term, senses, senseMatch } = saved;
  const { context, targetStart, targetOffsets } = matchingExample(saved, capture) || saved;
  return { term, context, targetStart, targetOffsets, senses, senseMatch };
}

function clipFor(input, time) {
  const start = Number.isFinite(input.clipStart) ? Math.max(0, Math.min(time, input.clipStart)) : Math.max(0, time - 3);
  const end = Number.isFinite(input.clipEnd) && input.clipEnd > start && input.clipEnd - start <= 20 ? input.clipEnd : null;
  return { clipStart: start, clipEnd: end };
}

async function save(input) {
  const term = clean(input.term, 90).replace(/\s+/g, ' ');
  const videoId = clean(input.videoId, 30);
  const context = clean(input.context, 800);
  const webExample = !videoId && safeWebExample(input.webExample, term);
  const standalone = input.standalone === true && !videoId && (!context || webExample || webCapture(input).desktopExample);
  if (!/^[a-zA-Z][a-zA-Z0-9 ’'–-]*$/.test(term) || (!standalone && !/^[\w-]{11}$/.test(videoId))) {
    throw new Error('请选择英文单词或短语。');
  }
  const base = wordKey(term);
  const cards = await wordCards(term);
  const now = new Date().toISOString();
  const target = reviewTarget.resolve(context, term, input.targetStart, videoId ? input.targetOffsets : undefined);
  const targetStart = target?.start ?? null;
  const targetOffsets = target?.parts?.map(part => part.start);
  const selection = { context, term, targetStart, targetOffsets };
  const senses = cleanSenses(input.senses, term);
  const [key, previous] = matchingCard(cards, selection, senses) || [cards.length ? `${base}|${crypto.randomUUID()}` : base];
  if (previous && dictionary.senseSourceId(dictionary.comparison(previous)) === dictionary.senseSourceId(senses[0]) && senses[0]) {
    return { key, existingComparison: true };
  }
  const examples = cardExamples.list(previous);
  const keepSource = !context && Boolean(previous?.context || previous?.videoId);
  const sameTarget = keepSource || reviewTarget.same(previous, selection) || Boolean(previous && matchingExample(previous, selection));
  const time = Number.isFinite(input.time) ? Math.max(0, Math.floor(input.time)) : 0;
  const record = {
    term, context, targetStart, videoId,
    title: clean(input.title, 200),
    time,
    ...clipFor(input, Number.isFinite(input.time) ? Math.max(0, input.time) : time),
    revision: crypto.randomUUID(),
    meaning: sameTarget ? previous.meaning || '' : '',
    sentence: keepSource || previous?.context === context ? previous.sentence : '',
    senses: senses.length ? fillSavedTranslations(senses, previous?.senses) : (sameTarget ? previous.senses || [] : []),
    senseMatch: senses.length ? senseMatch(input.match) : (sameTarget ? previous.senseMatch || '' : ''),
    listeningHard: Boolean(previous?.listeningHard),
    firstSeen: previous?.firstSeen || now,
    lastSeen: now,
    count: (previous?.count || 0) + 1,
    status: '不会',
    myMeaning: previous?.myMeaning || '',
    example: previous?.example || '',
    reviewAt: 0,
    reviewLevel: 0
  };
  if (previous?.comparison) {
    record.comparison = previous.comparison;
    if (!dictionary.comparison(record)) delete record.comparison;
  }
  if (targetOffsets) record.targetOffsets = targetOffsets;
  if (webExample) record.webExample = webExample;
  if (keepSource) {
    for (const field of ['context', 'targetStart', 'videoId', 'title', 'time', 'clipStart', 'clipEnd', 'senseMatch']) {
      record[field] = previous[field];
    }
    if (previous.targetOffsets) record.targetOffsets = previous.targetOffsets;
  }
  let exampleId;
  let fixedExampleKept = false;
  const pin = previous?.mainExampleId;
  record.pinnedExampleIds = previous?.pinnedExampleIds;
  if (context) {
    const example = cardExamples.snapshot(record, crypto.randomUUID());
    const duplicates = examples.filter(item => cardExamples.duplicate(item, example, term));
    const fixed = duplicates.some(item => cardExamples.isFixed(previous, item.id));
    const duplicate = duplicates[0];
    if (fixed) {
      fixedExampleKept = true;
      cardExamples.apply(record, examples, pin);
    } else {
      if (duplicate) {
        example.id = duplicate.id;
        if (duplicate.context === context) {
          example.sentence = duplicate.sentence;
          example.meaning = duplicate.meaning;
        }
      }
      exampleId = example.id;
      cardExamples.apply(record, [example, ...examples.filter(item => !duplicates.includes(item))], pin);
    }
    if (previous && cardExamples.main(record)?.id !== exampleId) record.senseMatch = previous.senseMatch;
  } else if (examples.length) {
    cardExamples.apply(record, examples, pin);
  } else {
    delete record.pinnedExampleIds;
  }
  const examplesFull = Boolean(exampleId && !record.examples.some(item => item.id === exampleId));
  await chrome.storage.local.set({ [key]: record });
  return { key, record, exampleId: examplesFull ? undefined : exampleId, examplesFull, fixedExampleKept };
}

async function classifyKnown(capture, senses) {
  const cards = await wordCards(capture.term);
  const match = typeof capture.context === 'string' || senses?.length ? matchingCard(cards, capture, senses) : (cards.length === 1 ? cards[0] : undefined);
  return match ? setKnown(match[0], true) : false;
}

async function extendContext({ key, revision, exampleId, previous, previousStart, caption, uncertain }) {
  const record = (await chrome.storage.local.get(key))[key];
  if (!record) return false;
  const examples = cardExamples.list(record);
  const main = cardExamples.main(record, examples);
  const item = exampleId ? examples.find(row => row.id === exampleId) : main;
  if (!item || item.context !== previous || (!exampleId && record.revision !== revision)) return false;
  if (exampleId && (item.videoId !== caption.videoId || item.time !== Math.floor(caption.time) ||
    (Number.isInteger(previousStart) && item.targetStart !== previousStart))) return false;
  const context = clean(caption.context, 800);
  const target = reviewTarget.resolve(context, record.term, caption.targetStart, caption.targetOffsets);
  if (!target || target.start !== caption.targetStart || !context.includes(previous)) return false;
  const updated = { ...item, ...clipFor(caption, item.time + 0.99), context, targetStart: target.start,
    sentence: context === previous ? item.sentence : '' };
  if (target.parts) updated.targetOffsets = target.parts.map(part => part.start);
  else delete updated.targetOffsets;
  const duplicates = examples.filter(row => row.id !== item.id && cardExamples.duplicate(row, updated, record.term));
  if (duplicates.some(row => cardExamples.isFixed(record, row.id))) return false;
  const next = examples.filter(row => !duplicates.includes(row)).map(row => row.id === item.id ? updated : row);
  cardExamples.apply(record, next);
  if (uncertain && main.id === item.id && record.revision === revision && record.senseMatch !== 'manual') record.senseMatch = 'uncertain';
  await chrome.storage.local.set({ [key]: record });
  return true;
}

async function librarySave({ key, revision, changes }) {
  if (key && !key.startsWith(prefix)) throw new Error('找不到这张词卡。');
  const previous = key ? (await chrome.storage.local.get(key))[key] : null;
  if (key && (!previous || previous.revision !== revision)) throw new Error('这张词卡刚刚有更新，请重新打开后再编辑。');
  const term = clean(changes.term ?? previous?.term, 90).replace(/\s+/g, ' ');
  if (!/^[a-zA-Z][a-zA-Z0-9 ’'–-]*$/.test(term)) throw new Error('请输入英文单词或短语。');
  const sameWord = previous && wordKey(previous.term) === wordKey(term);
  const nextKey = sameWord ? key : wordKey(term);
  if (nextKey !== key && (await wordCards(term)).length) throw new Error('生词本里已有这个词。可在视频词卡里按义项分别保存。');

  const context = clean(changes.context ?? previous?.context, 800);
  const sameContext = context === previous?.context;
  const start = Object.hasOwn(changes, 'targetStart') ? changes.targetStart : sameContext && nextKey === key ? previous?.targetStart : null;
  const targetOffsets = sameContext && sameWord ? previous.targetOffsets : undefined;
  const targetStart = reviewTarget.resolve(context, term, targetOffsets ? previous.targetStart : start, targetOffsets)?.start ?? null;
  const sameTarget = key === nextKey && reviewTarget.same(previous, { term, context, targetStart, targetOffsets });
  const status = typeof changes.known === 'boolean' ? (changes.known ? '已会' : '不会') : previous?.status || '不会';
  const reschedule = !sameTarget || (previous?.status === '已会' && status === '不会');
  const now = new Date().toISOString();
  const record = {
    ...previous, term, context, targetStart, status,
    revision: crypto.randomUUID(),
    firstSeen: previous?.firstSeen || now,
    lastSeen: now,
    count: previous?.count ?? 0,
    myMeaning: clean(changes.myMeaning ?? previous?.myMeaning, 1000),
    example: clean(changes.example ?? previous?.example, 500),
    meaning: sameTarget ? previous.meaning || '' : '',
    sentence: sameContext ? previous.sentence || '' : '',
    senses: sameWord ? previous.senses || [] : [],
    senseMatch: sameTarget ? previous.senseMatch || '' : sameWord && previous.senses?.length ? 'uncertain' : '',
    reviewAt: reschedule ? 0 : previous.reviewAt || 0,
    reviewLevel: reschedule ? 0 : previous.reviewLevel || 0
  };
  if (!targetOffsets) delete record.targetOffsets;
  if (previous && (!sameContext || targetStart !== previous.targetStart || !sameWord)) {
    const existing = cardExamples.list(previous);
    const main = cardExamples.main(previous, existing);
    const others = existing.filter(item => item.id !== main?.id && (sameWord || reviewTarget.matches(item.context, term).length));
    const pin = previous.mainExampleId;
    if ((!context || (main && !cardExamples.duplicate(main, { context, targetStart }, term))) &&
      (record.videoId || record.webExample)) {
      Object.assign(record, { videoId: '', title: '', time: 0, clipStart: null, clipEnd: null });
      delete record.webExample;
    }
    if (context) {
      const example = cardExamples.snapshot(record, crypto.randomUUID());
      const matches = others.filter(item => cardExamples.duplicate(item, example, term));
      const next = [example, ...others.filter(item => !matches.includes(item))];
      cardExamples.apply(record, next, pin && (pin === main?.id || matches.some(item => item.id === pin)) ? example.id : pin);
    } else {
      delete record.webExample;
      cardExamples.apply(record, others, pin);
    }
  }
  const renamed = key && key !== nextKey;
  if (record.comparison && !dictionary.comparison(record)) delete record.comparison;
  await chrome.storage.local.set(renamed ? { [nextKey]: record, [key]: null } : { [nextKey]: record });
  if (renamed) await chrome.storage.local.remove(key).catch(() => {});
  return { key: nextKey, record };
}

async function libraryDelete({ key, revision }) {
  const record = key?.startsWith(prefix) && (await chrome.storage.local.get(key))[key];
  if (!record || record.revision !== revision) throw new Error('这张词卡刚刚有更新，请重新打开后再移除。');
  await chrome.storage.local.remove(key);
}

async function libraryMainExample({ key, revision, exampleId }) {
  const record = key?.startsWith(prefix) && (await chrome.storage.local.get(key))[key];
  if (!record || record.revision !== revision) throw new Error('这张词卡刚刚有更新，请重新打开后再选择例句。');
  const examples = cardExamples.list(record);
  if (exampleId !== null && !examples.some(item => item.id === exampleId)) throw new Error('这条例句已更新，请重新选择。');
  cardExamples.apply(record, examples, exampleId);
  record.revision = crypto.randomUUID();
  await chrome.storage.local.set({ [key]: record });
  return record;
}

async function libraryPinExample({ key, revision, exampleId, pinned }) {
  const record = key?.startsWith(prefix) && (await chrome.storage.local.get(key))[key];
  if (!record || record.revision !== revision) throw new Error('这张词卡刚刚有更新，请重新选择例句。');
  const examples = cardExamples.list(record);
  const main = cardExamples.main(record, examples);
  if (typeof pinned !== 'boolean' || !examples.some(item => item.id === exampleId) || exampleId === main?.id) {
    throw new Error('请选择一条备用例句。');
  }
  const pins = new Set(record.pinnedExampleIds || []);
  if (pinned && !pins.has(exampleId) && pins.size >= cardExamples.pinLimit) {
    throw new Error('最多固定 3 条备用例句。可以先取消固定一条。');
  }
  if (pinned) pins.add(exampleId);
  else pins.delete(exampleId);
  record.pinnedExampleIds = [...pins];
  cardExamples.apply(record, examples);
  record.revision = crypto.randomUUID();
  await chrome.storage.local.set({ [key]: record });
  return record;
}

async function setKnown(key, known) {
  const record = (await chrome.storage.local.get(key))[key];
  if (!record) return false;
  record.status = known ? '已会' : '不会';
  if (!known) {
    record.reviewAt = 0;
    record.reviewLevel = 0;
  }
  await chrome.storage.local.set({ [key]: record });
  return true;
}

async function recordReview({ key, revision, reviewAt, remembered, example, listeningHard }) {
  const record = (await chrome.storage.local.get(key))[key];
  if (!record || record.status === '已会' || record.revision !== revision || (record.reviewAt || 0) !== reviewAt || reviewAt > Date.now()) {
    throw new Error('这张词卡刚刚有更新，请刷新复习页。');
  }
  const level = Math.max(0, Math.min(reviewDays.length - 1, record.reviewLevel || 0));
  const days = remembered ? reviewDays[level] : 1;
  const next = new Date();
  next.setDate(next.getDate() + days);
  next.setHours(0, 0, 0, 0);
  record.example = clean(example, 500);
  if (typeof listeningHard === 'boolean') record.listeningHard = listeningHard;
  record.reviewAt = next.getTime();
  record.reviewLevel = remembered ? Math.min(level + 1, reviewDays.length - 1) : 0;
  await chrome.storage.local.set({ [key]: record });
  return { days };
}

async function addTranslation({ key, revision, exampleId, meaning, sentence, context }) {
  const record = (await chrome.storage.local.get(key))[key];
  if (!record || (!exampleId && record.revision !== revision)) return;
  const examples = cardExamples.list(record);
  const item = exampleId ? examples.find(row => row.id === exampleId) : cardExamples.main(record, examples);
  if ((exampleId && !item) || (context !== undefined && (item || record).context !== context)) return;
  const translated = { ...(item || record), meaning: clean(meaning, 250) || (item || record).meaning,
    sentence: clean(sentence, 800) || (item || record).sentence };
  if (item) cardExamples.apply(record, examples.map(row => row.id === item.id ? translated : row));
  else Object.assign(record, translated);
  await chrome.storage.local.set({ [key]: record });
}

function fitOnline(text) {
  const encoder = new TextEncoder();
  while (encoder.encode(text).length > 500) text = text.slice(0, -1);
  return text;
}

async function onlineTranslate(text) {
  const url = new URL('https://api.mymemory.translated.net/get');
  url.search = new URLSearchParams({ q: fitOnline(text), langpair: 'en|zh-CN' });
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('在线翻译暂时不可用。');
  const data = await response.json();
  if (Number(data.responseStatus) !== 200 || !/\p{Script=Han}/u.test(data.responseData?.translatedText || '')) {
    throw new Error('在线服务暂未返回中文译文。');
  }
  return data.responseData.translatedText;
}

const relationShards = new Map();

async function wordRelations(word) {
  const letter = word[0];
  if (!/^[a-z]$/.test(letter)) return {};
  if (!relationShards.has(letter)) {
    const load = async () => {
      const response = await fetch(chrome.runtime.getURL(`word-relations/${letter}.json`));
      if (!response.ok) throw new Error('word relations unavailable');
      return response.json();
    };
    relationShards.set(letter, load().catch(() => {
      relationShards.delete(letter);
      return {};
    }));
  }
  const shard = await relationShards.get(letter);
  return Object.hasOwn(shard, word) ? shard[word] : {};
}

async function lookupDictionary(term, requested) {
  const explicit = requested === 'free' || requested === 'youdao';
  const provider = explicit ? requested
    : dictionary.provider((await chrome.storage.local.get('dictionaryProvider')).dictionaryProvider);
  const query = dictionary.normalize(clean(term, 90));
  if (!/^[a-z][a-z0-9 '-]*$/.test(query)) return { state: 'missing', provider };
  const result = await lookupFromProvider(query, provider);
  if (provider !== 'youdao' || result.state === 'found' || result.state === 'permission') return result;
  const { supplemental, ...primary } = result;
  const supplemented = () => {
    const roots = [...new Set(supplemental.map(item => item.headword))].filter(word => word !== query)
      .map(word => ({ word, part: 'noun', labels: ['复数'] }));
    return { ...primary, state: 'found', supplemented: true, entries: supplemental,
      relations: { ...primary.relations, roots: [...roots, ...(primary.relations?.roots || [])] } };
  };
  if (supplemental?.length && (explicit || supplemental.every(item => item.conciseChinese))) return supplemented();
  if (explicit) return primary;
  const alternate = await lookupFromProvider(query, 'free');
  if (alternate.state === 'found') return { ...alternate, fallbackReason: result.state };
  if (supplemental?.length) return supplemented();
  return { ...primary, fallbackState: alternate.state };
}

async function lookupFromProvider(query, provider) {
  const phrase = dictionary.isPhrase(query);
  const signal = AbortSignal.timeout(9000);
  async function request(word) {
    const fetchWord = () => fetch(new URL(dictionary.apiUrl(word, provider)), { credentials: 'omit', redirect: 'error', signal });
    const response = await fetchWord().catch(error => {
      if (provider === 'youdao' && error.name === 'TypeError' && !signal.aborted) return fetchWord();
      throw error;
    });
    if (response.status === 404) return { entries: [], forms: [], roots: [], inflections: [] };
    if (!response.ok) throw new Error(response.status === 429 ? 'quota' : 'unavailable');
    const parse = provider === 'youdao' ? youdaoDictionary.parse : dictionary.parse;
    return parse(await response.json(), word);
  }
  const local = wordRelations(query);
  try {
    if (provider === 'youdao' && !await chrome.permissions.contains({ origins: [`${dictionary.youdaoOrigin}/*`] })) {
      return { state: 'permission', provider, relations: { family: (await local).family } };
    }
    const [exact, lexical] = await Promise.all([request(query), local]);
    const roots = exact.roots.filter(item => item.word !== query && dictionary.isPhrase(item.word) === phrase);
    if (!roots.length && !phrase) {
      for (const [part, code] of Object.entries(dictionary.partCodes)) {
        for (const [word] of lexical.exceptions?.[code] || []) roots.push({ word, part, labels: [] });
      }
    }
    const bases = [...new Set(roots.map(item => item.word))];
    const attempted = bases.slice(0, 4);
    const failures = new Set();
    const tryBase = word => request(word).catch(error => {
      failures.add(error.message === 'quota' ? 'quota' : 'unavailable');
      return null;
    });
    const data = await Promise.all(attempted.map(async word => {
      const [base, lexicon] = await Promise.all([tryBase(word), wordRelations(word)]);
      const parts = new Set(roots.filter(item => item.word === word).map(item => item.part));
      return { word, parts, base, family: lexicon.family };
    }));
    const entries = [...exact.entries];
    let group = entries.length ? Math.max(...entries.map(item => item.group)) + 1 : 0;
    for (const { base, parts } of data) {
      if (!base) continue;
      for (const item of base.entries) {
        if (parts.has(item.part)) entries.push({ ...item, group: group + item.group });
      }
      group += base.entries.length + 1;
    }
    const relations = { roots, forms: exact.inflections, family: lexical.family, bases: data.map(({ word, parts, base, family }) => ({
      word, parts: [...parts], forms: (base?.inflections || []).filter(item => parts.has(item.part)), family
    })) };
    if (entries.length) {
      if (entries.length > exact.entries.length) entries.sort((a, b) => Number(a.rare) - Number(b.rare));
      return { state: 'found', provider, entries: entries.map((item, id) => ({ ...item, id })), relations };
    }
    if (phrase || exact.supplemental?.length) return { state: 'missing', provider, relations, supplemental: exact.supplemental };
    // Preserve the dictionary lookup fallback. Guessed spellings are never shown as related words.
    const alternatives = [...new Set([...exact.forms, ...dictionary.alternatives(query)])].filter(word => word !== query);
    for (const base of alternatives.slice(0, 3)) {
      if (attempted.includes(base)) continue;
      const result = await tryBase(base);
      if (result?.entries.length) return { state: 'found', provider, entries: result.entries, relations };
    }
    const state = failures.has('unavailable') ? 'unavailable' : failures.has('quota') ? 'quota' : 'missing';
    return { state, provider, relations };
  } catch (error) {
    const lexical = await local;
    return { state: error.message === 'quota' ? 'quota' : 'unavailable', provider, relations: { family: lexical.family } };
  }
}

function cleanSenses(senses, term) {
  if (!Array.isArray(senses)) return [];
  return senses.slice(0, 3).filter(Boolean).map(item => {
    const headword = clean(item.headword, 90) || term;
    const pronunciations = dictionary.pronunciations(item.pronunciations);
    const provider = dictionary.providerOf(item);
    const edition = dictionary.youdaoEdition(item);
    return { text: clean(item.text, 900), part: clean(item.part, 40), headword,
      ...(pronunciations.length ? { pronunciations } : {}),
      ...(provider === 'youdao' ? { provider } : {}),
      ...(edition ? { edition } : {}),
      ...(edition === 'wordnet' && item.conciseChinese === true ? { conciseChinese: true } : {}),
      source: dictionary.sourceUrl(item.source, headword, provider), zh: clean(item.zh, 900) };
  }).filter(item => item.text);
}

function fillSavedTranslations(senses, previous) {
  const saved = new Map((previous || []).map(item => [dictionary.senseId(item), item]));
  return senses.map(item => {
    const prior = saved.get(dictionary.senseId(item));
    const existing = dictionary.providerOf(prior) === dictionary.providerOf(item) ? prior : undefined;
    const sounds = !item.pronunciations && existing?.pronunciations;
    return { ...item, zh: item.zh || existing?.zh || '', ...(sounds ? { pronunciations: sounds } : {}) };
  });
}

function senseMatch(match) {
  return ['context', 'uncertain', 'manual', 'common'].includes(match) ? match : 'uncertain';
}

async function comparisonTargets(term, provider) {
  const word = dictionary.queryTerm(term);
  if (!word) return [];
  const cards = await wordCards(word);
  return cards.flatMap(([key, record]) => {
    const primary = record.senses?.[0];
    if (!primary?.text || dictionary.providerOf(primary) === dictionary.provider(provider)) return [];
    return [{ key, revision: record.revision, primary: dictionary.senseSourceId(primary),
      expected: dictionary.senseSourceId(dictionary.comparison(record)), label: primary.zh || primary.text,
      context: clean(record.context, 110) }];
  });
}

async function storeComparison({ key, revision, term, primary, expected, sense }) {
  const record = typeof key === 'string' && key.startsWith(prefix) && (await chrome.storage.local.get(key))[key];
  const main = record?.senses?.[0];
  if (!main || !primary || record.revision !== revision || dictionary.normalize(record.term) !== dictionary.normalize(dictionary.queryTerm(term)) ||
    dictionary.senseSourceId(main) !== primary || dictionary.senseSourceId(dictionary.comparison(record)) !== expected) {
    throw new Error('词卡已更新，请重新打开后再选。');
  }
  if (sense === null) delete record.comparison;
  else {
    const [entry] = cleanSenses([sense], record.term);
    if (!entry || dictionary.providerOf(entry) === dictionary.providerOf(main)) throw new Error('请选择另一部词典的对应义项。');
    const otherCards = (await wordCards(record.term)).filter(([other]) => other !== key);
    const sameSense = dictionary.senseId(entry);
    const sameSourceSense = dictionary.senseSourceId(entry);
    if (otherCards.some(([, card]) => dictionary.senseId(card.senses?.[0]) === sameSense)) {
      throw new Error('这个义项已有独立词卡，可以在生词本打开它。');
    }
    if (otherCards.some(([, card]) => dictionary.senseSourceId(dictionary.comparison(card)) === sameSourceSense)) {
      throw new Error('这个义项已作为另一张词卡的对照释义。');
    }
    record.comparison = { primary, sense: entry };
  }
  await chrome.storage.local.set({ [key]: record });
  return { key };
}

async function storeSenses({ key, revision, exampleId, senses, match, context }) {
  const record = (await chrome.storage.local.get(key))[key];
  if (!record || record.revision !== revision || !Array.isArray(senses)) return false;
  const item = exampleId && cardExamples.list(record).find(row => row.id === exampleId);
  if ((exampleId && !item) || (context !== undefined && context !== (item || record).context)) return false;
  record.senses = fillSavedTranslations(cleanSenses(senses, record.term), record.senses);
  if (record.comparison && !dictionary.comparison(record)) delete record.comparison;
  if (!item || item.id === cardExamples.main(record)?.id) record.senseMatch = senseMatch(match);
  await chrome.storage.local.set({ [key]: record });
  return true;
}

async function librarySelectSense({ key, revision, previousSense, senses }, asNew = false) {
  const record = key?.startsWith(prefix) && (await chrome.storage.local.get(key))[key];
  if (!record || record.revision !== revision || dictionary.senseId(record.senses?.[0]) !== previousSense) {
    throw new Error('这张词卡刚刚有更新，请取消后重新选择义项。');
  }
  const choices = fillSavedTranslations(cleanSenses(senses, record.term), record.senses);
  const sense = dictionary.senseId(choices[0]);
  if (!sense) throw new Error('请先选择一个词典义项。');
  if (sense === previousSense) {
    if (asNew) throw new Error('这个义项已保存在当前词卡。');
    return record;
  }
  const cards = await wordCards(record.term);
  const sourceSense = dictionary.senseSourceId(choices[0]);
  if (cards.some(([other, card]) => (asNew || other !== key) && dictionary.senseSourceId(dictionary.comparison(card)) === sourceSense)) {
    throw new Error('这个义项已作为对照释义保存。');
  }
  if (cards.some(([other, card]) => other !== key && dictionary.senseId(card.senses?.[0]) === sense)) {
    throw new Error('这个义项已有独立词卡，可以在左侧打开它。');
  }
  if (asNew) {
    const nextKey = `${wordKey(record.term)}|${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const newCard = {
      term: record.term, senses: choices, senseMatch: 'common', status: '不会',
      context: '', targetStart: null, revision: crypto.randomUUID(),
      firstSeen: now, lastSeen: now, count: 0, reviewAt: 0, reviewLevel: 0
    };
    await chrome.storage.local.set({ [nextKey]: newCard });
    return { key: nextKey, record: newCard };
  }
  record.senses = choices;
  if (record.comparison && !dictionary.comparison(record)) delete record.comparison;
  record.senseMatch = record.context ? 'manual' : 'common';
  record.revision = crypto.randomUUID();
  await chrome.storage.local.set({ [key]: record });
  return record;
}

async function openListening({ key, revision, exampleId }, sender) {
  const record = (await chrome.storage.local.get(key))[key];
  const example = record && (exampleId ? cardExamples.forReview(record).find(item => item.id === exampleId) : record);
  if (!example || record.revision !== revision || !/^[\w-]{11}$/.test(example.videoId || '') ||
    !reviewTarget.focus(example.context, record.term, example.targetStart, example.targetOffsets) || sender.tab?.id == null) {
    throw new Error('这张词卡没有可用的视频原声。');
  }
  const token = crypto.randomUUID();
  const sessionKey = `listen:${token}`;
  const time = example.time || 0;
  const clip = clipFor(example, time + 0.99);
  const session = { videoId: example.videoId, reviewTab: sender.tab.id, reviewUrl: sender.url, ...clip,
    clipEnd: clip.clipEnd || Math.max(clip.clipStart + 1, time + 2), expires: Date.now() + 15 * 60 * 1000 };
  const url = new URL('https://www.youtube.com/watch');
  url.searchParams.set('v', example.videoId);
  url.hash = `ytw-listen=${token}`;
  const all = await chrome.storage.session.get(null);
  const expired = Object.keys(all).filter(key => key.startsWith('listen:') && all[key]?.expires <= Date.now());
  if (expired.length) await chrome.storage.session.remove(expired);
  let tab;
  try {
    tab = await chrome.tabs.create({ url: 'about:blank' });
    await chrome.storage.session.set({ [sessionKey]: { ...session, tab: tab.id } });
    await chrome.tabs.update(tab.id, { url: url.href });
  } catch (error) {
    await chrome.storage.session.remove(sessionKey).catch(() => {});
    if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
    throw error;
  }
}

async function listeningSession(token, sender, returning) {
  if (!/^[a-f0-9-]{36}$/.test(token || '') || sender.tab?.id == null) return null;
  const key = `listen:${token}`;
  const session = (await chrome.storage.session.get(key))[key];
  if (!session || session.tab !== sender.tab.id || session.expires <= Date.now()) return null;
  if (returning) {
    const url = session.reviewUrl || chrome.runtime.getURL('review.html');
    const original = await chrome.tabs.get(session.reviewTab).catch(() => null);
    const stillReviewing = (original?.pendingUrl || original?.url) === url;
    const returned = stillReviewing && await chrome.tabs.update(session.reviewTab, { active: true }).catch(() => null);
    if (!returned) await chrome.tabs.create({ url, windowId: sender.tab.windowId });
    await chrome.storage.session.remove(key);
    await chrome.tabs.remove(sender.tab.id);
    return true;
  }
  const { videoId, clipStart, clipEnd } = session;
  return { videoId, clipStart, clipEnd };
}

async function translateDefinitions(definitions) {
  if (!Array.isArray(definitions)) return [];
  return Promise.all(definitions.slice(0, 3).map(text => {
    const definition = clean(text, 900);
    if (!definition || new TextEncoder().encode(definition).length > 500) return '';
    return onlineTranslate(definition).catch(() => '');
  }));
}

function webLookupOperation(message, pageUrl) {
  const capture = webCapture(message.capture, pageUrl);
  switch (message.type) {
    case 'dictionary': return lookupDictionary(message.term, message.provider);
    case 'find-word': return findWord(capture);
    case 'save': return write(() => save({ ...capture, senses: message.capture?.senses, match: message.capture?.match }));
    case 'known-word': return write(() => classifyKnown(capture, message.senses));
    case 'store-senses': return write(() => storeSenses(message));
    case 'definition-zh': return translateDefinitions(message.definitions);
    case 'lookup-stat': return write(() => lookupStat(message));
    case 'lookup-history': return write(() => recordLookupHistory({ ...message, capture }));
    case 'comparison-targets': return comparisonTargets(message.term, message.provider);
    case 'store-comparison': return write(() => storeComparison(message));
    case 'open-dictionary-authorization': return openDictionaryAuthorization();
  }
}

async function openDictionaryAuthorization() {
  await chrome.tabs.create({ url: chrome.runtime.getURL('library.html?authorize=youdao') });
  return true;
}

async function quickLookupOperation(message, sender) {
  const url = dictionary.pageUrl(sender.url);
  const { quickLookup, appearance, fontScale } = await chrome.storage.local.get(['quickLookup', 'appearance', 'fontScale']);
  if (message.type === 'quick:preferences') return { quickLookup: quickLookup === true, appearance, fontScale };
  if (!quickLookup || !url || !Number.isInteger(sender.tab?.id) || /(^|\.)youtube\.com$/i.test(new URL(url).hostname)) {
    throw new Error('网页选词弹窗已关闭。');
  }
  if (message.type === 'quick:selection') {
    const term = dictionary.queryTerm(message.term);
    return term ? pageExample(message.selection && { ...message.selection, url }, term) : null;
  }
  return webLookupOperation({ ...message, type: message.type.slice('quick:'.length) }, url);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  let operation;
  const library = sender.url?.split('?')[0] === chrome.runtime.getURL('library.html');
  const webLookup = sender.url === chrome.runtime.getURL(lookupPage);
  const player = sender.url?.startsWith('https://www.youtube.com/');
  const history = sender.url === chrome.runtime.getURL('history.html');
  if (typeof message.type === 'string' && message.type.startsWith('quick:') && /^https?:\/\//.test(sender.url || '')) {
    operation = quickLookupOperation(message, sender);
  }
  if (player) {
    if (message.type === 'get-appearance') operation = chrome.storage.local.get(['appearance', 'fontScale']);
    if (message.type === 'find-word') operation = findWord(message.capture || { term: message.term });
    if (message.type === 'save') operation = write(() => save(message.capture));
    if (message.type === 'known-word') operation = write(() => classifyKnown(message.capture || { term: message.term }, message.senses));
    if (message.type === 'extend-context') operation = write(() => extendContext(message));
    if (message.type === 'translated') operation = write(() => addTranslation(message));
    if (message.type === 'sentence-zh') operation = onlineTranslate(clean(message.context, 800));
    if (message.type === 'dictionary') operation = lookupDictionary(message.term, message.provider);
    if (message.type === 'comparison-targets') operation = comparisonTargets(message.term, message.provider);
    if (message.type === 'store-comparison') operation = write(() => storeComparison(message));
    if (message.type === 'open-dictionary-authorization') operation = openDictionaryAuthorization();
    if (message.type === 'store-senses') operation = write(() => storeSenses(message));
    if (message.type === 'definition-zh') operation = translateDefinitions(message.definitions);
    if (message.type === 'listening-session') operation = listeningSession(message.token, sender, false);
    if (message.type === 'listening-return') operation = write(() => listeningSession(message.token, sender, true));
    if (message.type === 'lookup-history') operation = write(() => recordLookupHistory(message));
  }
  if (library) {
    if (message.type === 'library-save') operation = write(() => librarySave(message));
    if (message.type === 'library-delete') operation = write(() => libraryDelete(message));
    if (message.type === 'dictionary') operation = lookupDictionary(message.term, message.provider);
    if (message.type === 'store-comparison') operation = write(() => storeComparison(message));
    if (message.type === 'store-senses') operation = write(() => storeSenses(message));
    if (message.type === 'library-select-sense') operation = write(() => librarySelectSense(message));
    if (message.type === 'library-new-sense') operation = write(() => librarySelectSense(message, true));
    if (message.type === 'library-main-example') operation = write(() => libraryMainExample(message));
    if (message.type === 'library-pin-example') operation = write(() => libraryPinExample(message));
    if (message.type === 'quick-lookup-config') operation = write(() => syncQuickLookup(message.enabled === true));
    if (message.type === 'backup-export') operation = chrome.storage.local.get(null).then(wordbookBackup.exportData);
    if (message.type === 'backup-preview') operation = write(() => restoreBackup(message, false));
    if (message.type === 'backup-import') operation = write(() => restoreBackup(message, true));
  }
  if (webLookup) operation = webLookupOperation(message);
  if ((player || library) && message.type === 'lookup-stat') operation = write(() => lookupStat(message));
  if (history) {
    if (message.type === 'history-save') operation = write(() => saveHistory(message.id));
    if (message.type === 'history-clear') operation = write(clearHistory);
  }
  if (sender.url === chrome.runtime.getURL('words.html') && message.type === 'status') {
    operation = write(() => setKnown(message.key, message.known));
  }
  if (sender.url?.split('?')[0] === chrome.runtime.getURL('review.html')) {
    if (message.type === 'review') operation = write(() => recordReview(message));
    if (message.type === 'open-listening') operation = openListening(message, sender);
  }
  if (!operation) return;
  operation.then(data => reply({ ok: true, data }), error => reply({ ok: false, error: error.message }));
  return true;
});
