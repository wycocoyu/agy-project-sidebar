import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { platformPaths } from './platform.mjs';

const VALID_LANGUAGES = new Set(['zh-CN', 'en']);
export const VALID_DIMENSIONS = ['project', 'topic', 'repo', 'location', 'status'];
const VALID_DIM_SET = new Set(VALID_DIMENSIONS);
export const VALID_RETIRE_HOURS = [12, 24, 48, 168];
const VALID_RETIRE_SET = new Set(VALID_RETIRE_HOURS);

export const DEFAULT_PREFERENCES = Object.freeze({
  language: 'zh-CN',
  groupByDimensions: null,
  collapsedGroupKeys: [],
  showArchived: false,
  inboxEnabled: true,
  inboxEnabledAtMs: 0,
  inboxUnreadSinceMs: 0,
  inboxAutoRetireHours: 24,
  inboxSettled: Object.freeze({}),
  inboxFollowUp: Object.freeze({}),
  inboxReminders: Object.freeze({}),
  explicitTopicsOnly: true,
  topicOverrides: Object.freeze({}),
  pinnedTopics: [],
  topicPinnedIds: [],
  groupIdleAtMs: Object.freeze({}),
  inboxCompactLatest: false,
  compactSingleLine: true,
  attentionShortcut: 'Alt+Shift+J',
  mermaidRenderEnabled: true,
});

function toNonNegInt(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : fallback;
}

function sanitizeIdMap(rawMap, parseEntry, sortValue, maxEntries, maxKeyLen = 128) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const entries = [];
  for (const [key, val] of Object.entries(rawMap)) {
    if (typeof key !== 'string' || !key || key.length > maxKeyLen) continue;
    const parsed = parseEntry(val);
    if (parsed != null) entries.push([key, parsed]);
  }
  if (entries.length > maxEntries) {
    entries.sort((a, b) => sortValue(b[1]) - sortValue(a[1]));
    entries.length = maxEntries;
  }
  return Object.fromEntries(entries);
}

function parseSettledEntry(val) {
  if (typeof val === 'number') {
    const atMs = toNonNegInt(val, 0);
    return atMs > 0 ? { atMs, updatedMs: atMs } : null;
  }
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  const atMs = toNonNegInt(val.atMs, 0);
  if (atMs <= 0) return null;
  const updatedMs = toNonNegInt(val.updatedMs, 0);
  const out = { atMs, updatedMs };
  if (val.settledMarkedUnread === true) out.settledMarkedUnread = true;
  return out;
}

function parseIdleAtMs(val) {
  if (typeof val !== 'number' || !Number.isInteger(val) || val <= 0) return null;
  return val <= Date.now() + 3_600_000 ? val : null;
}

export function parseTopicOverrideEntry(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return null;
  const key = typeof val.key === 'string' ? val.key.replace(/\s+/g, ' ').trim() : '';
  if (!key || key.length > 160) return null;
  if (key.toUpperCase() === 'INBOX') {
    return { key: 'INBOX', label: '' };
  }
  const label = typeof val.label === 'string' ? val.label.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (!label) return null;
  return { key, label };
}

export function normalizePreferences(raw = {}, fallback = DEFAULT_PREFERENCES) {
  const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_PREFERENCES;
  const language = VALID_LANGUAGES.has(raw.language)
    ? raw.language
    : (VALID_LANGUAGES.has(base.language) ? base.language : DEFAULT_PREFERENCES.language);
  const showArchived = typeof raw.showArchived === 'boolean'
    ? raw.showArchived
    : Boolean(base.showArchived);
  const inboxEnabled = typeof raw.inboxEnabled === 'boolean'
    ? raw.inboxEnabled
    : (typeof base.inboxEnabled === 'boolean' ? base.inboxEnabled : DEFAULT_PREFERENCES.inboxEnabled);
  const inboxEnabledAtMs = 'inboxEnabledAtMs' in raw
    ? toNonNegInt(raw.inboxEnabledAtMs, toNonNegInt(base.inboxEnabledAtMs, 0))
    : toNonNegInt(base.inboxEnabledAtMs, 0);
  const inboxAutoRetireHours = VALID_RETIRE_SET.has(raw.inboxAutoRetireHours)
    ? raw.inboxAutoRetireHours
    : (VALID_RETIRE_SET.has(base.inboxAutoRetireHours) ? base.inboxAutoRetireHours : DEFAULT_PREFERENCES.inboxAutoRetireHours);

  let groupByDimensions = Array.isArray(base.groupByDimensions) ? [...base.groupByDimensions] : null;
  if ('groupByDimensions' in raw) {
    if (raw.groupByDimensions === null) {
      groupByDimensions = null;
    } else if (Array.isArray(raw.groupByDimensions)) {
      const seen = new Set();
      groupByDimensions = [];
      for (const rawDim of raw.groupByDimensions) {
        const dim = rawDim === 'requirement' ? 'topic' : rawDim;
        if (typeof dim === 'string' && VALID_DIM_SET.has(dim) && !seen.has(dim)) {
          seen.add(dim);
          groupByDimensions.push(dim);
        }
      }
    }
  } else if (raw.groupByRequirement === true && groupByDimensions === null) {
    groupByDimensions = ['topic'];
  }

  let collapsedGroupKeys = Array.isArray(base.collapsedGroupKeys) ? [...base.collapsedGroupKeys] : [];
  const rawCollapsed = Array.isArray(raw.collapsedGroupKeys)
    ? raw.collapsedGroupKeys
    : (Array.isArray(raw.collapsedReqKeys) ? raw.collapsedReqKeys : null);
  if (rawCollapsed) {
    const seen = new Set();
    collapsedGroupKeys = [];
    for (const item of rawCollapsed) {
      if (typeof item === 'string' && item.length > 0 && item.length <= 320 && !seen.has(item)) {
        seen.add(item);
        collapsedGroupKeys.push(item);
        if (collapsedGroupKeys.length >= 800) break;
      }
    }
  }

  let pinnedTopics = Array.isArray(base.pinnedTopics) ? [...base.pinnedTopics] : [];
  if (Array.isArray(raw.pinnedTopics)) {
    const seen = new Set();
    pinnedTopics = [];
    for (const item of raw.pinnedTopics) {
      const key = typeof item === 'string' ? item.trim() : '';
      if (key && key.length <= 160 && !seen.has(key)) {
        seen.add(key);
        pinnedTopics.push(key);
        if (pinnedTopics.length >= 200) break;
      }
    }
  }

  let topicPinnedIds = Array.isArray(base.topicPinnedIds) ? [...base.topicPinnedIds] : [];
  if (Array.isArray(raw.topicPinnedIds)) {
    const seen = new Set();
    topicPinnedIds = [];
    for (const item of raw.topicPinnedIds) {
      const id = typeof item === 'string' ? item.trim() : '';
      if (id && id.length <= 128 && !seen.has(id)) {
        seen.add(id);
        topicPinnedIds.push(id);
        if (topicPinnedIds.length >= 500) break;
      }
    }
  }

  const rawSettled = 'inboxSettled' in raw ? raw.inboxSettled : base.inboxSettled;
  const inboxSettled = sanitizeIdMap(rawSettled, parseSettledEntry, v => v.atMs, 1000);

  const rawFollowUp = 'inboxFollowUp' in raw ? raw.inboxFollowUp : base.inboxFollowUp;
  const inboxFollowUp = sanitizeIdMap(rawFollowUp, v => {
    const ts = toNonNegInt(v, 0);
    return ts > 0 ? ts : null;
  }, v => v, 500);

  const rawReminders = 'inboxReminders' in raw ? raw.inboxReminders : base.inboxReminders;
  const inboxReminders = sanitizeIdMap(rawReminders, value =>
    Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000 ? value : null, v => v, 1000);

  const explicitTopicsOnly = typeof raw.explicitTopicsOnly === 'boolean'
    ? raw.explicitTopicsOnly
    : (typeof base.explicitTopicsOnly === 'boolean' ? base.explicitTopicsOnly : DEFAULT_PREFERENCES.explicitTopicsOnly);

  const inboxCompactLatest = typeof raw.inboxCompactLatest === 'boolean'
    ? raw.inboxCompactLatest
    : (typeof base.inboxCompactLatest === 'boolean' ? base.inboxCompactLatest : DEFAULT_PREFERENCES.inboxCompactLatest);

  const compactSingleLine = typeof raw.compactSingleLine === 'boolean'
    ? raw.compactSingleLine
    : (typeof base.compactSingleLine === 'boolean' ? base.compactSingleLine : DEFAULT_PREFERENCES.compactSingleLine);

  const shortcut = raw.attentionShortcut;
  const attentionShortcut = typeof shortcut === 'string' && (shortcut === ''
    || /^(?=(?:[A-Za-z]+\+){2})(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Meta\+)?[A-Z]$/.test(shortcut))
    ? shortcut : base.attentionShortcut ?? DEFAULT_PREFERENCES.attentionShortcut;

  const mermaidRenderEnabled = typeof raw.mermaidRenderEnabled === 'boolean'
    ? raw.mermaidRenderEnabled
    : (typeof base.mermaidRenderEnabled === 'boolean' ? base.mermaidRenderEnabled : DEFAULT_PREFERENCES.mermaidRenderEnabled);

  let rawOverrides = base.topicOverrides;
  if ('topicOverrides' in raw) {
    rawOverrides = raw.topicOverrides;
  } else if ('requirementOverrides' in raw) {
    rawOverrides = raw.requirementOverrides;
  }
  const topicOverrides = sanitizeIdMap(rawOverrides, parseTopicOverrideEntry, () => 0, 2000);

  const rawGroupIdle = 'groupIdleAtMs' in raw ? raw.groupIdleAtMs : base.groupIdleAtMs;
  const groupIdleAtMs = sanitizeIdMap(rawGroupIdle, parseIdleAtMs, v => v, 1000, 320);

  return {
    language,
    groupByDimensions,
    collapsedGroupKeys,
    showArchived,
    inboxEnabled,
    inboxEnabledAtMs,
    inboxUnreadSinceMs: toNonNegInt(raw.inboxUnreadSinceMs, base.inboxUnreadSinceMs || 0),
    inboxAutoRetireHours,
    inboxSettled,
    inboxFollowUp,
    inboxReminders,
    explicitTopicsOnly,
    topicOverrides,
    pinnedTopics,
    topicPinnedIds,
    groupIdleAtMs,
    inboxCompactLatest,
    compactSingleLine,
    attentionShortcut,
    mermaidRenderEnabled,
  };
}

async function atomicWriteJson(file, payload) {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true }).catch(() => {});
  }
}

export class PreferencesStore {
  constructor(file = platformPaths().preferences) {
    this.file = file;
    this.queue = Promise.resolve();
  }

  async get() {
    try {
      const text = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
      return normalizePreferences(parsed, DEFAULT_PREFERENCES);
    } catch {
      return normalizePreferences({}, DEFAULT_PREFERENCES);
    }
  }

  async initializeInbox(now = Date.now()) {
    const prefs = await this.get();
    if (!prefs.inboxEnabled || prefs.inboxUnreadSinceMs) return;
    const enabled = prefs.inboxEnabledAtMs || now;
    // Preserve the previous retirement cutoff once, without reviving retired unread history.
    await this.set({
      inboxEnabledAtMs: enabled,
      inboxUnreadSinceMs: Math.max(enabled, now - prefs.inboxAutoRetireHours * 3600000),
    });
  }

  async set(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('Invalid preferences patch');
    }
    const run = this.queue.then(async () => {
      const current = await this.get();
      const merged = normalizePreferences({ ...current, ...patch }, current);
      await atomicWriteJson(this.file, merged);
      return merged;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async patchTopicOverrides(updates = {}, { remove = [], pin } = {}) {
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw new Error('Invalid topicOverrides updates');
    }
    const removeSet = new Set(Array.isArray(remove) ? remove.filter(id => typeof id === 'string' && id) : []);
    const run = this.queue.then(async () => {
      const current = await this.get();
      const next = { ...(current.topicOverrides || {}) };
      for (const id of removeSet) delete next[id];
      let applyPin = removeSet.has(pin?.id);
      for (const [id, entry] of Object.entries(updates)) {
        if (typeof id !== 'string' || !id || id.length > 128) continue;
        if (entry === null) {
          delete next[id];
        } else {
          const parsed = parseTopicOverrideEntry(entry);
          if (!parsed) continue;
          next[id] = parsed;
        }
        if (id === pin?.id) applyPin = true;
      }
      let topicPinnedIds = current.topicPinnedIds;
      if (applyPin && Number.isInteger(pin.index) && pin.index >= -1) {
        topicPinnedIds = topicPinnedIds.filter(id => id !== pin.id);
        if (pin.index >= 0) topicPinnedIds.splice(pin.index, 0, pin.id);
      }
      const merged = normalizePreferences({ ...current, topicOverrides: next, topicPinnedIds }, current);
      await atomicWriteJson(this.file, merged);
      return merged;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async patchInboxState({
    settle = {},
    unsettle = [],
    followUp = {},
    unfollowUp = [],
    remind = {},
  } = {}) {
    const run = this.queue.then(async () => {
      const current = await this.get();
      const nextSettled = { ...(current.inboxSettled || {}) };
      const nextFollow = { ...(current.inboxFollowUp || {}) };

      for (const id of Array.isArray(unsettle) ? unsettle : []) {
        if (typeof id === 'string' && id) delete nextSettled[id];
      }
      if (settle && typeof settle === 'object' && !Array.isArray(settle)) {
        for (const [id, entry] of Object.entries(settle)) {
          if (typeof id !== 'string' || !id || id.length > 128) continue;
          const parsed = parseSettledEntry(entry);
          if (parsed) nextSettled[id] = parsed;
        }
      }

      for (const id of Array.isArray(unfollowUp) ? unfollowUp : []) {
        if (typeof id === 'string' && id) delete nextFollow[id];
      }
      if (followUp && typeof followUp === 'object' && !Array.isArray(followUp)) {
        for (const [id, val] of Object.entries(followUp)) {
          if (typeof id !== 'string' || !id || id.length > 128) continue;
          const ts = toNonNegInt(val, 0);
          if (ts > 0) nextFollow[id] = ts;
        }
      }

      const merged = normalizePreferences({
        ...current,
        inboxSettled: nextSettled,
        inboxFollowUp: nextFollow,
        inboxReminders: { ...current.inboxReminders, ...remind },
      }, current);
      await atomicWriteJson(this.file, merged);
      return merged;
    });
    this.queue = run.catch(() => {});
    return run;
  }
}
