/**
 * YouTube 軽量ファサード:
 * クリックされるまで iframe を読み込まない。
 * JavaScript が無効な場合は通常のサムネイル付きリンクとして機能する。
 */
document.querySelectorAll<HTMLElement>('.yt-facade').forEach((wrapper) => {
  const link = wrapper.querySelector<HTMLAnchorElement>('.yt-facade-link');
  const videoId = wrapper.dataset.ytId;
  if (!link || !videoId) return;

  const start = Number(wrapper.dataset.ytStart ?? '0');

  link.addEventListener('click', (event) => {
    event.preventDefault();

    const params = new URLSearchParams({
      autoplay: '1',
      rel: '0',
    });
    if (Number.isFinite(start) && start > 0) {
      params.set('start', String(Math.floor(start)));
    }

    const iframe = document.createElement('iframe');
    iframe.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
    iframe.title = 'YouTube 動画プレイヤー';
    iframe.allow =
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.allowFullscreen = true;

    wrapper.replaceChildren(iframe);
  });
});
