// Pure review-item model. No DOM, no storage: usable from browser and Node tests.
export const REVIEW_PROMPT_MAX = 160;

const PLACEHOLDER = new Set(['手写问题', '解释']);
const GENERIC_PROMPT = /^(?:请)?(?:解释(?:一下)?|说明(?:一下)?|为什么|为啥|怎么理解|什么意思|这是什么意思|讲讲|说一下|why|explain)[\s?？。.!！]*$/i;

const text = value => String(value == null ? '' : value).trim().replace(/\s+/g, ' ');

export function isGenericPrompt(value) {
  return GENERIC_PROMPT.test(text(value));
}

export function promptLeaksAnswer(value, note) {
  const prompt = text(value).toLowerCase();
  const answer = text(note?.answer).toLowerCase();
  const quote = text(note?.quote).toLowerCase();
  if (!prompt) return false;
  if (answer && prompt === answer) return true;
  if (answer && prompt.length >= 12 && answer.includes(prompt)) return true;
  if (quote && prompt === quote) return true;
  return false;
}

// Priority: manual edit > explicit question text > handwriting transcript.
// Quote is never a prompt; it usually contains the answer.
export function promptOf(note) {
  if (!note) return '';
  if (note.promptCleared === true) return '';
  for (const candidate of [note.promptOverride, note.q, note.transcript]) {
    const value = text(candidate);
    if (!value || PLACEHOLDER.has(value) || isGenericPrompt(value)) continue;
    if (promptLeaksAnswer(value, note)) continue;
    return value.slice(0, REVIEW_PROMPT_MAX);
  }
  return '';
}

export function promptHint(note) {
  if (!note || promptOf(note)) return '';
  const candidates = [note.promptOverride, note.q, note.transcript].map(text).filter(Boolean);
  if (!candidates.length) return '还没有题干，请补成独立的问题。';
  if (candidates.some(value => PLACEHOLDER.has(value))) return '“手写问题/解释”太笼统，请补成独立问题。';
  if (candidates.some(isGenericPrompt)) return '“为什么/解释”信息不足，请补成独立问题。';
  if (candidates.some(value => promptLeaksAnswer(value, note))) return '原文包含答案，请改写成不泄露答案的问题。';
  return '请补成独立问题。';
}

export function isReviewItem(note) {
  return !!note && (note.reviewAdded === true || ['pending', 'again', 'known'].includes(note.reviewState));
}

export function reviewStateOf(note) {
  if (!isReviewItem(note)) return '';
  if (!promptOf(note)) return 'pending';
  if (note.reviewState === 'known') return 'known';
  return 'again';
}

export const REVIEW_STATE_LABEL = {
  pending: '待补充题干',
  again: '待复习',
  known: '已掌握',
};

function versionSlots(message) {
  const hasVersions = Array.isArray(message?.versions) && message.versions.length > 0;
  const versions = hasVersions ? message.versions.length : 1;
  const rawCurrent = Math.max(Number(message?.v) || 0, 0);
  const current = Math.min(rawCurrent, versions - 1);
  const data = Array.isArray(message?.versionData) ? message.versionData : null;
  if (data && data.length) {
    return Array.from({ length: versions }, (_, index) => {
      const d = data[index] || {};
      return {
        version: index,
        notes: Array.isArray(d.notes) ? d.notes : (index === current && Array.isArray(message.notes) ? message.notes : []),
        legacy: !!d.legacy,
      };
    });
  }
  // Legacy storage shared notes across versions. Only the version named by m.v is trustworthy;
  // do not clamp it to 0 here or an old-version note would masquerade as the current one.
  const version = hasVersions ? current : rawCurrent;
  return [{
    version,
    notes: (Array.isArray(message?.notes) ? message.notes : []).filter(note =>
      note && note.pinVersion != null && (Number(note.pinVersion) || 0) === version),
    legacy: true,
  }];
}

export function collectReviewItems({ state, sessionId = '', scope = 'current', status = 'all', query = '' } = {}) {
  const sessions = Array.isArray(state?.sessions) ? state.sessions : [];
  const currentId = sessionId || state?.currentId || '';
  const q = text(query).toLowerCase();
  const found = new Map();

  for (const session of sessions) {
    if (scope === 'current' && session.id !== currentId) continue;
    const messages = Array.isArray(session.messages) ? session.messages : [];
    messages.forEach((message, messageIndex) => {
      for (const slot of versionSlots(message)) {
        for (const note of slot.notes) {
          if (!isReviewItem(note)) continue;
          const stateName = reviewStateOf(note);
          if (status !== 'all' && stateName !== status) continue;
          const prompt = promptOf(note);
          if (q && !prompt.toLowerCase().includes(q) && !text(session.title).toLowerCase().includes(q)) continue;

          const messageId = message.id || ('m' + messageIndex);
          const noteId = note.id || ('n' + messageIndex + '_' + slot.version + '_' + (note.pinY ?? 0));
          const key = [session.id, messageId, slot.version, noteId].join('|');
          if (found.has(key)) continue;
          found.set(key, {
            id: key,
            note,
            noteId,
            messageId,
            messageIndex,
            version: slot.version,
            sessionId: session.id,
            sessionTitle: session.title || '未命名会话',
            sessionUpdatedAt: session.updatedAt || 0,
            isCurrentSession: session.id === currentId,
            isCurrentVersion: slot.version === (Number(message.v) || 0),
            prompt,
            state: stateName,
            stateLabel: REVIEW_STATE_LABEL[stateName],
            legacy: slot.legacy,
          });
        }
      }
    });
  }

  return Array.from(found.values()).sort((a, b) => {
    if (a.isCurrentSession !== b.isCurrentSession) return a.isCurrentSession ? -1 : 1;
    if (a.sessionId !== b.sessionId) {
      if (a.isCurrentSession && b.isCurrentSession) return 0;
      if (a.sessionUpdatedAt !== b.sessionUpdatedAt) return b.sessionUpdatedAt - a.sessionUpdatedAt;
    }
    if (a.messageIndex !== b.messageIndex) return a.messageIndex - b.messageIndex;
    return a.version - b.version;
  });
}

export function groupReviewItems(items, currentSessionId = '') {
  const groups = [];
  const index = new Map();
  for (const item of items) {
    let group = index.get(item.sessionId);
    if (!group) {
      group = {
        sessionId: item.sessionId,
        sessionTitle: item.sessionTitle,
        isCurrentSession: item.sessionId === currentSessionId,
        items: [],
      };
      index.set(item.sessionId, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups.sort((a, b) => {
    if (a.isCurrentSession !== b.isCurrentSession) return a.isCurrentSession ? -1 : 1;
    return 0;
  });
}

export function reviewCounts(items) {
  const counts = { all: 0, pending: 0, again: 0, known: 0 };
  for (const item of items) {
    counts.all += 1;
    if (counts[item.state] != null) counts[item.state] += 1;
  }
  counts.open = counts.pending + counts.again;
  return counts;
}

export function unresolvedReviewCount(items) {
  return items.reduce((sum, item) => sum + (item.state === 'known' ? 0 : 1), 0);
}
