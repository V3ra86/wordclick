// Runs in YouTube's page so the isolated extension can verify the player's media.
document.addEventListener('ytw-query-media', event => {
  const player = event.target;
  if (player.id !== 'movie_player') return;
  let id = '';
  try {
    id = player.getVideoData?.()?.video_id || new URL(player.getVideoUrl?.()).searchParams.get('v') || '';
  } catch {}
  player.dispatchEvent(new CustomEvent('ytw-media-id', { detail: /^[\w-]{11}$/.test(id) ? id : '' }));
}, true);
