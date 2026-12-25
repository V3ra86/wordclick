const dictionary = (() => {
  const site = 'https://freedictionaryapi.com/';
  const license = 'https://creativecommons.org/licenses/by-sa/4.0/';
  const youdaoOrigin = 'https://dict.youdao.com';
  const providers = {
    free: { name: 'Free Dictionary API', site, siteLabel: 'FreeDictionaryAPI.com', entryLabel: '原词条 · Wiktionary', license },
    youdao: { name: '有道 · 柯林斯', site: `${youdaoOrigin}/`, siteLabel: '有道词典 · 柯林斯', entryLabel: '原词条 · 有道词典' }
  };
  const provider = value => value === 'youdao' ? 'youdao' : 'free';
  const providerOf = sense => provider(sense?.provider);
  const providerInfo = value => providers[provider(value)];
  const otherProvider = value => provider(value) === 'youdao' ? 'free' : 'youdao';
  const youdaoEdition = sense => providerOf(sense) === 'youdao' && ['wordnet', 'concise'].includes(sense?.edition) ? sense.edition : '';
  const entryLabel = sense => ({ wordnet: sense?.conciseChinese ? 'WordNet 英英 · 有道简明中文' : '有道英英 · WordNet',
    concise: '有道简明 · 中文' })[youdaoEdition(sense)] || providerInfo(providerOf(sense)).entryLabel;
  const sourceName = sense => youdaoEdition(sense) ? entryLabel(sense) : providerInfo(providerOf(sense)).name;
  const normalize = term => term.trim().toLowerCase().replaceAll('’', "'").replaceAll('–', '-').replace(/\s+/g, ' ');
  const isPhrase = term => normalize(term).includes(' ');
  function coverageNote(result, term) {
    const kind = isPhrase(term) ? '短语' : '词条';
    if (result?.supplemented) return `柯林斯未收录这个${kind}，已用${entryLabel(result.entries[0])}补查。`;
    if (result?.fallbackReason) {
      const reason = result.fallbackReason === 'missing' ? `有道柯林斯未收录这个${kind}` : '有道柯林斯暂不可用';
      return `${reason}，已用 Free Dictionary API 补查。`;
    }
    if (result?.fallbackState) {
      if (result.state === 'missing' && result.fallbackState === 'missing') return `两部词典均未收录这个${kind}。`;
      if (result.state === 'missing') return '有道柯林斯未收录，备用词典暂不可用。';
      if (result.fallbackState === 'missing') return '有道柯林斯暂不可用，备用词典未收录。';
      return '两部词典暂不可用，请稍后重试。';
    }
    return '';
  }
  const apiUrl = (term, selected) => selected === 'youdao' ? `${youdaoOrigin}/jsonapi?${new URLSearchParams({
    q: normalize(term), dicts: JSON.stringify({ count: 4, dicts: [['collins', 'collins_primary', 'ec', 'ee']] })
  })}` : `${site}api/v1/entries/en/${encodeURIComponent(normalize(term))}?translations=true`;
  const wordUrl = (term, selected) => selected === 'youdao' ? `${youdaoOrigin}/result?word=${encodeURIComponent(normalize(term))}&lang=en`
    : `https://en.wiktionary.org/wiki/${encodeURIComponent(normalize(term).replaceAll(' ', '_'))}#English`;
  const senseId = sense => sense?.text ? [sense.part || '', sense.text].map(normalize).join('|') : '';
  const senseSourceId = sense => senseId(sense) ? `${providerOf(sense)}:${senseId(sense)}` : '';
  function comparison(record) {
    const primary = record?.senses?.[0];
    const linked = record?.comparison;
    if (primary && linked?.primary === senseSourceId(primary) && linked.sense?.text && providerOf(linked.sense) !== providerOf(primary)) return linked.sense;
  }
  function searchableDefinitions(record) {
    return [...(record.senses || []), comparison(record)].filter(Boolean).map(sense => `${sense.text} ${sense.zh || ''}`).join(' ');
  }
  const lookupKey = term => 'lookups:' + normalize(term);
  function lookupCount(storage, record) {
    const counts = storage?.[lookupKey(record.term)]?.counts;
    const ids = new Set([senseId(record.senses?.[0]), senseId(comparison(record))]);
    return [...ids].reduce((count, id) => count + (counts?.[id] || 0), 0);
  }
  const frequent = (cards, storage) => [...cards]
    .filter(([, record]) => record.status !== '已会' && lookupCount(storage, record) >= 2)
    .sort(([, a], [, b]) => lookupCount(storage, b) - lookupCount(storage, a) || b.lastSeen.localeCompare(a.lastSeen));
  const rare = /\b(?:archaic|obsolete|dated|rare|nonstandard|dialectal|historical)\b/i;
  const specialist = /^\([^)]*\b(cricket|basketball|baseball|rugby|hockey|tennis|nautical|aviation|mining|heraldry)\b/i;
  const formOnly = /^(?:\([^)]*\)\s*)?(?:(?:simple |third-person |first-person |second-person |plural |singular |present |past |comparative |superlative |indicative |form of |tense |participle |of |and |person |alternative |spelling |inflection |form |the |masculine |feminine)\s*)+\s+of\s+[a-z]/i;

  function sourceUrl(url, term, selected) {
    if (selected === 'youdao') return wordUrl(term, selected);
    try {
      const source = new URL(url);
      if (source.origin === 'https://en.wiktionary.org' && source.pathname.startsWith('/wiki/')) return source.href;
    } catch {}
    return wordUrl(term);
  }

  function pageUrl(value) {
    if (typeof value !== 'string' || value.length > 4096) return '';
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
      return url.href;
    } catch { return ''; }
  }

  function clean(value, limit) {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : '';
  }

  function audioUrl(value) {
    try {
      const url = new URL(value);
      if (url.origin === 'https://ydlunacommon-cdn.nosdn.127.net' && !url.username && !url.password &&
        /^\/[a-f0-9]{32}\.mp3$/i.test(url.pathname)) return url.href;
      if (url.origin === 'https://upload.wikimedia.org' && !url.username && !url.password &&
        url.pathname.startsWith('/wikipedia/commons/') && /\.(?:ogg|oga|mp3|wav|webm)$/i.test(url.pathname)) return url.href;
    } catch {}
    return '';
  }

  function pronunciations(items) {
    const result = new Map();
    for (const item of Array.isArray(items) ? items : []) {
      const type = clean(item?.type, 20).toLowerCase();
      const text = type === 'ipa' ? clean(item?.text, 100) : type === 'audio' ? audioUrl(item?.text) : '';
      if (!text) continue;
      const tags = (Array.isArray(item.tags) ? item.tags : []).filter(tag => typeof tag === 'string').slice(0, 6);
      result.set(`${type}:${text}`, { type, text, tags: tags.map(tag => clean(tag, 60)) });
      if (result.size >= 24) break;
    }
    return [...result.values()];
  }

  const accents = [
    { name: '美', pattern: /\b(?:US|General American|American|United States)\b/i },
    { name: '英', pattern: /\b(?:UK|Received Pronunciation|British|United Kingdom)\b/i }
  ];

  let playingAudio;
  function renderPronunciation(container, sense, term) {
    container.replaceChildren();
    container.hidden = !term;
    if (!term) return;
    const sounds = pronunciations(sense?.pronunciations);
    const ipa = sounds.filter(item => item.type === 'ipa');
    const choices = new Map();
    for (const { name, pattern } of accents) {
      const item = ipa.find(entry => pattern.test(entry.tags.join(' ')));
      if (item) choices.set(item.text, [...(choices.get(item.text) || []), name]);
    }
    if (!choices.size && ipa.length) choices.set(ipa[0].text, []);
    const word = sense?.headword || term;
    if (choices.size && normalize(word) !== normalize(term)) {
      const headword = document.createElement('span');
      headword.lang = 'en';
      headword.textContent = word;
      container.append(headword);
    }
    for (const [text, labels] of choices) {
      const notation = document.createElement('span');
      notation.className = 'pronunciation-ipa';
      notation.textContent = `${labels.length ? `${labels.join('/')} ` : ''}${text}`;
      container.append(notation);
    }
    const recordings = sounds.filter(item => item.type === 'audio');
    const variants = accents.map(({ pattern }) => recordings.find(item => pattern.test(item.tags.join(' ')))).filter(Boolean);
    const preferred = [...new Set(variants.length ? variants : recordings.slice(0, 1))];
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    for (const recording of preferred.length ? preferred : [null]) {
      const label = recording && accents.find(({ pattern }) => pattern.test(recording.tags.join(' ')))?.name;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = recording ? `🔊 ${label ? `${label}式` : '发音'}` : '🔊 朗读';
      button.setAttribute('aria-label', recording ? `${label ? `${label}式` : '词典'}发音 ${word}` : `本机朗读 ${word}`);
      button.addEventListener('click', async () => {
        status.textContent = '';
        playingAudio?.pause();
        playingAudio = null;
        const synth = globalThis.speechSynthesis;
        synth?.cancel();
        if (recording) {
          const audio = new Audio(recording.text);
          playingAudio = audio;
          try { await audio.play(); return; } catch { if (playingAudio !== audio) return; }
          if (!container.contains(button)) return;
        }
        const voices = (synth?.getVoices() || []).filter(voice => voice.localService && /^en(?:-|_|$)/i.test(voice.lang));
        const preferredLanguage = label === '英' ? 'en-GB' : 'en-US';
        const voice = voices.find(item => item.lang === preferredLanguage) || voices.find(item => item.default) || voices[0];
        if (!voice) {
          status.textContent = recording ? '音频暂不可用' : '本机没有可用的英语语音';
          return;
        }
        const utterance = new SpeechSynthesisUtterance(word);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        if (recording) status.textContent = '正在用本机朗读';
        utterance.onerror = ({ error }) => {
          if (error !== 'canceled' && error !== 'interrupted') status.textContent = '本机朗读暂不可用';
        };
        synth.speak(utterance);
      });
      container.append(button);
    }
    container.append(status);
  }

  const termPattern = /^[a-z][a-z0-9' -]{0,89}$/i;
  const partCodes = { noun: 'n', verb: 'v', adjective: 'a', adverb: 'r' };
  const partNames = { n: '名词', v: '动词', a: '形容词', r: '副词' };
  const uncommonForm = /^(?:archaic|obsolete|dated|rare|uncommon|nonstandard|dialectal|humorous|colloquial)$/;

  function queryTerm(value) {
    if (typeof value !== 'string' || value.length > 512) return '';
    const term = value.trim().replace(/^\p{P}+|\p{P}+$/gu, '').trim().replace(/\s+/g, ' ');
    return termPattern.test(normalize(term)) ? term : '';
  }

  function inflection(tags, text = '') {
    if (tags.some(tag => uncommonForm.test(tag))) return [];
    const has = tag => tags.includes(tag);
    if (has('participle') && has('present')) return ['现在分词'];
    if (has('past')) {
      const labels = [];
      if (!has('participle') || /\bsimple past\b/i.test(text)) labels.push('过去式');
      if (has('participle')) labels.push('过去分词');
      return labels;
    }
    if (has('present') && has('singular') && (has('third-person') || has('third person'))) return ['第三人称单数'];
    if (has('plural')) return ['复数'];
    if (has('comparative')) return ['比较级'];
    if (has('superlative')) return ['最高级'];
    return [];
  }

  function rootsOf(text, tags) {
    if (!tags.includes('form of') || !inflection(tags, text).length) return [];
    const target = /\bof\s+([a-z][a-z0-9' -]*?)(?:\s*[:;,.(]|$)/i.exec(text)?.[1];
    return target ? target.split(/\s+and\s+/i).map(normalize).filter(word => termPattern.test(word)) : [];
  }

  function parse(data, term) {
    const entries = [], seen = new Set(), forms = [], roots = [], inflections = [];
    const headword = clean(data?.word, 90) || term;
    const source = sourceUrl(data?.source?.url, headword);
    for (const [group, entry] of (data?.entries || []).entries()) {
      const part = clean(entry.partOfSpeech, 40);
      const pronunciation = pronunciations(entry.pronunciations);
      for (const form of entry.forms || []) {
        const word = clean(form.word, 90);
        const labels = inflection(form.tags || []);
        if (labels.length && termPattern.test(normalize(word))) {
          inflections.push({ word, part, labels });
        }
      }
      for (const [order, sense] of (entry.senses || []).entries()) {
        addSense(sense, part, group, order, pronunciation);
      }
    }
    return { entries: isPhrase(term) ? entries : entries.slice(0, 60), forms, roots, inflections };

    function addSense(sense, part, group, order, pronunciation) {
      const text = clean(sense.definition, 900);
      const tags = sense.tags || [];
      const bases = rootsOf(text, tags);
      for (const word of bases) roots.push({ word, part, labels: inflection(tags, text) });
      const fingerprint = part + '|' + text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (bases.length || formOnly.test(text)) {
        const base = /\bof\s+([a-z][a-z'-]*)[.!]?$/i.exec(text)?.[1];
        if (base && !tags.some(tag => uncommonForm.test(tag))) forms.push(normalize(base));
      } else if (text && !seen.has(fingerprint)) {
        seen.add(fingerprint);
        const translations = (sense.translations || [])
          .filter(item => item.language?.code === 'cmn' || (item.language?.code === 'zh' && /^Chinese(?: Mandarin)?$/.test(item.language?.name || '')))
          .map(item => clean(item.word, 90).split(/\s*\/\s*/).at(-1).trim())
          .filter(word => /\p{Script=Han}/u.test(word));
        const zh = [...new Set(translations)].slice(0, 2).join('、');
        const synonymTerms = [...new Set((sense.synonyms || []).map(word => clean(word, 90)).filter(word => termPattern.test(word)))].slice(0, 24);
        entries.push({ id: entries.length, group, order, text, part, headword, zh, synonymTerms,
          ...(pronunciation.length ? { pronunciations: pronunciation } : {}),
          example: clean((sense.examples || []).slice(0, 3).join(' '), 400), synonyms: clean((sense.synonyms || []).join(' '), 300),
          source, rare: rare.test(`${(sense.tags || []).join(' ')} ${text.slice(0, 80)}`) });
      }
      for (const sub of sense.subsenses || []) addSense(sub, part, group, order + 0.5, pronunciation);
    }
  }

  const irregular = { ran: 'run', went: 'go', gone: 'go', took: 'take', taken: 'take', held: 'hold', gave: 'give', given: 'give', saw: 'see', seen: 'see', bought: 'buy', thought: 'think', caught: 'catch', made: 'make', fell: 'fall', felt: 'feel', left: 'leave', wrote: 'write', written: 'write' };
  function alternatives(term) {
    if (term.includes(' ')) return [];
    if (Object.hasOwn(irregular, term)) return [irregular[term]];
    if (term.endsWith('ies')) return [term.slice(0, -3) + 'y'];
    if (term.endsWith('ing') && term.length > 4) {
      const stem = term.slice(0, -3);
      return [stem + 'e', /([^aeiou])\1$/.test(stem) ? stem.slice(0, -1) : stem, stem];
    }
    if (term.endsWith('ed') && term.length > 3) {
      const stem = term.slice(0, -2);
      return [stem + 'e', /([^aeiou])\1$/.test(stem) ? stem.slice(0, -1) : stem, stem];
    }
    if (term.endsWith('s') && !term.endsWith('ss')) return [term.slice(0, -1), ...(term.endsWith('es') ? [term.slice(0, -2)] : [])];
    return [];
  }

  const stop = new Set('a an and are as at be been being but by can could did do does for from had has have he her here him his how i if in into is it its may me might my of on one or other our out shall she should so some than that the their them then there these they this those through to too up us use was we were what when where which who will with would you your something someone thing make act instance state process quality'.split(' '));
  const tokens = text => normalize(text).match(/[a-z][a-z'-]*/g) || [];
  function root(word) {
    const stem = word.replace(/'s$/, '');
    if (stem.length > 4 && stem.endsWith('ies')) return stem.slice(0, -3) + 'y';
    return stem.length > 4 && stem.endsWith('s') && !stem.endsWith('ss') ? stem.slice(0, -1) : stem;
  }
  const keywords = (text, excluded) => new Set(tokens(text).filter(word => !stop.has(word) && !excluded.has(word)).map(root));
  const groups = [
    'river stream water shore slope embankment waterside lake edge', 'money account financial bank deposit loan credit cash fund',
    'price payment pay cost fee money dollar bill charge purchase', 'battery electricity electrical energy charge power voltage volt recharge',
    'computer software program programming code application script execute process command algorithm', 'race jog sprint running athlete runner run foot track',
    'trial legal court accuse accusation offense crime arrest criminal indictment', 'attack assault enemy military troop soldier raid advance',
    'light lamp illumination bulb brightness glow visible illuminate shine', 'weight heavy lightweight mass load burden weighed',
    'sound audio noise volume loud hearing voice music', 'stable calibration sensor instrument measure measurement accuracy readings reading adjustment',
    'business company staff team organize operate manage administration operation', 'road car vehicle drive driving driver motor truck wheel',
    'spring season summer autumn winter months warmer blossom', 'coil elastic spring compression recoil metal bounce' 
  ].map(group => new Set(group.split(' ').map(root)));

  const chineseTopics = [
    [/河岸|河边|河畔|河流|堤岸|湖边|水边/, 'river stream shore slope embankment waterside lake'],
    [/银行|贷款|存款|取款|账户|信贷/, 'money account financial deposit loan credit cash fund'],
    [/收费|收取.{0,8}费|费用|付费|付款|价格|账单/, 'price payment pay cost fee money dollar bill purchase'],
    [/充电|电池|电量|电压|电荷/, 'battery electricity electrical energy power voltage volt recharge'],
    [/起诉|指控|控告|犯罪|法庭/, 'trial legal court accuse accusation offense crime arrest indictment'],
    [/冲锋|冲向|袭击|进攻/, 'attack assault enemy military soldier raid advance'],
    [/跑步|赛跑|慢跑|短跑|跑者/, 'race jog sprint running athlete runner foot track'],
    [/经营|运营|管理|开办/, 'business company organize operate manage administration'],
    [/程序|软件|代码|运行命令/, 'computer software program programming code application script execute command'],
    [/校准|测量|标定|传感器/, 'calibration sensor instrument measure measurement accuracy adjustment']
  ].map(([pattern, words]) => [pattern, keywords(words, new Set())]);

  function glosses(value) {
    return (value || '').replace(/\([^)]*\)|（[^）]*）/g, '').match(/\p{Script=Han}{2,18}/gu) || [];
  }

  function rank(entries, term, context, start, parts, evidence = {}) {
    const all = tokens(context);
    const target = tokens(term);
    const aligns = index => target.every((word, offset) => all[index + offset] === word);
    const position = Number.isInteger(start) ? tokens(context.slice(0, start)).length : all.findIndex((_, index) => aligns(index));
    if (!target.length || position < 0 || (!parts && !aligns(position))) return { entries, match: context ? 'uncertain' : 'common' };
    const end = parts ? tokens(context.slice(0, parts.at(-1).end)).length : position + target.length;
    const excluded = new Set([...target, ...entries.flatMap(item => tokens(item.headword))]);
    const window = all.slice(Math.max(0, position - 12), end + 12).join(' ');
    const cues = keywords(window, excluded);
    const sentenceCues = keywords(context, excluded);
    const nearbyCues = keywords(evidence.nearby || '', excluded);
    const topicCues = keywords(evidence.topic || '', excluded);
    const previous = all[position - 1];
    const next = all[end];
    const phrase = target.length > 1;
    const verbSlot = /^(?:to|can|could|will|would|shall|should|must|may|might|please|i|you|he|she|we|they)$/.test(previous)
      || /^(?:me|him|us|them)$/.test(next);
    const currency = /\b(?:dollars?|euros?|yuan|cents?|pounds sterling)\b|[$£€¥]\s*\d/i.test(context);
    const hints = new Map(entries.map(item => [item.id, keywords(`${item.text} ${item.example} ${item.synonyms}`, excluded)]));
    const definitions = new Map(entries.map(item => [item.id, keywords(item.text, excluded)]));
    const frequencies = new Map();
    for (const terms of hints.values()) {
      for (const word of terms) frequencies.set(word, (frequencies.get(word) || 0) + 1);
    }
    const signal = (words, terms) => {
      let score = 0;
      for (const word of words) {
        if (terms.has(word)) score += 1.5 + Math.log(entries.length / frequencies.get(word));
      }
      return score;
    };
    const domains = words => groups.filter(group => [...words].some(word => group.has(word)));
    const domainSignal = (active, terms) => active.filter(group => [...terms].some(word => group.has(word))).length * 0.9;
    const localDomains = domains(cues), nearbyDomains = domains(nearbyCues), topicDomains = domains(topicCues);
    const translated = evidence.chinese || '';
    const glossMatches = new Map(entries.map(item => [item.id, glosses(item.zh).filter(word => translated.includes(word))]));
    const glossFrequency = new Map();
    for (const words of glossMatches.values()) {
      for (const word of new Set(words)) glossFrequency.set(word, (glossFrequency.get(word) || 0) + 1);
    }
    const chineseDomains = chineseTopics.filter(([pattern]) => pattern.test(translated)).map(([, group]) => group);
    const videoDomains = chineseTopics.filter(([pattern]) => pattern.test(evidence.topic || '')).map(([, group]) => group);
    const ranked = entries.map(item => {
      const terms = hints.get(item.id);
      let score = signal(cues, terms) + domainSignal(localDomains, terms) + 0.35 * signal([...sentenceCues].filter(word => !cues.has(word)), terms);
      const field = specialist.exec(item.text)?.[1]?.toLowerCase();
      if (field && !sentenceCues.has(field) && !nearbyCues.has(field)) score -= 2;
      if (item.rare) score -= 0.6;
      const complement = phrase && /^\((?:usually |often )?(?:with|followed by) ([a-z]+)\)/i.exec(item.text)?.[1];
      if (complement) score += complement.toLowerCase() === next ? 0.6 : -1.2;
      if (currency && ['payment', 'price', 'fee', 'money', 'cost'].some(word => terms.has(word))) score += 6;
      if (verbSlot) score += item.part === 'verb' ? 4 : -2;
      if (item.part === 'noun' && /^(?:a|an|the|my|your|their|our|his|her|its|this|that)$/.test(previous)) score += 1;
      if (item.part === 'verb' && /^(?:a|an|the|my|your|their|our|his|her|its)$/.test(next)) score += 1;
      const nearby = Math.min(2.6, signal(nearbyCues, terms) * 0.28 + domainSignal(nearbyDomains, terms) * 0.38)
        + Math.min(1.1, signal(nearbyCues, definitions.get(item.id)) * 0.28);
      const topic = Math.min(0.7, signal(topicCues, terms) * 0.12 + domainSignal(topicDomains, terms) * 0.12
        + domainSignal(videoDomains, definitions.get(item.id)) * 0.3);
      const zhMatch = glossMatches.get(item.id).some(word => glossFrequency.get(word) < entries.length);
      const zhTopic = chineseDomains.some(group => [...definitions.get(item.id)].some(word => group.has(word)));
      const chinese = (zhMatch ? 2.4 : 0) + (zhTopic ? 1.05 : 0);
      return { item, sentence: score, nearby, topic, chinese };
    });
    const sentenceBest = Math.max(...ranked.map(row => row.sentence));
    const nearbyBest = Math.max(...ranked.map(row => row.nearby));
    for (const row of ranked) {
      if (nearbyBest - row.nearby >= 2.1) row.chinese = Math.min(0.7, row.chinese);
      const secondary = row.nearby + row.topic + row.chinese;
      row.score = row.sentence + (sentenceBest - row.sentence >= 4 ? Math.min(1.1, secondary) : secondary);
    }
    ranked.sort((a, b) => b.score - a.score);
    const [first, second] = ranked;
    const clear = first && first.score - (second?.score || 0) >= 0.7 && first.sentence + first.nearby + first.chinese >= 1.5;
    return { entries: ranked.map(row => row.item), match: clear ? 'context' : 'uncertain',
      sentenceScores: new Map(ranked.map(row => [row.item.id, row.sentence])),
      chineseLead: Boolean(clear && first.chinese > (second?.chinese || 0)) };
  }

  function select(entries, chosen, preferred = []) {
    const first = entries.find(item => item.id === chosen) || entries[0];
    if (!first) return [];
    const priority = item => (item.group !== first.group ? 2 : 0) + (item.part === first.part ? 0.9 : 0)
      + (item.zh ? 0.55 : 0) - Math.log1p(item.order || 0) * 0.9;
    const common = [...entries].sort((a, b) => priority(b) - priority(a));
    const order = [...preferred.map(id => entries.find(item => item.id === id)).filter(Boolean), ...common];
    const selected = [first];
    const excluded = new Set();
    for (const item of order) {
      if (selected.length >= 3) break;
      if (item.rare || selected.some(previous => previous.id === item.id)) continue;
      const terms = keywords(item.text, excluded);
      const repeats = selected.some(previous => {
        if (previous.part !== item.part || terms.size < 2) return false;
        const other = keywords(previous.text, excluded);
        const overlap = [...terms].filter(word => other.has(word)).length;
        return overlap / (terms.size + other.size - overlap) >= 0.68;
      });
      if (!repeats) selected.push(item);
    }
    return selected;
  }

  function label(match) {
    return ({ context: '本句义（自动匹配）', uncertain: '本句义待确认', manual: '本句义（已选）', common: '常见义项', comparison: '对照释义' })[match] || '本句义待确认';
  }

  function related(term, relations = {}, sense) {
    const current = normalize(term);
    const relatedWords = new Map();
    const inflectedWords = new Map();
    const synonyms = new Map();
    const { roots = [], family, forms = [], bases = [] } = relations;
    const relatedPart = sense?.part || '';
    const chosenBase = bases.find(base => normalize(sense?.headword || '') === base.word);

    function add(target, word, part, labels, title = '') {
      const key = normalize(word);
      if (!termPattern.test(key) || (key === current && target !== inflectedWords)) return;
      const code = partCodes[part];
      const row = target.get(key) || { word, part, labels: [], title };
      for (const value of labels.filter(Boolean)) if (!row.labels.includes(value)) row.labels.push(value);
      if (!row.part) row.part = part;
      else if (code && part !== row.part) row.part = '';
      target.set(key, row);
    }

    for (const { word, part, labels } of roots) {
      const name = partNames[partCodes[part]] || '';
      add(relatedWords, word, part, [name + '原形'], [name, ...labels].filter(Boolean).join(' · '));
    }

    const relevantBases = chosenBase ? [chosenBase] : bases.length === 1 ? bases : [];
    const families = [];
    const addFamily = (groups, base, parts) => {
      const codes = parts.length ? parts.map(part => partCodes[part]).filter(Boolean) : Object.keys(groups || {});
      for (const code of new Set(codes)) {
        for (const [word, target] of groups?.[code] || []) families.push({ word, target, base });
      }
    };
    addFamily(family, current, relatedPart ? [relatedPart] : []);
    for (const base of relevantBases) addFamily(base.family, base.word, chosenBase ? [relatedPart] : base.parts);
    const prefixLength = (word, base) => {
      const mismatch = [...word].findIndex((letter, i) => letter !== base[i]);
      return mismatch < 0 ? word.length : mismatch;
    };
    const order = item => (['n', 'v'].includes(item.target) ? 2 : 0) + Math.min(4, prefixLength(item.word, item.base)) * 2;
    families.sort((a, b) => order(b) - order(a) || a.word.length - b.word.length);
    for (const { word, target } of families) {
      // The source has direct lexical pointers. Put word-family spellings first.
      const part = Object.keys(partCodes).find(key => partCodes[key] === target);
      add(relatedWords, word, part, [partNames[target]], '相关词 · Open English Wordnet');
    }

    const exactForms = forms.filter(item => !relatedPart || item.part === relatedPart);
    for (const { word, part, labels } of [...exactForms, ...relevantBases.flatMap(base => base.forms)]) {
      add(inflectedWords, word, part, labels, providerOf(sense) === 'youdao' ? '词形变化 · 有道柯林斯' : '词形变化 · Wiktionary');
    }
    for (const word of sense?.synonymTerms || []) {
      if (normalize(word) !== normalize(sense.headword || '')) add(synonyms, word, relatedPart, []);
    }
    const inflections = [...inflectedWords.values()].sort((a, b) => Number(a.word.includes(' ')) - Number(b.word.includes(' ')));
    return { related: [...relatedWords.values()], inflections, synonyms: [...synonyms.values()], wordnet: families.length > 0 };
  }

  function render(list, senses, match, term) {
    list.replaceChildren();
    for (const [index, item] of senses.entries()) {
      const li = document.createElement('li');
      const heading = document.createElement('div');
      heading.className = 'sense-label';
      heading.textContent = [index ? (isPhrase(term) ? '其他义项' : '其他常见义') : label(match), item.part,
        item.headword && normalize(item.headword) !== normalize(term) ? item.headword : ''].filter(Boolean).join(' · ');
      const en = document.createElement('div');
      en.className = 'sense-en';
      en.lang = 'en';
      en.textContent = item.text;
      const zh = document.createElement('div');
      zh.className = 'sense-zh';
      zh.textContent = item.zh || '中文释义待翻译';
      li.append(heading);
      if (youdaoEdition(item) !== 'concise') li.append(en);
      li.append(zh);
      if (index === 0 || providerOf(item) !== providerOf(senses[0])) {
        const selected = providerOf(item);
        const info = providerInfo(selected);
        const source = document.createElement('a');
        source.href = sourceUrl(item.source, item.headword || term, selected);
        source.target = '_blank';
        source.rel = 'noopener noreferrer';
        source.textContent = `${entryLabel(item)} ↗`;
        li.append(source);
        if (info.license) {
          const terms = document.createElement('a');
          terms.href = info.license;
          terms.target = '_blank';
          terms.rel = 'noopener noreferrer';
          terms.textContent = 'CC BY-SA 4.0';
          li.append(' · ', terms);
        }
      }
      list.append(li);
    }
  }

  return { apiUrl, wordUrl, sourceUrl, provider, providerOf, providerInfo, otherProvider, youdaoEdition, entryLabel, sourceName, youdaoOrigin,
    pageUrl, normalize, isPhrase, coverageNote, queryTerm, senseId, senseSourceId, comparison, searchableDefinitions, lookupKey, lookupCount, frequent,
    parse, alternatives, rank, select, render, related, pronunciations, renderPronunciation, partCodes, partNames };
})();
