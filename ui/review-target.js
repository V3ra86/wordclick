const reviewTarget = (() => {
  const tokens = /[A-Za-z][A-Za-z0-9]*(?:['’–-][A-Za-z0-9]+)*/g;
  const canonical = text => text.toLowerCase().replaceAll('’', "'").replaceAll('–', '-');
  const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

  function matches(context, term) {
    if (!context || !term) return [];
    const wanted = term.trim().split(/\s+/).map(canonical);
    const words = [...context.matchAll(tokens)];
    const ranges = [];
    for (const [index, word] of words.entries()) {
      let end = word.index;
      const found = wanted.every((part, offset) => {
        const next = words[index + offset];
        if (!next || canonical(next[0]) !== part) return false;
        if (offset && !/^\s+$/.test(context.slice(end, next.index))) return false;
        end = next.index + next[0].length;
        return true;
      });
      if (found) ranges.push({ start: word.index, end });
    }
    return ranges;
  }

  function resolve(context, term, start, offsets) {
    if (!context || !term) return;
    if (Array.isArray(offsets)) {
      const wanted = term.trim().split(/\s+/).map(canonical);
      if (wanted.length < 2 || wanted.length !== offsets.length || !Number.isInteger(start) || offsets[0] !== start) return;
      const words = new Map([...context.matchAll(tokens)].map(word => [word.index, word[0]]));
      const parts = [];
      const segment = sentences.segment(context).containing(start);
      if (!segment) return;
      for (const [index, offset] of offsets.entries()) {
        const word = words.get(offset);
        if (!word || canonical(word) !== wanted[index] || offset < (parts.at(-1)?.end ?? start) ||
          offset + word.length > segment.index + segment.segment.length) return;
        parts.push({ start: offset, end: offset + word.length });
      }
      return { start, end: parts.at(-1).end, parts };
    }
    const found = matches(context, term);
    return found.find(range => range.start === start) || (found.length === 1 ? found[0] : undefined);
  }

  function same(a, b) {
    if (!a || a.context !== b.context) return false;
    const left = resolve(a.context, a.term, a.targetStart, a.targetOffsets);
    const right = resolve(b.context, b.term, b.targetStart, b.targetOffsets);
    return left?.start === right?.start && left?.end === right?.end &&
      String(left?.parts?.map(part => part.start) || '') === String(right?.parts?.map(part => part.start) || '');
  }

  function focus(context, term, start, offsets) {
    const target = resolve(context, term, start, offsets);
    if (!target) return !offsets && matches(context, term).length ? { sentence: context, cloze: false } : undefined;
    const segment = sentences.segment(context).containing(target.start);
    const end = segment.index + segment.segment.length;
    const before = context.slice(segment.index, target.start).trimStart();
    const word = context.slice(target.start, target.end);
    const after = context.slice(target.end, end).trimEnd();
    const sentence = before + word + after;
    if (target.parts) {
      const trim = target.start - before.length;
      const parts = target.parts.map(part => ({ start: part.start - trim, end: part.end - trim }));
      const middle = target.parts.slice(1).map((part, index) => context.slice(target.parts[index].end, part.start)).join(' ');
      return { sentence, before, word: target.parts.map(part => context.slice(part.start, part.end)).join(' '), after,
        parts, cloze: /[A-Za-z0-9]/.test(before + middle + after) };
    }
    return { sentence, before, word, after, cloze: /[A-Za-z0-9]/.test(before + after) };
  }

  return { tokens, matches, resolve, same, focus };
})();
