import {initQueue} from './queue.js?v=night2';
import {
  REVIEW_PROMPT_MAX,
  isReviewItem,
  promptHint,
  promptLeaksAnswer,
  promptOf,
  isGenericPrompt,
  reviewStateOf,
} from './review-data.js?v=night2';

export {promptOf} from './review-data.js?v=night2';

export function initReview({getLog, getState, getSessionId, save, clampPopup, onAgain, onKnown, openItem}) {
  const queue = initQueue({getState, getSessionId, openItem});
  const $ = id => document.getElementById(id);
  const row = $('prompt-row');
  const valueEl = $('prompt-value');
  const editBtn = $('prompt-edit');
  const form = $('prompt-form');
  const input = $('prompt-input');
  const gradeBox = $('self-grade');
  const againBtn = $('grade-again');
  const knownBtn = $('grade-known');
  const undoBtn = $('grade-undo');
  const addRow = $('review-add-row');
  const addBtn = $('review-add');
  const addHint = $('review-add-hint');

  let current = null;
  let undoNote = null, undoState = 'again';
  let practice = false;
  let revealed = false;

  if (input) input.maxLength = REVIEW_PROMPT_MAX;

  const syncGrade = () => {
    const show = !!current && practice && revealed;
    if (gradeBox) gradeBox.hidden = !show;
    if (current) {
      againBtn?.setAttribute('aria-pressed', current.reviewState === 'again' ? 'true' : 'false');
      knownBtn?.setAttribute('aria-pressed', current.reviewState === 'known' ? 'true' : 'false');
    } else {
      againBtn?.setAttribute('aria-pressed', 'false');
      knownBtn?.setAttribute('aria-pressed', 'false');
    }
    clampPopup?.();
  };

  const syncAdd = () => {
    if (!addRow || !addBtn) return;
    addRow.hidden = !current;
    if (!current) return;
    const item = isReviewItem(current);
    const prompt = promptOf(current);
    addBtn.disabled = false;
    if (item && prompt) {
      addBtn.textContent = '已加入复习';
      addBtn.disabled = true;
    } else if (item) {
      addBtn.textContent = '补充题干';
    } else {
      addBtn.textContent = '加入复习';
    }
    if (addHint) {
      if (item && prompt) {
        addHint.textContent = reviewStateOf(current) === 'known' ? '已掌握' : '已加入复习';
      } else {
        addHint.textContent = prompt ? '' : promptHint(current);
      }
    }
  };

  const exitEdit = () => {
    if (form) form.hidden = true;
    if (editBtn) editBtn.hidden = false;
  };

  const render = () => {
    const text = current ? promptOf(current) : '';
    // 默写时绝不回退到含答案的引文；缺独立题干就明确引导补充。
    if (row) row.hidden = !current;
    if (valueEl) {
      const guide = !text && practice;
      valueEl.hidden = !text && !practice;
      valueEl.textContent = text || (guide ? '还没有独立题干，点右侧“补充题干”。' : '');
      valueEl.classList.toggle('prompt-guide', !!guide);
    }
    if (editBtn) {
      editBtn.hidden = false;
      editBtn.textContent = text ? '编辑题干' : '补充题干';
    }
    syncAdd();
    syncGrade();
  };

  const show = n => {
    current = n || null;
    exitEdit();
    if (input) {
      input.value = '';
      input.setCustomValidity('');
    }
    render();
  };

  const reset = () => {
    current = null;
    practice = false;
    revealed = false;
    exitEdit();
    if (input) {
      input.value = '';
      input.setCustomValidity('');
    }
    render();
  };

  const setPractice = (active, revealedNow) => {
    practice = !!active;
    revealed = !!revealedNow;
    if (practice) exitEdit();
    render();
  };

  function editPrompt() {
    if (!current) return;
    if (input) {
      input.value = current.promptOverride || promptOf(current);
      input.setCustomValidity('');
    }
    if (valueEl) valueEl.hidden = true;
    if (editBtn) editBtn.hidden = true;
    if (row) row.hidden = false;
    if (form) form.hidden = false;
    input?.focus();
    clampPopup?.();
  }

  editBtn?.addEventListener('click', editPrompt);

  input?.addEventListener('input', () => {
    input.setCustomValidity('');
  });

  form?.addEventListener('submit', event => {
    event.preventDefault();
    if (!current) return;
    const text = (input?.value || '').trim().slice(0, REVIEW_PROMPT_MAX);
    if (!text) {
      input?.setCustomValidity('请填写题干内容');
      input?.reportValidity();
      return;
    }
    if (isGenericPrompt(text)) {
      input?.setCustomValidity('请补成完整、独立的问题，不要只写“为什么/解释”。');
      input?.reportValidity();
      return;
    }
    if (promptLeaksAnswer(text, current)) {
      input?.setCustomValidity('题干包含答案，请改写成不泄露答案的问题。');
      input?.reportValidity();
      return;
    }
    if (input) input.setCustomValidity('');
    current.promptOverride = text;
    current.promptCleared = false;
    if (isReviewItem(current) && reviewStateOf(current) !== 'known') current.reviewState = 'again';
    save?.();
    exitEdit();
    if (input) input.value = '';
    render();
    queue.refresh();
  });

  $('prompt-cancel')?.addEventListener('click', () => {
    exitEdit();
    if (input) {
      input.value = '';
      input.setCustomValidity('');
    }
    render();
    clampPopup?.();
  });

  addBtn?.addEventListener('click', () => {
    if (!current) return;
    if (isReviewItem(current)) {
      if (!promptOf(current)) editPrompt();
      return;
    }
    current.reviewAdded = true;
    current.reviewState = promptOf(current) ? 'again' : 'pending';
    save?.();
    syncAdd();
    queue.refresh();
    if (!promptOf(current)) editPrompt();
  });

  const setReview = state => {
    if (!current || !practice || !revealed) return false;
    current.reviewState = state;
    const ok = save?.() !== false;
    syncGrade();
    queue.refresh();
    return ok;
  };

  againBtn?.addEventListener('click', () => {
    setReview('again');
    onAgain?.();
  });
  knownBtn?.addEventListener('click', () => {
    const previous = current.reviewState === 'known' ? 'again' : (current.reviewState || 'again');
    const ok = setReview('known');
    undoNote = current;
    undoState = previous === 'known' ? 'again' : previous;
    if (undoBtn) undoBtn.hidden = false;
    if (ok) onKnown?.(current, undoState);
  });
  undoBtn?.addEventListener('click', () => {
    if (!current || current !== undoNote) return;
    current.reviewState = undoState;
    undoNote = null;
    if (undoBtn) undoBtn.hidden = true;
    save?.();
    syncGrade();
    queue.refresh();
  });

  return {
    current:()=>current,
    show,
    reset,
    setPractice,
    editPrompt,
    register: queue.register,
    refresh: queue.refresh
  };
}
