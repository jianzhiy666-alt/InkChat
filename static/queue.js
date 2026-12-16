import {
  collectReviewItems,
  groupReviewItems,
  reviewCounts,
  unresolvedReviewCount,
} from './review-data.js?v=review7';

const STATE_LABEL = {pending: '待补充题干', again: '待复习', known: '已掌握'};

export function initQueue({ getState, getSessionId, openItem }) {
  const pins = new WeakMap();
  const dialog = document.getElementById('review-list');
  const itemsEl = document.getElementById('review-items');
  const titleEl = document.getElementById('review-list-title');
  const topBtn = document.getElementById('review-open');
  const sideBtn = document.getElementById('review-side');
  const sideCount = document.getElementById('review-side-count');
  const searchEl = document.getElementById('review-search');
  let scope = 'current';
  let status = 'all';
  let query = '';
  let scheduled = false;
  let restoreFilters = false;
  let listScroll = 0;

  const state = () => getState?.() || null;
  const sessionId = () => getSessionId?.() || state()?.currentId || '';

  function collect(activeScope = scope, activeStatus = status, activeQuery = query) {
    return collectReviewItems({
      state: state(),
      sessionId: sessionId(),
      scope: activeScope,
      status: activeStatus,
      query: activeQuery,
    });
  }

  function refreshEntry() {
    const open = unresolvedReviewCount(collect('current', 'all', ''));
    if (topBtn) {
      topBtn.textContent = '待复习 ' + open;
      topBtn.title = '打开复习中心 · 当前会话';
      topBtn.setAttribute('aria-label', '待复习 ' + open + ' 条，打开复习中心');
      topBtn.hidden = open === 0;
    }
    if (sideBtn) {
      sideBtn.setAttribute('aria-label', '复习中心' + (open ? '，当前会话有待复习 ' + open + ' 条' : ''));
      sideBtn.title = '查看当前会话与全部会话的复习条目';
    }
    if (sideCount) sideCount.textContent = open ? String(open) : '';
  }

  function render() {
    if (!dialog || !itemsEl) return;
    const base = collect(scope, 'all', query);
    const counts = reviewCounts(base);
    const items = status === 'all' ? base : base.filter(item => item.state === status);
    if (titleEl) {
      titleEl.textContent = scope === 'current' ? '复习中心 · 当前会话' : '复习中心 · 全部会话';
    }
    dialog.querySelectorAll('[data-review-scope]').forEach(button => {
      button.setAttribute('aria-pressed', button.dataset.reviewScope === scope ? 'true' : 'false');
    });
    dialog.querySelectorAll('[data-review-status]').forEach(button => {
      const key = button.dataset.reviewStatus;
      const count = key === 'all' ? counts.all : counts[key];
      const label = key === 'all' ? '全部' : STATE_LABEL[key];
      button.textContent = label + (count ? ' ' + count : '');
      button.setAttribute('aria-pressed', key === status ? 'true' : 'false');
    });
    if (searchEl && searchEl.value !== query) searchEl.value = query;

    itemsEl.textContent = '';
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'review-empty';
      if (query) empty.textContent = '没有匹配的题干或会话名。';
      else if (status !== 'all') empty.textContent = '这个状态下还没有条目。';
      else if (scope === 'current') empty.textContent = '当前会话还没有复习条目。点解答底部的“加入复习”收藏。';
      else empty.textContent = '还没有复习条目。点解答底部的“加入复习”收藏。';
      itemsEl.appendChild(empty);
      return;
    }
    for (const group of groupReviewItems(items, sessionId())) {
      const section = document.createElement('section');
      section.className = 'review-group';
      const heading = document.createElement('h2');
      heading.className = 'review-group-title';
      heading.textContent = group.isCurrentSession ? '当前会话' : group.sessionTitle;
      section.appendChild(heading);
      for (const item of group.items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'review-item';
        button.dataset.noteId = item.noteId;
        button.dataset.sessionId = item.sessionId;
        const main = document.createElement('span');
        main.className = 'review-item-main';
        const prompt = document.createElement('span');
        prompt.className = 'review-item-prompt' + (item.prompt ? '' : ' pending');
        prompt.textContent = item.prompt || '待补充题干';
        const meta = document.createElement('span');
        meta.className = 'review-item-meta';
        const source = item.isCurrentSession ? '当前会话' : item.sessionTitle;
        meta.textContent = `${source} · 回答 ${item.version + 1}${item.legacy ? ' · 旧记录' : ''}`;
        main.append(prompt, meta);
        const badge = document.createElement('span');
        badge.className = 'review-item-state state-' + item.state;
        badge.textContent = STATE_LABEL[item.state] || '';
        button.append(main, badge);
        button.addEventListener('click', () => {
          // Remember the filter and list position so the next open after the source popup
          // returns to the same review slice instead of silently resetting to current/all.
          restoreFilters = true;
          listScroll = itemsEl.scrollTop;
          window.dispatchEvent(new Event('inkchat:review-entry'));
          dialog.close();
          openItem?.(item);
        });
        section.appendChild(button);
      }
      itemsEl.appendChild(section);
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      refreshEntry();
      if (dialog?.open) render();
    });
  }

  function openList(nextScope = 'current') {
    if (!dialog) return;
    if (!restoreFilters) {
      scope = nextScope === 'all' ? 'all' : 'current';
      status = 'all';
      query = '';
      listScroll = 0;
    }
    restoreFilters = false;
    render();
    refreshEntry();
    if (!dialog.open) dialog.showModal();
    requestAnimationFrame(() => { if (itemsEl) itemsEl.scrollTop = listScroll; });
  }

  // Kept for compatibility with pin buttons; collectors no longer depend on a live DOM pin.
  function register(n, b) {
    pins.set(n, b);
    schedule();
  }

  document.querySelectorAll('[data-review-scope]').forEach(button => {
    button.addEventListener('click', () => {
      scope = button.dataset.reviewScope === 'all' ? 'all' : 'current';
      render();
    });
  });
  document.querySelectorAll('[data-review-status]').forEach(button => {
    button.addEventListener('click', () => {
      status = button.dataset.reviewStatus || 'all';
      render();
    });
  });
  searchEl?.addEventListener('input', () => {
    query = searchEl.value || '';
    render();
  });
  document.getElementById('review-close')?.addEventListener('click', () => dialog?.close());
  topBtn?.addEventListener('click', () => {
    window.dispatchEvent(new Event('inkchat:review-open'));
    openList('current');
  });
  sideBtn?.addEventListener('click', () => {
    window.dispatchEvent(new Event('inkchat:review-open'));
    openList('current');
  });

  window.addEventListener('inkchat:saved', schedule);
  window.addEventListener('inkchat:session', schedule);
  refreshEntry();

  return { register, refresh: schedule, openList, collect };
}
