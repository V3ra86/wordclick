const youdaoDictionary = (() => {
  const provider = 'youdao';
  const rows = value => Array.isArray(value) ? value : [];
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const past = new Set(['went', 'ran', 'saw', 'took', 'gave', 'wrote', 'fell']);
  const participles = new Set(['gone', 'seen', 'taken', 'given', 'written', 'fallen']);

  function plain(value, limit = 900) {
    if (typeof value !== 'string') return '';
    return value.replace(/<br\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, code) => {
      if (code[0] !== '#') return entities[code.toLowerCase()] || match;
      const hex = code[1].toLowerCase() === 'x';
      const value = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : match;
    }).replace(/\s+/g, ' ').trim().slice(0, limit);
  }

  function parts(value) {
    const pos = String(value || '').toUpperCase();
    if (/^(?:V(?:-|$)|VERB$|PHRASAL VERB$|AUX(?:-|$))/.test(pos)) return 'verb';
    if (/^(?:N(?:-|$)|NOUN$)/.test(pos)) return 'noun';
    if (/^ADJ/.test(pos)) return 'adjective';
    if (/^ADV/.test(pos)) return 'adverb';
    return ({ PREP: 'preposition', CONJ: 'conjunction', PRON: 'pronoun', DET: 'determiner', INTERJ: 'interjection',
      EXCLAM: 'interjection', PHRASE: 'phrase', COMB: 'combining form', NUM: 'numeral', MODAL: 'verb' })[pos] || '';
  }

  function pair(value) {
    const content = plain(value, 1700);
    const firstHan = content.search(/\p{Script=Han}/u);
    if (firstHan < 0) return { text: content, zh: '' };
    const before = content.slice(0, firstHan);
    const left = before.replace(/[（(【\[]\s*$/, '').trimEnd();
    return { text: left, zh: content.slice(left.length).trim() };
  }

  function word(value) {
    return dictionary.normalize(dictionary.queryTerm(value));
  }

  function formLabels(base, form, part) {
    if (part === 'noun' && form.endsWith('s')) return ['复数'];
    if (part === 'adjective' || part === 'adverb') {
      if (form.endsWith('est')) return ['最高级'];
      if (form.endsWith('er')) return ['比较级'];
    }
    if (part === 'verb') {
      if (form.endsWith('ing')) return ['现在分词'];
      if (form.endsWith('ed')) return ['过去式', '过去分词'];
      if (form.endsWith('s') && dictionary.alternatives(form).includes(base)) return ['第三人称单数'];
      if (dictionary.alternatives(form).includes(base)) {
        if (past.has(form)) return ['过去式'];
        if (participles.has(form)) return ['过去分词'];
      }
    }
    return ['词形'];
  }

  function parseSupplement(data, term) {
    const matches = (headword, part) => headword && (headword === term ||
      (part === 'noun' && term.endsWith('s') && dictionary.alternatives(term).includes(headword)));
    const concise = rows(data?.ec?.word);
    const english = data?.ee?.source?.name === 'WordNet' ? data.ee.word : null;
    const headwordOf = entry => word(entry?.['return-phrase']?.l?.i);
    const glosses = concise.flatMap(entry => rows(entry.trs).flatMap(row => rows(row.tr).flatMap(sense =>
      rows(sense?.l?.i).flatMap(value => {
        const match = /^([a-z]+)\.\s*(.+)$/i.exec(plain(value));
        const part = match && parts(match[1]);
        const headword = headwordOf(entry);
        if (!part || !matches(headword, part) || !/\p{Script=Han}/u.test(match[2])) return [];
        return [{ headword, part, zh: match[2] }];
      }))));
    const englishHeadword = headwordOf(english);
    const definitions = rows(english?.trs).flatMap(group => {
      const part = parts(String(group?.pos || '').replace(/\.$/, ''));
      if (!part || !matches(englishHeadword, part)) return [];
      return rows(group.tr).flatMap(sense => {
        const text = plain(sense?.l?.i);
        if (!/[a-z]{2}/i.test(text)) return [];
        const example = rows(sense.exam?.i?.f?.l).slice(0, 3).map(item => plain(item?.i, 200)).join(' ').trim();
        const synonymTerms = rows(sense['similar-words']).map(item => word(item?.similar)).filter(Boolean).slice(0, 24);
        return [{ part, headword: englishHeadword, text, example, synonymTerms, synonyms: synonymTerms.join(' ') }];
      });
    });
    const senses = definitions.length ? definitions.map(item => {
      const candidates = glosses.filter(gloss => gloss.headword === item.headword && gloss.part === item.part);
      const soleSense = definitions.filter(entry => entry.part === item.part).length === 1;
      const zh = soleSense && candidates.length === 1 && !/[,，;；、]/.test(candidates[0].zh) ? candidates[0].zh : '';
      return { ...item, zh, edition: 'wordnet', ...(zh ? { conciseChinese: true } : {}) };
    }) : glosses.map(item => ({ ...item, text: item.zh, edition: 'concise' }));
    return senses.slice(0, 60).map((item, id) => {
      const phonetics = concise.find(entry => headwordOf(entry) === item.headword);
      const pronunciations = dictionary.pronunciations([
        { type: 'ipa', text: phonetics?.ukphone && `/${plain(phonetics.ukphone, 80)}/`, tags: ['British'] },
        { type: 'ipa', text: phonetics?.usphone && `/${plain(phonetics.usphone, 80)}/`, tags: ['American'] }
      ]);
      return { ...item, id, group: 0, order: id, provider, source: dictionary.wordUrl(item.headword, provider), pronunciations };
    });
  }

  function parse(data, term) {
    const entries = [], roots = [], inflections = [];
    const seen = new Set();
    const exact = rows(data?.collins?.collins_entries).filter(group => word(group?.headword) === term);
    const primary = data?.collins_primary;
    const primaryWord = word(primary?.words?.word);
    const categories = rows(primary?.gramcat);
    const formOf = /\b(?:past tense|present participle|past participle|plural|comparative|superlative)\s+of\b/i;

    function pronunciation(phonetic, category) {
      const tags = /^EN-GB/i.test(category?.audio || '') ? ['British'] : /^EN-US/i.test(category?.audio || '') ? ['American'] : [];
      return dictionary.pronunciations([
        { type: 'ipa', text: phonetic && `/${plain(phonetic, 80).replace(/^\/|\/$/g, '')}/`, tags },
        { type: 'audio', text: category?.audiourl, tags }
      ]);
    }

    function addSense({ text, zh }, part, group, order, sounds, examples) {
      if (!/[a-z]{2}/i.test(text) || (!part && formOf.test(text))) return;
      const key = `${part}|${dictionary.normalize(text)}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({ id: entries.length, group, order, text: text.slice(0, 900), zh: zh.slice(0, 900), part, headword: term,
        example: examples.map(value => plain(value, 200)).filter(Boolean).join(' ').slice(0, 400), synonyms: '', synonymTerms: [],
        source: dictionary.wordUrl(term, provider), provider, pronunciations: sounds,
        rare: /\b(?:archaic|obsolete|rare|dated)\b/i.test(text.slice(0, 95)) });
    }

    for (const [group, block] of exact.entries()) {
      let order = 0;
      for (const row of rows(block.entries?.entry)) {
        for (const sense of rows(row?.tran_entry)) {
          const part = parts(sense?.pos_entry?.pos);
          const category = primaryWord === term && categories.find(item => parts(item.partofspeech) === part);
          addSense(pair(sense?.tran), part, group, order++, pronunciation(category?.pronunciation || block.phonetic, category),
            rows(sense?.exam_sents?.sent).slice(0, 3).map(example => example?.eng_sent));
        }
      }
    }

    const hasExact = entries.length > 0;
    for (const [group, category] of categories.entries()) {
      const part = parts(category?.partofspeech);
      if (!part || !primaryWord || dictionary.isPhrase(primaryWord) !== dictionary.isPhrase(term)) continue;
      const forms = rows(category.forms).map(item => word(item?.form)).filter(value => value && value !== primaryWord);
      if (primaryWord !== term && forms.includes(term)) {
        roots.push({ word: primaryWord, part, labels: formLabels(primaryWord, term, part) });
      } else if (primaryWord === term) {
        for (const value of new Set(forms)) inflections.push({ word: value, part, labels: formLabels(term, value, part) });
        if (!hasExact) {
          const sounds = pronunciation(category.pronunciation, category);
          for (const [order, sense] of rows(category.senses).entries()) {
            addSense({ text: plain(sense?.definition), zh: plain(sense?.word) }, part, group, order, sounds,
              rows(sense?.examples).slice(0, 3).map(example => example?.example));
          }
        }
      }
    }
    return { entries: dictionary.isPhrase(term) ? entries : entries.slice(0, 60), forms: [], roots, inflections,
      supplemental: entries.length ? [] : parseSupplement(data, term) };
  }

  return { parse };
})();
