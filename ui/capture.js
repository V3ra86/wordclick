const desktop = window.desktopBridge.desktop;
const box = document.querySelector('#selection');
const hint = document.querySelector('#capture-hint');
let origin, pending = false;
desktop.screenshot().then(image => { document.querySelector('#screen').src = image; });
const position = event => [Math.max(0, Math.min(innerWidth, event.clientX)), Math.max(0, Math.min(innerHeight, event.clientY))];
function bounds(event) {
  const [x, y] = position(event);
  return [Math.min(origin[0], x), Math.min(origin[1], y), Math.max(origin[0], x), Math.max(origin[1], y)];
}
window.addEventListener('pointerdown', event => {
  if (pending || event.button !== 0) return;
  origin = position(event);
  box.hidden = true;
});
window.addEventListener('pointermove', event => {
  if (!origin) return;
  const [left, top, right, bottom] = bounds(event);
  Object.assign(box.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
  box.hidden = false;
});
window.addEventListener('pointerup', async event => {
  if (!origin) return;
  const [left, top, right, bottom] = bounds(event);
  origin = undefined;
  if (right - left < 8 || bottom - top < 8) { box.hidden = true; return; }
  pending = true;
  try { await desktop.recognize([left / innerWidth, top / innerHeight, right / innerWidth, bottom / innerHeight]); }
  catch { pending = false; hint.textContent = '暂时无法识别，请重新框选。'; }
});
window.addEventListener('keydown', event => { if (event.key === 'Escape') desktop.dismiss(); });
