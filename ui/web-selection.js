// Executed in the page frame that supplied the context-menu selection.
function readWebSelection() {
  const selection = globalThis.getSelection();
  if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const element = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const inline = display => display.startsWith('inline') || display === 'contents';
  const block = node => {
    let current = element(node);
    while (current && current !== document.documentElement) {
      if (current === document.body || !inline(getComputedStyle(current).display)) return current;
      current = current.parentElement;
    }
    return null;
  };
  const start = block(range.startContainer);
  const privateText = node => node.isContentEditable || node.matches('input, textarea, select');
  if (!start || start !== block(range.endContainer) || document.designMode === 'on' ||
    privateText(element(range.startContainer)) || privateText(element(range.endContainer))) return null;
  const selected = selection.toString();
  const before = document.createRange();
  before.selectNodeContents(start);
  before.setEnd(range.startContainer, range.startOffset);
  const after = document.createRange();
  after.selectNodeContents(start);
  after.setStart(range.endContainer, range.endOffset);
  return { before: readSide(before, true), selected, after: readSide(after, false), url: location.href };

  function readSide(side, beforeSelection) {
    const chunks = [];
    function visit(node) {
      if (!side.intersectsNode(node)) return;
      if (node.nodeType === Node.TEXT_NODE) {
        const from = node === side.startContainer ? side.startOffset : 0;
        const to = node === side.endContainer ? side.endOffset : node.length;
        chunks.push(node.data.slice(from, to));
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches('script, style, template, noscript')) return;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility !== 'visible' || style.contentVisibility === 'hidden' || style.opacity === '0') return;
      if (node !== start && (privateText(node) || (!inline(style.display) && node.tagName !== 'BR'))) {
        chunks.push('\0');
        return;
      }
      if (node.tagName === 'BR') chunks.push('\n');
      else for (const child of node.childNodes) visit(child);
    }
    visit(start);
    const segments = chunks.join('').split('\0');
    return beforeSelection ? segments.at(-1).slice(-1000) : segments[0].slice(0, 1000);
  }
}
