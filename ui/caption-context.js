const captionContext = (() => {
  const endMark = /[.!?。！？][”’"')\]]*$/;

  function append(text, next) {
    if (!text) return { text: next, offset: 0 };
    const left = [...text.matchAll(/\S+/g)];
    const right = [...next.matchAll(/\S+/g)];
    for (let length = Math.min(left.length, right.length, 14); length > 0; length--) {
      const suffix = left.slice(-length);
      if (length === 1 && right.length !== 1 && left.length !== 1) continue;
      if (!suffix.every((word, index) => word[0].toLowerCase() === right[index][0].toLowerCase())) continue;
      const offset = suffix[0].index;
      return { text: text + next.slice(right[length - 1].index + right[length - 1][0].length), offset };
    }
    const offset = text.length + 1;
    return { text: `${text} ${next}`, offset };
  }

  function evidence(caption, observed) {
    if (!caption.videoId) return {};
    const target = caption.context.toLowerCase();
    const distinct = new Set();
    const context = observed.filter(item => item.videoId === caption.videoId && Math.abs(item.time - caption.time) <= 150)
      .sort((a, b) => Math.abs(a.time - caption.time) - Math.abs(b.time - caption.time))
      .filter(item => {
        const text = item.context.toLowerCase();
        if (text.length < 8 || target.includes(text) || text.includes(target) || distinct.has(text)) return false;
        distinct.add(text);
        return true;
      });
    const near = context.filter(item => Math.abs(item.time - caption.time) <= 14).slice(0, 4);
    const sections = new Set();
    const earlier = context.filter(item => {
      if (item.time >= caption.time - 14) return false;
      const section = Math.floor((caption.time - item.time) / 25);
      if (sections.has(section)) return false;
      sections.add(section);
      return true;
    }).slice(0, 4);
    const lines = items => items.sort((a, b) => a.time - b.time).map(item => item.context.slice(0, 210));
    return { nearby: lines(near).join('\n'), topic: [caption.title?.slice(0, 180), ...lines(earlier)].filter(Boolean).join('\n') };
  }

  function create() {
    let cues = [], lastTime, sequence = 0;
    const close = (cue, time) => { if (cue && cue.end === null) cue.end = time; };
    const contiguous = (left, right) => right.start - (left.end ?? right.start) <= 0.95;

    function reset() {
      cues = [];
      lastTime = undefined;
    }

    function observe(text, time) {
      if (lastTime !== undefined && (time < lastTime - 0.12 || time - lastTime > 1.6)) reset();
      lastTime = time;
      const previous = cues.at(-1);
      if (text && previous?.text === text && previous.end === null) return previous.id;
      close(previous, time);
      if (!text) return;
      const cue = { id: ++sequence, text, start: time, end: null };
      cues.push(cue);
      if (cues.length > 16) cues.shift();
      return cue.id;
    }

    function around(id, term, start, offsets) {
      const index = cues.findIndex(cue => cue.id === id);
      if (index < 0) return;
      const selected = cues[index];
      const exact = reviewTarget.resolve(selected.text, term, start, offsets);
      if (!exact) return;
      let first = index, last = index;
      while (first > Math.max(0, index - 2) && selected.start - cues[first - 1].start <= 8 && contiguous(cues[first - 1], cues[first])) first--;
      while (last < Math.min(cues.length - 1, index + 2) && cues[last + 1].start - selected.start <= 8 && contiguous(cues[last], cues[last + 1])) last++;
      let text = '';
      const regions = [];
      for (const cue of cues.slice(first, last + 1)) {
        const joined = append(text, cue.text);
        text = joined.text;
        regions.push({ cue, start: joined.offset, end: text.length });
      }
      const offset = regions[index - first].start + exact.start;
      const joinedOffsets = exact.parts?.map(part => regions[index - first].start + part.start);
      const word = reviewTarget.resolve(text, term, offset, joinedOffsets);
      if (!word || word.start !== offset) return;
      const focus = reviewTarget.focus(text, term, offset, joinedOffsets);
      if (!focus?.word || focus.sentence.length > 800) return;
      const from = offset - focus.before.length;
      const to = from + focus.sentence.length;
      const covered = regions.filter(region => region.start < to && region.end > from);
      const firstCue = covered[0].cue;
      const lastCue = covered.at(-1).cue;
      return { context: focus.sentence, targetStart: focus.before.length,
        ...(focus.parts ? { targetOffsets: focus.parts.map(part => part.start) } : {}),
        clipStart: firstCue.start, clipEnd: lastCue.end,
        extended: firstCue.id !== id || lastCue.id !== id, complete: endMark.test(focus.sentence) };
    }

    return { observe, around, reset };
  }

  return { create, evidence };
})();
