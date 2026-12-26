module.exports = function mountProjectSidebarWidget(testEnv, createSessionGallery, createMermaidRenderer) {
  const TECH_ID_RE = /^(?:GPT|UTF|SHA|ISO|HTTP|HTTPS|CVE|NODE|PR|V\d+)-\d+$/i;
  const SESSION_NAME_RE = /^(\d{4})\s*\|\s*([^|]+?)\s*\|\s*(.+)$/;
  const PREFIX_ISSUE_RE = /^(#[1-9]\d*|Issue\s*#?\s*[1-9]\d*|PR\s*#?\s*[1-9]\d*|[Qq]\d+|[A-Za-z][A-Za-z0-9]{1,9}-\d+)\b[\s|:：\-]*(.*)$/i;
  const EMBEDDED_ISSUE_RE = /(?:^|[\s|(\[【])(#[1-9]\d*|Issue\s*#?\s*[1-9]\d*|PR\s*#?\s*[1-9]\d*|[A-Z]{2,10}-\d+|[Qq]\d{2,})\b/i;
  const BRACKET_THEME_RE = /^(?:\[([^\[\]]{2,24})\]|【([^【】]{2,24})】)[\s|:：\-]*(.*)$/;

  function cleanRequirementLabel(rawText, fallback = '') {
    const cleaned = String(rawText || '')
      .replace(/\bPR\s*#\s*(\d+)/gi, 'PR $1')
      .replace(/\bIssue\s*#\s*(\d+)/gi, 'Issue $1')
      .replace(/\/\s*#\s*(\d+)/g, '/$1')
      .replace(/([A-Za-z0-9\u4e00-\u9fff])#(\d+)/g, '$1 $2')
      .replace(/(^|[\s(\[【\-])#(\d+)/g, '$1$2')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return cleaned || fallback;
  }

  function normalizeIssueToken(rawToken) {
    const trimmed = String(rawToken || '').trim();
    if (trimmed.startsWith('#')) {
      const num = trimmed.slice(1);
      return { key: `ISSUE:${num}`, shortId: num, fallbackLabel: `Issue ${num}`, scopeByProject: true, isLeadingHash: true };
    }
    let m = trimmed.match(/^Issue\s*#?\s*([1-9]\d*)$/i);
    if (m) {
      return { key: `ISSUE:${m[1]}`, shortId: `Issue ${m[1]}`, fallbackLabel: `Issue ${m[1]}`, scopeByProject: true, isLeadingHash: false };
    }
    m = trimmed.match(/^PR\s*#?\s*([1-9]\d*)$/i);
    if (m) {
      return { key: `PR:${m[1]}`, shortId: `PR ${m[1]}`, fallbackLabel: `PR ${m[1]}`, scopeByProject: true, isLeadingHash: false };
    }
    const upper = trimmed.toUpperCase();
    return { key: `ISSUE:${upper}`, shortId: upper, fallbackLabel: upper, scopeByProject: false, isLeadingHash: false };
  }

  function parseSessionTitle(title) {
    const clean = String(title || '').replace(/\s+/g, ' ').trim();
    const m = clean.match(SESSION_NAME_RE);
    if (m) {
      return {
        raw: clean,
        mmdd: m[1],
        category: m[2].trim(),
        subject: m[3].trim(),
        hasStandardFormat: true,
      };
    }
    return { raw: clean, mmdd: '', category: '', subject: clean, hasStandardFormat: false };
  }

  function extractRequirementDescriptor(title) {
    const parsed = parseSessionTitle(title);
    const candidates = [parsed.subject, parsed.raw];

    for (const text of candidates) {
      if (!text) continue;
      const prefixMatch = text.match(PREFIX_ISSUE_RE);
      if (prefixMatch) {
        const info = normalizeIssueToken(prefixMatch[1]);
        if (!TECH_ID_RE.test(info.shortId)) {
          const rawTail = prefixMatch[2].replace(/^(?:[\s/:：\-]*#\d+\b)+[\s/:：\-]*/g, '').trim();
          let label;
          if (info.isLeadingHash) {
            label = rawTail ? cleanRequirementLabel(rawTail, info.fallbackLabel) : info.fallbackLabel;
          } else {
            const combined = rawTail ? `${info.shortId} ${rawTail}` : info.shortId;
            label = cleanRequirementLabel(combined, info.fallbackLabel);
          }
          return {
            kind: 'issue',
            key: info.key,
            shortId: info.shortId,
            label,
            scopeByProject: info.scopeByProject,
          };
        }
      }
    }

    for (const text of candidates) {
      if (!text) continue;
      const embMatch = text.match(EMBEDDED_ISSUE_RE);
      if (embMatch) {
        const info = normalizeIssueToken(embMatch[1]);
        if (!TECH_ID_RE.test(info.shortId)) {
          return {
            kind: 'issue',
            key: info.key,
            shortId: info.shortId,
            label: cleanRequirementLabel(parsed.subject || text, info.fallbackLabel),
            scopeByProject: info.scopeByProject,
          };
        }
      }
    }

    if (parsed.hasStandardFormat && parsed.subject) {
      const bracketMatch = parsed.subject.match(BRACKET_THEME_RE);
      const rawTag = bracketMatch ? (bracketMatch[1] || bracketMatch[2] || '').trim() : '';
      const themeLabel = cleanRequirementLabel(rawTag || parsed.subject, rawTag || parsed.subject);
      return {
        kind: 'theme-candidate',
        key: `THEME:${themeLabel.toLowerCase()}`,
        shortId: '',
        label: themeLabel,
        scopeByProject: true,
      };
    }

    return { kind: 'inbox', key: 'INBOX', shortId: '', label: '', scopeByProject: false };
  }

  function resolveRequirementOverrideDescriptor(overrideEntry, projectKey = '__unassigned__') {
    if (!overrideEntry || typeof overrideEntry !== 'object' || Array.isArray(overrideEntry)) return null;
    const rawKey = typeof overrideEntry.key === 'string' ? overrideEntry.key.replace(/\s+/g, ' ').trim() : '';
    if (!rawKey) return null;
    if (rawKey.toUpperCase() === 'INBOX') {
      return { kind: 'inbox', key: 'INBOX', effectiveKey: 'INBOX', label: '', scopeByProject: false };
    }
    const rawLabel = typeof overrideEntry.label === 'string' ? overrideEntry.label.replace(/\s+/g, ' ').trim() : '';
    if (rawKey.includes('::')) {
      const kind = rawKey.includes('::THEME:') ? 'theme' : 'issue';
      const fallback = rawKey.split('::').slice(1).join('::');
      return { kind, key: rawKey, effectiveKey: rawKey, label: cleanRequirementLabel(rawLabel, fallback), scopeByProject: false };
    }
    let m = rawKey.match(/^ISSUE:(.+)$/i);
    if (m) {
      const inner = m[1].trim();
      if (/^[1-9]\d*$/.test(inner)) {
        const key = `ISSUE:${inner}`;
        return {
          kind: 'issue',
          key,
          effectiveKey: `${projectKey}::${key}`,
          label: cleanRequirementLabel(rawLabel, `Issue ${inner}`),
          scopeByProject: true,
        };
      }
      const upper = inner.toUpperCase();
      const key = `ISSUE:${upper}`;
      return {
        kind: 'issue',
        key,
        effectiveKey: key,
        label: cleanRequirementLabel(rawLabel, upper),
        scopeByProject: false,
      };
    }
    m = rawKey.match(/^PR:([1-9]\d*)$/i);
    if (m) {
      const key = `PR:${m[1]}`;
      return {
        kind: 'issue',
        key,
        effectiveKey: `${projectKey}::${key}`,
        label: cleanRequirementLabel(rawLabel, `PR ${m[1]}`),
        scopeByProject: true,
      };
    }
    if (/^(#[1-9]\d*|Issue\s*#?\s*[1-9]\d*|PR\s*#?\s*[1-9]\d*|[Qq]\d+|[A-Za-z][A-Za-z0-9]{1,9}-\d+)$/i.test(rawKey)) {
      const info = normalizeIssueToken(rawKey);
      if (!TECH_ID_RE.test(info.shortId)) {
        return {
          kind: 'issue',
          key: info.key,
          effectiveKey: info.scopeByProject ? `${projectKey}::${info.key}` : info.key,
          label: cleanRequirementLabel(rawLabel, info.fallbackLabel),
          scopeByProject: info.scopeByProject,
        };
      }
    }
    m = rawKey.match(/^TOPIC:(.+)$/i);
    if (m) {
      const topicName = m[1].trim();
      const key = `TOPIC:${topicName.toLowerCase()}`;
      return {
        kind: 'topic',
        key,
        effectiveKey: key,
        label: cleanRequirementLabel(rawLabel, topicName),
        scopeByProject: false,
      };
    }
    m = rawKey.match(/^THEME:(.+)$/i);
    if (m) {
      const themeName = m[1].trim();
      const key = `THEME:${themeName.toLowerCase()}`;
      return {
        kind: 'theme',
        key,
        effectiveKey: `${projectKey}::${key}`,
        label: cleanRequirementLabel(rawLabel, themeName),
        scopeByProject: true,
      };
    }
    const bracketMatch = rawKey.match(BRACKET_THEME_RE);
    if (bracketMatch) {
      const tag = (bracketMatch[1] || bracketMatch[2] || '').trim();
      if (tag) {
        const key = `THEME:${tag.toLowerCase()}`;
        return {
          kind: 'theme',
          key,
          effectiveKey: `${projectKey}::${key}`,
          label: cleanRequirementLabel(rawLabel, tag),
          scopeByProject: true,
        };
      }
    }
    if (/^convgroup:/i.test(rawKey)) {
      const slug = rawKey.slice('convgroup:'.length).trim();
      const key = `convgroup:${slug}`;
      return {
        kind: 'convgroup',
        key,
        effectiveKey: key,
        label: cleanRequirementLabel(rawLabel, slug || rawKey),
        scopeByProject: false,
      };
    }
    const key = rawKey.includes(':') ? rawKey : `OVERRIDE:${rawKey}`;
    return {
      kind: 'override',
      key,
      effectiveKey: key,
      label: cleanRequirementLabel(rawLabel, rawKey),
      scopeByProject: false,
    };
  }

  function resolveGroupIdDescriptor(groupId, groupLabel = '') {
    const raw = String(groupId || '').replace(/\s+/g, ' ').trim();
    if (!raw) return null;
    const hasPrefix = /^convgroup:/i.test(raw);
    const slug = hasPrefix ? raw.slice('convgroup:'.length).trim() : raw;
    if (!slug) return null;
    const key = `convgroup:${slug}`;
    return {
      kind: 'convgroup',
      key,
      effectiveKey: key,
      label: cleanRequirementLabel(groupLabel || slug, key),
      scopeByProject: false,
    };
  }

  function assignRequirements(convs, opts = {}) {
    const overrides = opts?.topicOverrides && typeof opts.topicOverrides === 'object'
      ? opts.topicOverrides
      : {};
    const explicitTopicsOnly = opts?.explicitTopicsOnly === true;
    const prepared = (convs || []).map(c => {
      const projectKey = c.projectKey || '__unassigned__';
      const tier1 = c.id ? resolveRequirementOverrideDescriptor(overrides[c.id], projectKey) : null;
      const desc = (tier1 || explicitTopicsOnly) ? null : extractRequirementDescriptor(c.title);
      return { conv: c, projectKey, tier1, desc };
    });

    const themeCounts = new Map();
    const groupCounts = new Map();
    const overrideLabels = new Map();
    const groupLabels = new Map();
    for (const p of prepared) {
      if (p.desc?.kind === 'theme-candidate') {
        const scopeKey = `${p.projectKey}::${p.desc.key}`;
        themeCounts.set(scopeKey, (themeCounts.get(scopeKey) || 0) + 1);
      }
    }

    const resolved = prepared.map(p => {
      let reqKey = 'INBOX';
      let reqLabel = '';
      let reqKind = 'inbox';
      let reqSource = 'inbox';

      if (p.tier1) {
        reqSource = 'override';
        if (p.tier1.kind !== 'inbox') {
          reqKey = p.tier1.effectiveKey;
          reqKind = p.tier1.kind;
          reqLabel = p.tier1.label;
        }
      } else if (p.desc?.kind === 'issue') {
        reqSource = 'title';
        reqKey = p.desc.scopeByProject ? `${p.projectKey}::${p.desc.key}` : p.desc.key;
        reqKind = 'issue';
        reqLabel = p.desc.label;
      } else if (p.desc?.kind === 'theme-candidate') {
        const scopeKey = `${p.projectKey}::${p.desc.key}`;
        if ((themeCounts.get(scopeKey) || 0) >= 2) {
          reqSource = 'title';
          reqKey = scopeKey;
          reqKind = 'theme';
          reqLabel = p.desc.label;
        }
      }

      if (!explicitTopicsOnly && reqKey === 'INBOX' && reqSource === 'inbox') {
        if (p.conv.reqSource === 'group_id' && p.conv.reqKey && p.conv.reqKey !== 'INBOX') {
          reqSource = 'group_id';
          reqKey = p.conv.reqKey;
          reqKind = p.conv.reqKind || 'convgroup';
          reqLabel = p.conv.reqLabel || reqKey;
        } else {
          const tier3 = resolveGroupIdDescriptor(p.conv.groupId ?? p.conv.group_id, p.conv.groupLabel ?? p.conv.group_label ?? '');
          if (tier3) {
            reqSource = 'group_id';
            reqKey = tier3.effectiveKey;
            reqKind = 'convgroup';
            reqLabel = tier3.label;
          }
        }
      }

      if (reqKey !== 'INBOX') {
        groupCounts.set(reqKey, (groupCounts.get(reqKey) || 0) + 1);
        if (reqSource === 'override') {
          const prev = overrideLabels.get(reqKey);
          if (!prev || reqLabel.length > prev.length) overrideLabels.set(reqKey, reqLabel);
        }
        const prevAny = groupLabels.get(reqKey);
        if (!prevAny || reqLabel.length > prevAny.length) groupLabels.set(reqKey, reqLabel);
      }

      return { conv: p.conv, reqKey, reqLabel, reqKind, reqSource };
    });

    return resolved.map(r => {
      if (r.reqKey === 'INBOX') {
        return { ...r.conv, reqKey: 'INBOX', reqLabel: '', reqKind: 'inbox', reqCount: 1, reqSource: r.reqSource };
      }
      return {
        ...r.conv,
        reqKey: r.reqKey,
        reqLabel: overrideLabels.get(r.reqKey) || groupLabels.get(r.reqKey) || r.reqLabel,
        reqKind: r.reqKind,
        reqCount: groupCounts.get(r.reqKey) || 1,
        reqSource: r.reqSource,
      };
    });
  }

  const GROUP_BY_ANCHOR_SELECTOR = '[data-testid^="group-by-option-"],[data-testid^="customize-group-by-option-"]';
  const MENU_OPT_ID = 'agy-group-by-option-topic';
  const GROUP_BY_TESTID_PREFIXES = ['customize-group-by-option-', 'group-by-option-'];

  function queryGroupByOption(root, dim) {
    if (!root || typeof root.querySelector !== 'function' || !dim) return null;
    return root.querySelector(
      `[data-testid="group-by-option-${dim}"],[data-testid="customize-group-by-option-${dim}"]`,
    );
  }

  function readGroupByDimFromTestid(testid) {
    const tid = String(testid || '');
    for (const prefix of GROUP_BY_TESTID_PREFIXES) {
      if (tid.startsWith(prefix) && tid.length > prefix.length) return tid.slice(prefix.length);
    }
    return null;
  }

  // AGY 2.43.1 moved the testid onto the row container itself: [data-testid="customize-group-by"] IS
  // the wrap, while the older menu keeps it on the inner span so the wrap is its parentElement.
  const GROUP_BY_TRIGGER_WRAP_SELECTOR = '[data-testid="group-by-submenu-trigger"],[data-testid="customize-group-by"]';

  function collectGroupByTriggerWraps(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    const wraps = [];
    const seen = new Set();
    for (const trig of root.querySelectorAll(GROUP_BY_TRIGGER_WRAP_SELECTOR)) {
      const wrap = trig.getAttribute?.('data-testid') === 'customize-group-by' ? trig : trig.parentElement;
      if (wrap && !seen.has(wrap)) {
        seen.add(wrap);
        wraps.push(wrap);
      }
    }
    return wraps;
  }

  const LEGACY_DIM_ALIASES = { requirement: 'topic' };

  function normalizeDimKey(dim) {
    return LEGACY_DIM_ALIASES[dim] || dim;
  }

  function normalizeDims(dims) {
    const out = [];
    for (const dim of dims || []) {
      const key = normalizeDimKey(dim);
      if (!out.includes(key)) out.push(key);
    }
    return out;
  }

  function reconcileGroupIdleAtMs(groups, prevMap, nowMs = Date.now()) {
    const next = { ...(prevMap || {}) };
    let changed = false;
    for (const g of groups || []) {
      if (!g?.topicKey) continue;
      const prev = Number(next[g.topicKey] || 0);
      if (g.allIdle) {
        if (!prev) {
          next[g.topicKey] = nowMs;
          changed = true;
        }
      } else if (prev) {
        delete next[g.topicKey];
        changed = true;
      }
    }
    return changed ? next : prevMap;
  }

  const TOPIC_MENU_LIMIT = 8;
  const TOPIC_INPUT_MAX_LEN = 160;
  const PENDING_TOPIC_KEY = 'TOPIC:@@naming';
  const PENDING_TOPIC_KEY_LOWER = PENDING_TOPIC_KEY.toLowerCase();
  const PENDING_TOPIC_LABEL = '…';

  function isPendingTopicKey(key) {
    return String(key || '').toLowerCase() === PENDING_TOPIC_KEY_LOWER;
  }

  const TOPIC_NAMING_BLUR_GRACE_MS = 150;

  function shouldIgnoreTopicNamingBlur({ nowMs, phase, graceUntilMs } = {}) {
    return phase === 'naming' && Number(graceUntilMs) > Number(nowMs);
  }

  function hashTopicKey(text) {
    let acc = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      acc ^= text.charCodeAt(i);
      acc = Math.imul(acc, 0x01000193) >>> 0;
    }
    return acc.toString(36);
  }

  function resolveTopicSlug(topicKey) {
    const raw = String(topicKey || '').trim();
    if (!raw) return '';
    const readable = raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24);
    return `${readable || 'topic'}-${hashTopicKey(raw)}`;
  }

  function normalizeTopicName(rawName) {
    return String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, TOPIC_INPUT_MAX_LEN);
  }

  function sortTopicsByRecency(topics, groupIdleAtMs = {}, limit = TOPIC_MENU_LIMIT) {
    const anchors = groupIdleAtMs && typeof groupIdleAtMs === 'object' ? groupIdleAtMs : {};
    const scored = [];
    for (const t of topics || []) {
      const key = String(t?.key || '');
      if (!key || key.toUpperCase() === 'INBOX' || isPendingTopicKey(key)) continue;
      const lastModifiedMs = Number(t?.lastModifiedMs || 0);
      scored.push({
        key,
        label: String(t?.label || key),
        lastModifiedMs,
        recencyMs: Math.max(lastModifiedMs, Number(anchors[key] || 0)),
      });
    }
    scored.sort((a, b) => (b.recencyMs - a.recencyMs)
      || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const cap = Number.isFinite(limit) && limit > 0 ? limit : scored.length;
    return scored.slice(0, cap);
  }

  function buildTopicMenuItems(input = {}) {
    const limit = Number.isFinite(input.limit) && input.limit > 0 ? input.limit : TOPIC_MENU_LIMIT;
    const sorted = sortTopicsByRecency(input.topics, input.groupIdleAtMs, limit + 1);
    const items = sorted.slice(0, limit).map(t => ({
      key: t.key,
      label: t.label,
      recencyMs: t.recencyMs,
      slug: resolveTopicSlug(t.key),
      testid: `conversation-move-topic-item-${resolveTopicSlug(t.key)}`,
    }));
    return {
      items,
      total: sorted.length,
      showNewTopic: true,
      showMoveSubmenu: items.length > 0,
      showMore: sorted.length > limit,
      showPinInTopic: Boolean(input.inTopic),
      isPinnedInTopic: Boolean(input.isPinnedInTopic),
      showRemove: Boolean(input.hasTopicOverride) && !Boolean(input.alreadyUnassigned),
    };
  }

  const NATIVE_CTX_NEW_TOPIC_ID = 'agy-ctx-new-topic';
  const NATIVE_CTX_MOVE_TOPIC_ID = 'agy-ctx-move-topic';
  const NATIVE_CTX_PIN_IN_TOPIC_ID = 'agy-ctx-pin-in-topic';
  const NATIVE_CTX_REMOVE_TOPIC_ID = 'agy-ctx-remove-topic';
  const NATIVE_MENU_MAX_TOPICS = 50;
  const CONVERSATION_MENU_ANCHOR_IDS = ['rename', 'pin', 'delete', 'archive', 'mark-read'];

  function isConversationAnchorItem(item) {
    if (!item || typeof item !== 'object') return false;
    if (CONVERSATION_MENU_ANCHOR_IDS.includes(String(item.id ?? ''))) return true;
    return String(item.testId ?? item.testid ?? '') === 'conversation-rename-menu-item';
  }

  function evaluateFiberItems(rawItems) {
    let list = rawItems;
    if (typeof list === 'function') {
      try {
        list = list();
      } catch {
        return null;
      }
    }
    return Array.isArray(list) ? list : null;
  }

  function findConversationMenuItems(node, opts = {}) {
    const maxHops = Number.isFinite(opts.maxHops) ? opts.maxHops : 8;
    const isAnchor = typeof opts.isAnchor === 'function' ? opts.isAnchor : isConversationAnchorItem;
    const fiberKey = node && Object.keys(node).find(key => key.startsWith('__reactFiber$'));
    let fiber = fiberKey ? node[fiberKey] : (node?.__reactFiber ?? null);
    for (let hop = 0; fiber && hop < maxHops; hop += 1) {
      const list = evaluateFiberItems(fiber.memoizedProps?.items);
      if (list && list.some(isAnchor)) return list;
      fiber = fiber.return;
    }
    return null;
  }

  function isMenuSeparator(item) {
    return Boolean(item) && (item.type === 'separator' || item.type === 'divider');
  }

  function collapseMenuSeparators(list) {
    const out = [];
    for (const item of list) {
      if (isMenuSeparator(item) && (out.length === 0 || isMenuSeparator(out[out.length - 1]))) continue;
      out.push(item);
    }
    while (out.length > 0 && isMenuSeparator(out[out.length - 1])) out.pop();
    return out;
  }

  function injectTopicActions(items, input = {}) {
    const cleaned = collapseMenuSeparators(
      (items || []).filter(d => Boolean(d) && d.hidden !== true && d.visible !== false),
    );
    const spec = input.spec;
    if (!spec) return cleaned;
    const convId = String(input.convId || '');
    const labels = input.labels || {};
    const handlers = input.handlers instanceof Map ? input.handlers : new Map();
    const onNewTopic = input.onNewTopic || (id => startTopicNaming(id));
    const onMove = input.onMove || ((id, topic) => moveConversationToTopic(id, topic));
    const onTogglePinInTopic = input.onTogglePinInTopic || (id => togglePinConversationInTopic(id));
    const onRemove = input.onRemove || (id => removeConversationFromTopic(id));
    const register = (id, onClick) => {
      handlers.set(id, onClick);
      return onClick;
    };

    const actions = [];
    if (input.onReminder) {
      const id = 'agy-session-reminder';
      actions.push({ id, label: labels.remindLater, onClick: register(id, () => input.onReminder(convId)) });
    }
    if (spec.showNewTopic) {
      actions.push({
        id: NATIVE_CTX_NEW_TOPIC_ID,
        label: labels.ctxNewTopic,
        onClick: register(NATIVE_CTX_NEW_TOPIC_ID, () => onNewTopic(convId)),
      });
    }
    if (spec.showMoveSubmenu) {
      const subItems = [];
      for (const topic of input.topics || []) {
        const id = `${NATIVE_CTX_MOVE_TOPIC_ID}:${topic.slug || resolveTopicSlug(topic.key)}`;
        subItems.push({
          id,
          label: topic.label || topic.key,
          onClick: register(id, () => onMove(convId, topic)),
        });
      }
      actions.push({
        id: NATIVE_CTX_MOVE_TOPIC_ID,
        type: 'submenu',
        label: labels.ctxMoveToTopic,
        items: subItems,
      });
    }
    if (spec.showPinInTopic) {
      actions.push({
        id: NATIVE_CTX_PIN_IN_TOPIC_ID,
        label: spec.isPinnedInTopic
          ? (labels.ctxUnpinInTopic || 'Unpin from topic')
          : (labels.ctxPinInTopic || 'Pin in topic'),
        onClick: register(NATIVE_CTX_PIN_IN_TOPIC_ID, () => onTogglePinInTopic(convId)),
      });
    }
    if (spec.showRemove) {
      actions.push({
        id: NATIVE_CTX_REMOVE_TOPIC_ID,
        label: labels.ctxRemoveFromTopic,
        onClick: register(NATIVE_CTX_REMOVE_TOPIC_ID, () => onRemove(convId)),
      });
    }
    if (actions.length === 0) return cleaned;

    const indexOfId = id => cleaned.findIndex(d => d.id === id);
    const markReadIdx = indexOfId('mark-read');
    const copyIdx = indexOfId('copy');
    const firstSeparatorIdx = cleaned.findIndex(isMenuSeparator);
    let at = cleaned.length;
    if (markReadIdx >= 0) at = markReadIdx + 1;
    else if (copyIdx >= 0) at = copyIdx;
    else if (firstSeparatorIdx >= 0) at = firstSeparatorIdx;
    return [...cleaned.slice(0, at), ...actions, ...cleaned.slice(at)];
  }

  function normalizeNativeAccelerator(value) {
    if (typeof value !== 'string' || !value) return '';
    return value
      .replace(/\u2303/g, 'Control+')
      .replace(/\u2325/g, 'Alt+')
      .replace(/\u21e7/g, 'Shift+')
      .replace(/\u2318/g, 'CmdOrCtrl+')
      .replace(/\u23ce/g, 'Enter');
  }

  function serializeNativeMenu(items, handlers) {
    const sink = handlers instanceof Map ? handlers : new Map();
    const out = [];
    for (const d of items || []) {
      if (!d) continue;
      if (typeof d.onClick === 'function' && d.id != null) sink.set(String(d.id), d.onClick);
      const entry = {
        id: d.id,
        label: d.nativeLabel ?? d.label,
        type: d.type && d.type !== 'item' && d.type !== 'label' ? d.type : 'normal',
        checked: d.checked,
        disabled: d.type === 'label' ? true : d.disabled,
      };
      const accelerator = normalizeNativeAccelerator(d.accelerator);
      if (accelerator) entry.accelerator = accelerator;
      if (Array.isArray(d.items)) entry.submenu = serializeNativeMenu(d.items, sink);
      out.push(entry);
    }
    return out;
  }

  function matchExistingTopic(topics, rawName) {
    const name = normalizeTopicName(rawName);
    if (!name) return null;
    const lowered = name.toLowerCase().replace(/\s+/g, '');
    if (!lowered) return null;
    for (const t of topics || []) {
      if (!t?.key || isPendingTopicKey(t.key)) continue;
      const label = String(t.label || '').toLowerCase().replace(/\s+/g, '');
      const keyTail = String(t.key).toLowerCase().replace(/^topic:/, '').replace(/\s+/g, '');
      if (label === lowered || keyTail === lowered) return t;
    }
    return null;
  }

  function sameDims(a, b) {
    const left = Array.isArray(a) ? a : null;
    const right = Array.isArray(b) ? b : null;
    if (left === null || right === null) return left === right;
    if (left.length !== right.length) return false;
    return left.every((dim, i) => dim === right[i]);
  }

  function transitionTopicNaming(current, event) {
    if (event?.type === 'enter') {
      const convId = String(event.convId || '');
      if (!convId) return { state: null, effect: null };
      return {
        state: { convId, phase: 'naming', draft: '', previousEntry: event.previousEntry || null, prevGroupBy: event.prevGroupBy === undefined ? null : event.prevGroupBy },
        effect: {
          type: 'provisional',
          convId,
          entry: { key: PENDING_TOPIC_KEY, label: PENDING_TOPIC_LABEL },
        },
      };
    }
    if (!current) return { state: null, effect: null };
    if (event?.type === 'draft') {
      return { state: { ...current, draft: normalizeTopicName(event.value) }, effect: null };
    }
    if (event?.type === 'commit') {
      const name = normalizeTopicName(current.draft);
      if (!name || name.toUpperCase() === 'INBOX') return { state: current, effect: null };
      const existing = matchExistingTopic(event.topics, name);
      return {
        state: null,
        effect: {
          type: 'assign',
          convId: current.convId,
          key: existing ? existing.key : `TOPIC:${name}`,
          label: name,
          merged: Boolean(existing),
          previousEntry: current.previousEntry || null,
        },
      };
    }
    if (event?.type === 'cancel') {
      return {
        state: null,
        effect: { type: 'revert', convId: current.convId, previousEntry: current.previousEntry || null },
      };
    }
    return { state: current, effect: null };
  }

  function topicEffectToPatch(effect) {
    if (!effect || !effect.convId) return null;
    if (effect.type === 'provisional' || effect.type === 'revert') return { updates: {}, remove: [] };
    if (effect.type === 'assign') {
      return { updates: { [effect.convId]: { key: effect.key, label: effect.label } }, remove: [] };
    }
    if (effect.type === 'unassign') return { updates: {}, remove: [effect.convId] };
    if (effect.type === 'restore') {
      return effect.entry
        ? { updates: { [effect.convId]: effect.entry }, remove: [] }
        : { updates: {}, remove: [effect.convId] };
    }
    return null;
  }

  function planTopicChange(effect, topicPinnedIds) {
    const { convId, previousEntry } = effect;
    const patch = topicEffectToPatch(effect);
    const undoPatch = topicEffectToPatch({ type: 'restore', convId, entry: previousEntry });
    const index = topicPinnedIds.indexOf(convId);
    const sameTopic = effect.type === 'assign' && previousEntry?.key.toLowerCase() === effect.key.toLowerCase();
    if (index >= 0 && !sameTopic) {
      patch.pin = { id: convId, index: -1 };
      undoPatch.pin = { id: convId, index };
    }
    const canUndo = effect.type === 'assign' || previousEntry || index >= 0;
    return { patch, undoPatch: canUndo ? undoPatch : null };
  }

  function topicMemberId(member) {
    return String(member?.id ?? member?.convId ?? '');
  }

  function orderByPinnedTopics(list, pinnedKeys, keyOf = null) {
    const items = Array.isArray(list) ? list : [];
    const pinned = pinnedKeys instanceof Set
      ? pinnedKeys
      : new Set(Array.isArray(pinnedKeys) ? pinnedKeys : []);
    if (pinned.size === 0) return [...items];
    const readKey = typeof keyOf === 'function'
      ? keyOf
      : it => String(it?.reqKey || it?.topicKey || it?.key || '');
    const head = [];
    const tail = [];
    for (const it of items) {
      const key = readKey(it);
      if (key && pinned.has(key)) head.push(it);
      else tail.push(it);
    }
    return [...head, ...tail];
  }

  function togglePinnedTopic(pinnedTopics, topicKey) {
    const current = (Array.isArray(pinnedTopics) ? pinnedTopics : [])
      .filter(key => typeof key === 'string' && key.trim());
    const key = String(topicKey || '').trim();
    if (!key || isPendingTopicKey(key)) return { next: current, pinned: false, changed: false };
    const isPinned = current.includes(key);
    return {
      next: isPinned ? current.filter(k => k !== key) : [key, ...current],
      pinned: !isPinned,
      changed: true,
    };
  }

  function toggleTopicPinnedConversation(topicPinnedIds, convId) {
    const current = (Array.isArray(topicPinnedIds) ? topicPinnedIds : [])
      .map(id => (typeof id === 'string' ? id.trim() : ''))
      .filter(Boolean);
    const id = typeof convId === 'string' ? convId.trim() : '';
    if (!id) return { next: current, pinned: false, changed: false };
    const isPinned = current.includes(id);
    return {
      next: isPinned ? current.filter(x => x !== id) : [id, ...current],
      pinned: !isPinned,
      changed: true,
    };
  }

  function removeTopicPinnedConversations(topicPinnedIds, convIds) {
    const current = (Array.isArray(topicPinnedIds) ? topicPinnedIds : [])
      .map(id => (typeof id === 'string' ? id.trim() : ''))
      .filter(Boolean);
    const drop = new Set((Array.isArray(convIds) ? convIds : []).map(id => (typeof id === 'string' ? id.trim() : '')).filter(Boolean));
    if (drop.size === 0 || current.length === 0) return { next: current, changed: false };
    const next = current.filter(id => !drop.has(id));
    return { next, changed: next.length !== current.length };
  }

  function buildTopicHeaderMenuActions({ t = {}, pinned, members = [] } = {}) {
    const inboxIds = members.filter(m => m.inInbox).map(m => m.id);
    return [
      {
        id: 'pin',
        testid: 'agy-topic-act-pin',
        label: pinned ? (t.topicMenuUnpin || 'Unpin topic') : (t.topicMenuPin || 'Pin topic'),
      },
      { id: 'edit', testid: 'agy-topic-act-edit', label: t.topicMenuEdit || 'Rename topic' },
      {
        id: 'remove-inbox', testid: 'agy-topic-act-remove-inbox',
        label: t.topicMenuRemoveInbox || 'Remove from inbox',
        ids: inboxIds, disabled: !inboxIds.length,
      },
      {
        id: 'complete', testid: 'agy-topic-act-complete', label: t.topicMenuComplete || 'Complete topic',
        disabled: !members.some(m => m.isUnread || (m.inInbox && !m.followUp)),
      },
      { id: 'separator', separator: true },
      { id: 'ungroup', testid: 'agy-topic-act-ungroup', label: t.topicMenuUngroup || 'Ungroup topic', danger: true },
    ];
  }

  function topicDeltaFromPrev(prevEntries) {
    const updates = {};
    const remove = [];
    for (const [id, entry] of Object.entries(prevEntries || {})) {
      if (entry && entry.key) updates[id] = { key: entry.key, label: entry.label ?? entry.key };
      else remove.push(id);
    }
    return { updates, remove };
  }

  function collectTopicDeltaMembers(members, explicitTopicsOnly) {
    const prevEntries = {};
    const updates = {};
    const remove = [];
    for (const m of members || []) {
      const id = topicMemberId(m);
      if (!id) continue;
      const prev = m.override || null;
      if (prev) {
        prevEntries[id] = prev;
        remove.push(id);
      } else if (explicitTopicsOnly === false) {
        prevEntries[id] = null;
        updates[id] = { key: 'INBOX', label: '' };
      }
    }
    return { prevEntries, updates, remove };
  }

  function planTopicRename(input = {}) {
    const topicKey = String(input.topicKey || '');
    if (!topicKey || isPendingTopicKey(topicKey)) return null;
    const name = normalizeTopicName(input.newName);
    if (!name || name.toUpperCase() === 'INBOX') return null;
    if (name === normalizeTopicName(input.currentLabel)) return null;
    const hit = matchExistingTopic(input.topics, name);
    const merge = hit && hit.key !== topicKey ? hit : null;

    const prevEntries = {};
    const updates = {};
    for (const m of input.members || []) {
      const id = topicMemberId(m);
      if (!id) continue;
      prevEntries[id] = m.override || null;
      updates[id] = merge
        ? { key: merge.key, label: merge.label || merge.key }
        : { key: topicKey, label: name };
    }
    if (Object.keys(updates).length === 0) return null;

    const pinned = Array.isArray(input.pinnedTopics) ? input.pinnedTopics : [];
    const pinnedChanged = Boolean(merge) && pinned.includes(topicKey);
    return {
      updates,
      remove: [],
      prevEntries,
      undoPatch: topicDeltaFromPrev(prevEntries),
      label: name,
      mergedKey: merge ? merge.key : null,
      pinnedChanged,
      nextPinned: pinnedChanged ? [merge.key, ...pinned.filter(k => k !== topicKey && k !== merge.key)] : [...pinned],
    };
  }

  function planTopicUngroup(input = {}) {
    const topicKey = String(input.topicKey || '');
    if (!topicKey || isPendingTopicKey(topicKey)) return null;
    const { prevEntries, updates, remove } = collectTopicDeltaMembers(input.members, input.explicitTopicsOnly);
    if (remove.length === 0 && Object.keys(updates).length === 0) return null;
    const pinned = Array.isArray(input.pinnedTopics) ? input.pinnedTopics : [];
    const nextPinned = pinned.filter(key => key !== topicKey);
    return {
      updates,
      remove,
      prevEntries,
      undoPatch: topicDeltaFromPrev(prevEntries),
      pinnedChanged: nextPinned.length !== pinned.length,
      nextPinned,
    };
  }

  function getStatusGroup(conv) {
    if (conv.statusGroup === 'blocked' || conv.statusGroup === 'in_progress' || conv.statusGroup === 'idle') {
      return conv.statusGroup;
    }
    return conv.status === 'running' ? 'in_progress' : 'idle';
  }

  function isActiveConv(conv) {
    const sg = getStatusGroup(conv);
    return sg === 'in_progress' || sg === 'blocked';
  }

  function getSortTimestampMs(conv, sortBy = 'last_updated') {
    if (sortBy === 'last_user_prompt') {
      return Number(conv?.userInputAtMs || conv?.updatedAtMs || 0);
    }
    return Number(conv?.activeSinceMs ?? conv?.updatedAtMs ?? 0);
  }

  function sidebarAttention(convs, metaById) {
    const waiting = [];
    const due = [];
    const unread = [];
    for (const c of convs) {
      const status = getStatusGroup(c);
      if (status === 'blocked') waiting.push(c);
      if (status !== 'idle') continue;
      const meta = metaById.get(c.id);
      if (meta?.reminderDue) due.push(c.id);
      if (!(c.isUnread || c.markedAsUnread)) continue;
      if (meta?.bucket !== 'idle' && meta?.bucket !== 'later' && !meta?.isSettled) unread.push(c);
    }
    if (!waiting.length && !unread.length && !due.length) return null;
    due.sort((a, b) => metaById.get(a).anchorMs - metaById.get(b).anchorMs);
    const newestFirst = items => items.sort((a, b) => getSortTimestampMs(b) - getSortTimestampMs(a)).map(c => c.id);
    return { waiting: newestFirst(waiting), due, unread: newestFirst(unread) };
  }

  function dueReminderProps(convs, opts) {
    const ids = convs.filter(c => opts.inboxMetaById?.get(c.id)?.reminderDue).map(c => c.id);
    return ids.length ? { _agyDueIds: ids } : {};
  }

  function collectUnreadIds(convs) {
    const ids = [];
    for (const c of convs || []) {
      if (c && c.id && (c.isUnread || c.markedAsUnread)) ids.push(c.id);
    }
    return ids;
  }

  function formatRelativeTime(ms, t) {
    if (!ms) return '';
    const diff = Date.now() - ms;
    if (diff < 60000) return t.justNow || 'now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
    if (diff < 86400000 * 7) return `${Math.floor(diff / 86400000)}d`;
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function compareInternalRows(a, b, sortBy = 'last_updated', pinRank = null) {
    const rank = c => {
      const sg = getStatusGroup(c);
      if (sg === 'blocked') return 0;
      if (sg === 'in_progress') return 1;
      if (pinRank && pinRank.has(c.id)) return 2;
      return c.isUnread ? 3 : 4;
    };
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 2 && pinRank) {
      return pinRank.get(a.id) - pinRank.get(b.id);
    }
    return getSortTimestampMs(b, sortBy) - getSortTimestampMs(a, sortBy);
  }

  function buildReqClusters(convs, sortBy = 'last_updated', topicPinnedIds = null) {
    const byReq = new Map();
    const standaloneRows = [];
    let pinRank = null;
    if (Array.isArray(topicPinnedIds) && topicPinnedIds.length > 0) {
      pinRank = new Map();
      topicPinnedIds.forEach((id, idx) => {
        if (typeof id === 'string' && id && !pinRank.has(id)) pinRank.set(id, idx);
      });
    }
    for (const c of convs) {
      if (c.reqKind && c.reqKind !== 'inbox' && c.reqKey && c.reqKey !== 'INBOX') {
        if (!byReq.has(c.reqKey)) byReq.set(c.reqKey, []);
        byReq.get(c.reqKey).push(c);
      } else {
        standaloneRows.push(c);
      }
    }

    const clusters = [];
    for (const [reqKey, groupItems] of byReq.entries()) {
      if (!groupItems.length) continue;
      const sorted = [...groupItems].sort((a, b) => compareInternalRows(a, b, sortBy, pinRank));
      let blockedCount = 0;
      let runningCount = 0;
      let unreadCount = 0;
      const unreadIds = [];
      let latestMs = 0;
      let latestActiveMs = 0;
      let bestLabel = sorted[0]?.reqLabel || reqKey;

      for (const it of sorted) {
        const sg = getStatusGroup(it);
        const ms = getSortTimestampMs(it, sortBy);
        if (it.isUnread || it.markedAsUnread) unreadIds.push(it.id);
        if (sg === 'blocked') {
          blockedCount += 1;
          if (ms > latestActiveMs) latestActiveMs = ms;
        } else if (sg === 'in_progress') {
          runningCount += 1;
          if (!blockedCount && ms > latestActiveMs) latestActiveMs = ms;
        } else if (it.isUnread) {
          unreadCount += 1;
        }
        if (ms > latestMs) latestMs = ms;
        if (it.reqLabel && it.reqLabel.length > bestLabel.length) bestLabel = it.reqLabel;
      }

      const highestStatus = blockedCount > 0
        ? 'blocked'
        : (runningCount > 0 ? 'in_progress' : 'idle');

      const heldDoneIds = highestStatus === 'idle'
        ? []
        : sorted.filter(it => getStatusGroup(it) === 'idle').map(it => it.id);

      clusters.push({
        kind: 'group',
        reqKey,
        label: bestLabel,
        items: sorted,
        blockedCount,
        runningCount,
        unreadCount,
        unreadIds,
        isUnread: unreadCount > 0,
        highestStatus,
        heldDoneIds,
        heldDoneCount: heldDoneIds.length,
        latestMs,
        latestActiveMs: latestActiveMs || latestMs,
      });
    }

    return { clusters, standaloneRows };
  }

  function sortReqClusters(clusters) {
    const rank = g => {
      if (g.highestStatus === 'blocked') return 0;
      if (g.highestStatus === 'in_progress') return 1;
      return g.isUnread ? 2 : 3;
    };
    return [...clusters].sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra <= 1) return (b.latestActiveMs || 0) - (a.latestActiveMs || 0);
      return (b.latestMs || 0) - (a.latestMs || 0);
    });
  }

  function makeReqClusterHeader(cluster, gPathKey, depth, isCollapsed, toggleKey) {
    return {
      type: 'header',
      id: `header-agy-req:${gPathKey}`,
      label: cluster.label,
      count: cluster.items.length,
      isCollapsed,
      _agyKind: 'req-header',
      _agyDepth: depth,
      _agyToggleKey: toggleKey,
      _agyRunning: cluster.runningCount,
      _agyBlocked: cluster.blockedCount,
      _agyHeldDone: cluster.heldDoneCount || 0,
      _agyTopicKey: cluster.reqKey,
      _agyUnread: cluster.unreadCount,
      _agyUnreadIds: cluster.unreadIds || [],
      _agyTotal: cluster.items.length,
      _agyLatestMs: cluster.latestMs,
    };
  }

  function makeUngroupedHeader(convs, sectionPath, depth, opts) {
    const t = opts.t || {};
    const toggleKey = `col:${sectionPath}/ungrouped`;
    const isCollapsed = resolveHeaderCollapse(convs, toggleKey, false, opts);
    const unreadIds = collectUnreadIds(convs);
    return {
      type: 'header',
      id: `header-agy-ungrouped:${sectionPath}`,
      label: t.ungroupedTitle || '未分组',
      count: convs.length,
      isCollapsed,
      _agyKind: 'ungrouped-header',
      _agyDepth: depth,
      _agyToggleKey: toggleKey,
      _agyUnread: unreadIds.length,
      _agyUnreadIds: unreadIds,
    };
  }

  function makePageShowMore(pageKey, remaining, depth, t, forceIndent = false) {
    const indented = forceIndent || depth > 0;
    const effectiveDepth = forceIndent ? Math.max(depth, 1) : depth;
    return {
      type: 'show-more',
      id: `show-more-agy-page:${pageKey}`,
      groupId: `agy-page:${pageKey}`,
      isIndented: indented,
      label: `${t.showMore} (${remaining})`,
      _agyIndentPx: indented ? effectiveDepth * 14 : 0,
    };
  }

  function resolveHeaderCollapse(items, toggleKey, defaultCollapsed, opts) {
    const baseCollapsed = defaultCollapsed ? !opts.collapsedSet.has(toggleKey) : opts.collapsedSet.has(toggleKey);
    if (!baseCollapsed || !opts?._revealOut || !Array.isArray(items) || !items.some(opts._revealMatchFn)) {
      return baseCollapsed;
    }
    opts._revealOut.toggleOps.push({ toggleKey, action: defaultCollapsed ? 'add' : 'delete' });
    if (defaultCollapsed) opts.collapsedSet.add(toggleKey);
    else opts.collapsedSet.delete(toggleKey);
    return false;
  }

  function resolveSectionCollapse(items, path, opts) {
    const folded = opts.collapseHistory && path === 'status:idle';
    const toggleKey = `${folded ? 'exp' : 'col'}:${path}`;
    return { toggleKey, isCollapsed: resolveHeaderCollapse(items, toggleKey, folded, opts) };
  }

  function resolveTopicCollapse(cluster, toggleKey, defaultCollapsed, opts) {
    const { reqKey, items } = cluster;
    if (isPendingTopicKey(reqKey) || opts.renamingToggleKey === toggleKey) return false;
    const openKey = `exp:topic:${reqKey}`;
    const closedKey = `col:topic:${reqKey}`;
    if (opts.collapsedSet.has(openKey)) return false;
    if (opts.collapsedSet.has(closedKey)) {
      if (resolveHeaderCollapse(items, closedKey, false, opts)) return true;
      opts._revealOut.toggleOps.push({ toggleKey: openKey, action: 'add' });
      return false;
    }
    if (items.some(c => c.id === opts.activeChatId)) return false;
    return resolveHeaderCollapse(items, toggleKey, defaultCollapsed, opts);
  }

  function topicFoldKey(pathKey) {
    const start = pathKey.indexOf('/req:');
    return start < 0 ? pathKey : pathKey.slice(start + 1);
  }

  function sliceWithReveal(list, baseLimit, pageKey, matcherFn, opts) {
    const rawLimit = !opts.isHistory ? (opts.expandedLimits[pageKey] || baseLimit) : list.length;
    const head = list.slice(0, rawLimit);
    if (!opts?._revealOut || head.some(matcherFn)) {
      return head;
    }
    const idx = list.findIndex(matcherFn);
    if (idx < 0 || idx < rawLimit) return head;
    const raised = idx + 15;
    opts._revealOut.limitPatches[pageKey] = raised;
    opts.expandedLimits[pageKey] = raised;
    return list.slice(0, raised);
  }

  function makeStandaloneHeader(standaloneRows, prefixPath, depth, opts) {
    const inboxPathKey = prefixPath ? `${prefixPath}/req:INBOX` : 'req:INBOX';
    let runningCount = 0;
    let blockedCount = 0;
    let unreadCount = 0;
    const unreadIds = [];
    for (const c of standaloneRows) {
      if (c.isUnread || c.markedAsUnread) unreadIds.push(c.id);
      if (getStatusGroup(c) === 'blocked') blockedCount += 1;
      else if (getStatusGroup(c) === 'in_progress') runningCount += 1;
      else if (c.isUnread) unreadCount += 1;
    }
    // A running conversation may never hide behind a collapsed header, so the default flips with the
    // live count; an all-idle tail keeps the historical 独立会话 collapsed-by-default contract.
    const activeCount = runningCount + blockedCount;
    const defaultCollapsed = activeCount === 0;
    const inboxToggleKey = `${defaultCollapsed ? 'exp' : 'col'}:${inboxPathKey}`;
    const isCollapsed = resolveHeaderCollapse(standaloneRows, inboxToggleKey, defaultCollapsed, opts);
    return {
      inboxPathKey,
      isCollapsed,
      activeCount,
      header: {
        type: 'header',
        id: `header-agy:${inboxPathKey}`,
        label: opts.t.standalone,
        count: standaloneRows.length,
        isCollapsed,
        _agyKind: 'top-header',
        _agyIconName: 'folder',
        _agyDepth: depth,
        _agyToggleKey: inboxToggleKey,
        _agyRunning: runningCount,
        ...(blockedCount && { _agyBlocked: blockedCount }),
        _agyUnread: unreadCount,
        _agyUnreadIds: unreadIds,
      },
    };
  }

  function markNestedGroupPos(baseGroupId, idx, total) {
    if (typeof baseGroupId !== 'string' || !baseGroupId.startsWith('agy-nested-d')) return baseGroupId;
    if (total === 1) return `${baseGroupId}::pos=only`;
    if (total <= 1) return baseGroupId;
    if (idx === 0) return `${baseGroupId}::pos=first`;
    if (idx === total - 1) return `${baseGroupId}::pos=last`;
    return baseGroupId;
  }

  const TOPIC_PENDING_READ_LIMIT = 3;

  function makeReadIdleFoldRow(gPathKey, foldedCount, depth, t, expanded) {
    return {
      type: 'show-more',
      id: `show-more-agy-fold:${gPathKey}`,
      groupId: `agy-fold:${gPathKey}`,
      isIndented: true,
      label: (expanded
        ? (t.collapseReadIdle || '收起 ⌄')
        : (t.expandReadIdle || '另 {n} 条 ▸')).replace('{n}', String(foldedCount)),
      // Antigravity's indented show-more wraps with pl-5 (20px) + pl-2.5 (10px) = 30px; +18px aligns flush with d1 child titles (38px + 10px = 48px).
      _agyIndentPx: 18 + Math.max(0, depth - 1) * 14,
    };
  }

  function isTopicMemberPending(conv, meta) {
    if (!conv) return false;
    if (getStatusGroup(conv) !== 'idle') return true;
    if (conv.isUnread || conv.markedAsUnread) return true;
    if (!meta) return false;
    if (meta.isManualUnread || meta.isFollowUp) return true;
    return meta.bucket === 'inbox' || meta.heldBucket === 'inbox';
  }

  function latestConversation(items) {
    return items.reduce((a, b) => b.updatedAtMs > a.updatedAtMs ? b : a);
  }

  function appendClusterRows(out, items, gPathKey, depth, opts, foldReadIdle, headerTarget = null) {
    const childGroupId = `agy-nested-d${Math.min(Math.max(depth, 1), 3)}:${gPathKey}`;
    const pushRows = (list, startIdx, total) => {
      list.forEach((it, i) => out.push({
        type: 'row',
        id: it.id,
        cascadeId: it.id,
        isIndented: true,
        groupId: markNestedGroupPos(childGroupId, startIdx + i, total),
      }));
    };

    if (!foldReadIdle) {
      pushRows(items, 0, items.length);
      return;
    }

    const { expandedReadIdleGroups, activeChatId, t = {} } = opts;
    const metaById = opts.inboxMetaById instanceof Map ? opts.inboxMetaById : null;
    const topicPinnedSet = new Set(Array.isArray(opts.topicPinnedIds) ? opts.topicPinnedIds : []);
    const latest = headerTarget ? latestConversation(items) : null;
    const visibleNow = [];
    const foldedReadIdle = [];
    let pendingReadShown = 0;
    for (const it of items) {
      const meta = metaById ? metaById.get(it.id) : null;
      const isUnread = Boolean(it.isUnread || it.markedAsUnread || meta?.isManualUnread);
      const isPinnedInTopic = topicPinnedSet.has(it.id);
      const keepVisible = isPinnedInTopic || meta?.reminderDue || (headerTarget ? it === latest : meta?.isFollowUp);
      if (isActiveConv(it) || isUnread || it.id === activeChatId || keepVisible) {
        visibleNow.push(it);
        continue;
      }
      const isPendingUnsettled = !headerTarget && (meta?.bucket === 'inbox' || meta?.heldBucket === 'inbox');
      if (isPendingUnsettled && pendingReadShown < TOPIC_PENDING_READ_LIMIT) {
        visibleNow.push(it);
        pendingReadShown += 1;
      } else {
        foldedReadIdle.push(it);
      }
    }
    if (foldedReadIdle.length === 0) {
      pushRows(visibleNow, 0, visibleNow.length);
      return;
    }
    let foldExpanded = expandedReadIdleGroups.has(topicFoldKey(gPathKey));
    if (!foldExpanded && opts?._revealOut && foldedReadIdle.some(opts._revealMatchFn)) {
      opts._revealOut.readIdleKeys.push(gPathKey);
      expandedReadIdleGroups.add(gPathKey);
      foldExpanded = true;
    }
    const nestedTotal = visibleNow.length + (foldExpanded ? foldedReadIdle.length : 0);
    pushRows(visibleNow, 0, nestedTotal);
    if (foldExpanded) {
      pushRows(foldedReadIdle, visibleNow.length, nestedTotal);
    }
    if (headerTarget) {
      headerTarget._agyFoldKey = gPathKey;
      headerTarget._agyFoldCount = foldedReadIdle.length;
      headerTarget._agyFoldExpanded = foldExpanded;
      headerTarget._agyFoldLabel = (foldExpanded
        ? (t.collapseTopic || '收纳')
        : (t.expandReadIdle || '另 {n} 条 ▸')).replace('{n}', String(foldedReadIdle.length));
      return;
    }
    out.push(makeReadIdleFoldRow(gPathKey, foldedReadIdle.length, depth, t, foldExpanded));
  }

  function emitClusterGroupItems(out, cluster, gPathKey, depth, bucketKey, opts) {
    const { isHistory } = opts;
    const pinned = !isHistory && opts.pinnedTopics.includes(cluster.reqKey);
    const defaultCollapsed = bucketKey === 'idle' && !pinned;
    const toggleKey = defaultCollapsed ? `exp:${gPathKey}` : `col:${gPathKey}`;
    const isCollapsed = resolveTopicCollapse(cluster, toggleKey, defaultCollapsed, opts);

    const headerItem = {
      type: 'header',
      id: `header-agy-req:${gPathKey}`,
      label: cluster.label,
      count: cluster.items.length,
      isCollapsed,
      _agyKind: 'req-header',
      _agyDepth: depth,
      _agyToggleKey: toggleKey,
      _agyRunning: cluster.runningCount,
      _agyBlocked: cluster.blockedCount,
      _agyHeldDone: cluster.heldDoneCount || 0,
      _agyTopicKey: cluster.reqKey,
      _agyUnread: cluster.unreadCount,
      _agyUnreadIds: cluster.unreadIds || [],
      _agyTotal: cluster.items.length,
      _agyLatestMs: cluster.latestMs,
    };
    out.push(headerItem);

    if (isCollapsed) return;

    const foldHistory = !isHistory && (!defaultCollapsed || Boolean(opts.inboxMetaById));
    appendClusterRows(out, cluster.items, gPathKey, depth, opts, foldHistory, headerItem);
  }

  const EPS_MS = 1000;

  function classifyIdleInboxStatus(conv, inboxPrefs, nowMs, groupIdleAtMs = 0) {
    const id = conv.id;
    const updatedAtMs = Number(conv.updatedAtMs || 0);
    const userInputAtMs = Number(conv.userInputAtMs || 0);
    const enabledAtMs = Number(inboxPrefs.enabledAtMs || 0);
    const retireHours = Math.max(1, Number(inboxPrefs.autoRetireHours || 24));
    const retireWindowMs = retireHours * 3600000;

    const remindAt = inboxPrefs.reminders?.[id];
    if (remindAt) {
      return remindAt > nowMs
        ? { bucket: 'later', reason: 'reminder', anchorMs: remindAt }
        : { bucket: 'inbox', reason: 'reminder_due', reminderDue: true, isFollowUp: true, anchorMs: remindAt };
    }
    const rawSettled = inboxPrefs.settled?.[id];
    const settledValid = Boolean(
      rawSettled
      && Number(rawSettled.atMs) > 0
      && !(updatedAtMs > Number(rawSettled.updatedMs || 0) + EPS_MS)
    );

    const rawFollowAtMs = Number(inboxPrefs.followUp?.[id] || 0);
    const followNewTurn = rawFollowAtMs > 0
      && userInputAtMs > rawFollowAtMs + EPS_MS
      && updatedAtMs > userInputAtMs + EPS_MS;
    const followValid = rawFollowAtMs > 0 && !followNewTurn;

    let winner = null;
    let bestAt = -1;
    if (settledValid && Number(rawSettled.atMs) > bestAt) {
      bestAt = Number(rawSettled.atMs);
      winner = 'settled';
    }
    if (followValid && rawFollowAtMs > bestAt) {
      bestAt = rawFollowAtMs;
      winner = 'followUp';
    }
    if (winner === 'followUp') {
      return {
        bucket: 'inbox',
        isFollowUp: true,
        followUpAtMs: rawFollowAtMs,
        anchorMs: Math.max(rawFollowAtMs, updatedAtMs),
        reason: 'follow_up',
      };
    }

    if (winner === 'settled') {
      if (conv.markedAsUnread && rawSettled.settledMarkedUnread !== true) {
        return {
          bucket: 'inbox',
          isManualUnread: true,
          anchorMs: Math.max(updatedAtMs, nowMs),
          reason: 'marked_unread',
        };
      }
      return {
        bucket: 'idle',
        isSettled: true,
        settledAtMs: Number(rawSettled.atMs),
        anchorMs: updatedAtMs,
        reason: 'settled',
      };
    }

    if (conv.markedAsUnread) {
      return {
        bucket: 'inbox',
        isManualUnread: true,
        anchorMs: Math.max(updatedAtMs, enabledAtMs || 0),
        reason: 'marked_unread',
      };
    }

    const idleSinceMs = Math.max(updatedAtMs, Number(groupIdleAtMs || 0));
    if (enabledAtMs > 0 && idleSinceMs >= enabledAtMs - EPS_MS) {
      const inWindow = conv.isUnread
        ? idleSinceMs >= (inboxPrefs.unreadSinceMs || 0)
        : nowMs - idleSinceMs <= retireWindowMs;
      if (inWindow) {
        return {
          bucket: 'inbox',
          anchorMs: idleSinceMs,
          reason: 'new_idle',
        };
      }
      return {
        bucket: 'idle',
        isAutoRetired: true,
        anchorMs: idleSinceMs,
        reason: 'auto_retired',
      };
    }

    return {
      bucket: 'idle',
      anchorMs: updatedAtMs,
      reason: 'historical',
    };
  }

  function classifyInboxConversation(conv, inboxPrefs, nowMs = Date.now(), groupCtx = null) {
    if (!conv || !inboxPrefs || inboxPrefs.enabled === false || conv.isArchived) {
      return { bucket: 'idle', reason: 'disabled', anchorMs: Number(conv?.updatedAtMs || 0) };
    }
    if (getStatusGroup(conv) !== 'idle') {
      return { bucket: 'active', reason: 'active', anchorMs: Number(conv.updatedAtMs || 0) };
    }
    if (groupCtx?.heldDone) {
      // boundary: a finished member of a still-running Topic group stays in the group instead of moving to Inbox,
      // while preserving its own settle/follow-up/retire triage so read-but-unsettled members stay visible until settled.
      const heldTriage = classifyIdleInboxStatus(conv, inboxPrefs, nowMs, 0);
      return {
        bucket: 'active',
        reason: 'topic_held',
        isTopicHeld: true,
        heldBucket: heldTriage.bucket,
        isFollowUp: Boolean(heldTriage.isFollowUp),
        ...(heldTriage.reminderDue && { reminderDue: true }),
        isSettled: Boolean(heldTriage.isSettled),
        isManualUnread: Boolean(heldTriage.isManualUnread),
        anchorMs: Number(conv.updatedAtMs || 0),
      };
    }
    return classifyIdleInboxStatus(conv, inboxPrefs, nowMs, groupCtx?.groupIdleAtMs || 0);
  }

  function inboxEntryRank(entry) {
    if (entry.conv.isUnread || entry.cls.isManualUnread || entry.cls.reminderDue) return 0;
    if (entry.cls.isFollowUp) return 1;
    return 2;
  }

  function partitionInboxBuckets(convs, inboxPrefs, nowMs = Date.now(), groupCtxById = null) {
    const inboxEntries = [];
    const remainingConvs = [];
    const metaById = new Map();

    for (const c of convs || []) {
      const cls = classifyInboxConversation(c, inboxPrefs, nowMs, groupCtxById?.get(c.id) || null);
      metaById.set(c.id, cls);
      if (cls.bucket === 'inbox') {
        inboxEntries.push({ conv: c, cls });
      } else {
        remainingConvs.push(c);
      }
    }

    inboxEntries.sort((a, b) => {
      const ra = inboxEntryRank(a);
      const rb = inboxEntryRank(b);
      if (ra !== rb) return ra - rb;
      return (b.cls.anchorMs || b.conv.updatedAtMs || 0) - (a.cls.anchorMs || a.conv.updatedAtMs || 0);
    });

    return { inboxEntries, remainingConvs, metaById };
  }

  function isInboxClusterEntry(e) {
    const conv = e.conv;
    return Boolean(conv.reqKind) && conv.reqKind !== 'inbox' && Boolean(conv.reqKey) && conv.reqKey !== 'INBOX';
  }

  const INBOX_READ_TOPICS_LIMIT = 3;

  function buildInboxTopicGroupedItems(visible, opts) {
    const sortBy = opts.sortBy || 'last_updated';
    const topicPinnedIds = Array.isArray(opts.topicPinnedIds) ? opts.topicPinnedIds : [];
    const topicPinnedSet = new Set(topicPinnedIds);
    const { clusters } = buildReqClusters(visible.map(e => e.conv), sortBy, topicPinnedIds);
    const clusterByKey = new Map(clusters.map(c => [c.reqKey, opts.mixedTopics?.get(c.reqKey) || c]));
    const entryById = new Map(visible.map(e => [e.conv.id, e]));
    const pinnedKeys = Array.isArray(opts.pinnedTopics) ? opts.pinnedTopics : [];
    const expandedGroups = opts.expandedReadIdleGroups instanceof Set ? opts.expandedReadIdleGroups : null;
    const emitted = new Set();
    const out = [];
    let emittedTopicCount = 0;

    // A topic's members can straddle inbox rank segments; the cluster is batch-emitted in its
    // earliest segment (highestInboxRank), the same predicate status grouping uses via highestStatus.
    const highestInboxRank = new Map();
    const segments = [];
    let segment = null;
    for (const e of visible) {
      const rank = inboxEntryRank(e);
      if (!segment || segment.rank !== rank) {
        segment = { rank, entries: [] };
        segments.push(segment);
      }
      segment.entries.push(e);
      if (!isInboxClusterEntry(e)) continue;
      const reqKey = e.conv.reqKey;
      const prev = highestInboxRank.get(reqKey);
      if (prev === undefined || rank < prev) highestInboxRank.set(reqKey, rank);
    }

    const pushCluster = reqKey => {
      if (emitted.has(reqKey)) return;
      const cluster = clusterByKey.get(reqKey);
      if (!cluster) return;
      emitted.add(reqKey);
      emittedTopicCount += 1;
      const gPathKey = `inbox/req:${reqKey}`;
      const isPending = isPendingTopicKey(reqKey);
      const mixed = opts.mixedTopics?.has(reqKey);
      const preview = opts.compactSingleLine && !mixed && !isPending && !opts._inboxCompactSingle;
      const toggleKey = preview ? `exp:inbox/preview:${reqKey}` : `col:${gPathKey}`;
      const isCollapsed = !opts._inboxCompactSingle && resolveTopicCollapse(cluster, toggleKey, preview, opts);
      if (preview && isCollapsed) {
        const latest = cluster.items.find(it => entryById.get(it.id).cls.reminderDue) || latestConversation(cluster.items);
        const hidden = cluster.items.filter(it => it !== latest).map(it => entryById.get(it.id));
        out.push({
          type: 'row', id: latest.id, cascadeId: latest.id, isIndented: false, groupId: 'inbox',
          _agyPreview: {
            toggleKey, topicKey: reqKey, label: cluster.label, count: cluster.items.length,
            unread: hidden.some(e => e.conv.isUnread || e.conv.markedAsUnread || e.cls.isManualUnread),
            followUp: cluster.items.some(it => entryById.get(it.id).cls.isFollowUp),
            pinned: cluster.items.some(it => topicPinnedSet.has(it.id)),
          },
        });
        return;
      }
      const headerItem = makeReqClusterHeader(cluster, gPathKey, 1, isCollapsed, toggleKey);
      out.push(headerItem);
      if (isCollapsed) return;
      const childGroupId = `agy-nested-d1:${gPathKey}`;
      if (mixed && opts._inboxCompactSingle) {
        const id = visible[0].conv.id;
        out.push({ type: 'row', id, cascadeId: id, isIndented: true, groupId: markNestedGroupPos(childGroupId, 0, 1) });
        return;
      }
      if (preview || isPending) {
        const nestedTotal = cluster.items.length;
        cluster.items.forEach((it, idx) => {
          out.push({ type: 'row', id: it.id, cascadeId: it.id, isIndented: true, groupId: markNestedGroupPos(childGroupId, idx, nestedTotal) });
        });
        return;
      }

      const visibleNow = [];
      const foldedRead = [];
      let pendingReadShown = 0;
      for (const it of cluster.items) {
        const cls = entryById.get(it.id)?.cls;
        const isUnreadItem = Boolean(it.isUnread || it.markedAsUnread || cls?.isManualUnread);
        const isPinnedOrActive = Boolean(cls?.isFollowUp) || topicPinnedSet.has(it.id) || Boolean(opts.activeChatId && it.id === opts.activeChatId);
        if (isUnreadItem || isPinnedOrActive) {
          visibleNow.push(it);
        } else if (cls && pendingReadShown < TOPIC_PENDING_READ_LIMIT) {
          visibleNow.push(it);
          pendingReadShown += 1;
        } else {
          foldedRead.push(it);
        }
      }

      let foldExpanded = Boolean(expandedGroups && (expandedGroups.has(gPathKey) || expandedGroups.has(topicFoldKey(gPathKey))));
      if (!foldExpanded && foldedRead.length > 0 && opts?._revealOut && foldedRead.some(opts._revealMatchFn)) {
        opts._revealOut.readIdleKeys.push(gPathKey);
        if (expandedGroups) expandedGroups.add(gPathKey);
        foldExpanded = true;
      }

      const shown = foldExpanded ? [...visibleNow, ...foldedRead] : visibleNow;
      shown.forEach((it, idx) => {
        out.push({ type: 'row', id: it.id, cascadeId: it.id, isIndented: true, groupId: markNestedGroupPos(childGroupId, idx, shown.length) });
      });

      if (foldedRead.length > 0) {
        const t = opts.t || {};
        headerItem._agyFoldKey = gPathKey;
        headerItem._agyFoldCount = foldedRead.length;
        headerItem._agyFoldExpanded = foldExpanded;
        headerItem._agyFoldLabel = (foldExpanded
          ? (t.collapseInboxRead || '收起 ⌄')
          : (t.expandInboxRead || '另 {n} 条 ▸')
        ).replace('{n}', String(foldedRead.length));
      }
    };

    // Band 1: Urgent segments (unread rank 0 & follow-up rank 1) + pending naming topics stay at
    // the top of Inbox so unread standalone threads are never pushed below read topics.
    const readTopicKeys = [];
    const readTopicSeen = new Set();
    const readStandaloneConvs = [];
    const readStandaloneOut = [];

    for (const seg of segments) {
      if (seg.rank < 2) {
        const urgentKeys = [];
        for (const [reqKey, rank] of highestInboxRank.entries()) {
          if (rank === seg.rank) urgentKeys.push(reqKey);
        }
        for (const e of seg.entries) {
          if (!isInboxClusterEntry(e)) {
            out.push({
              type: 'row',
              id: e.conv.id,
              cascadeId: e.conv.id,
              isIndented: true,
              groupId: 'inbox',
            });
          }
        }
        for (const reqKey of orderByPinnedTopics(urgentKeys, pinnedKeys, k => k)) {
          if (pinnedKeys.includes(reqKey)) pushCluster(reqKey);
        }
        for (const e of seg.entries) {
          if (isInboxClusterEntry(e)) pushCluster(e.conv.reqKey);
        }
        continue;
      }

      for (const e of seg.entries) {
        if (!isInboxClusterEntry(e)) {
          readStandaloneConvs.push(e.conv);
          readStandaloneOut.push({
            type: 'row',
            id: e.conv.id,
            cascadeId: e.conv.id,
            isIndented: true,
            groupId: 'inbox',
          });
          continue;
        }
        const reqKey = e.conv.reqKey;
        if (isPendingTopicKey(reqKey)) {
          pushCluster(reqKey);
          continue;
        }
        if (!emitted.has(reqKey) && !readTopicSeen.has(reqKey)) {
          readTopicSeen.add(reqKey);
          readTopicKeys.push(reqKey);
        }
      }
    }

    // Band 2: All-read topics collapse to a single line by default and cap at INBOX_READ_TOPICS_LIMIT
    // so read topics never push read standalone threads off the first screen.
    const orderedReadKeys = orderByPinnedTopics(readTopicKeys, pinnedKeys, k => k);
    const capFoldKey = 'inbox:read-topics';
    const hasCappedTail = orderedReadKeys.length > INBOX_READ_TOPICS_LIMIT;
    let capExpanded = !hasCappedTail || Boolean(expandedGroups && expandedGroups.has(capFoldKey));
    if (!capExpanded) {
      const hiddenClusters = orderedReadKeys.slice(INBOX_READ_TOPICS_LIMIT).map(k => clusterByKey.get(k)).filter(Boolean);
      const activeInTail = Boolean(opts.activeChatId && hiddenClusters.some(c => c.items.some(it => it.id === opts.activeChatId)));
      const revealInTail = Boolean(opts?._revealOut && typeof opts._revealMatchFn === 'function'
        && hiddenClusters.some(c => c.items.some(opts._revealMatchFn)));
      if (activeInTail || revealInTail) {
        capExpanded = true;
        if (revealInTail) {
          opts._revealOut.readIdleKeys.push(capFoldKey);
          if (expandedGroups) expandedGroups.add(capFoldKey);
        }
      }
    }

    const visibleReadKeys = capExpanded ? orderedReadKeys : orderedReadKeys.slice(0, INBOX_READ_TOPICS_LIMIT);
    for (const reqKey of visibleReadKeys) {
      pushCluster(reqKey);
    }
    if (hasCappedTail) {
      const t = opts.t || {};
      const hiddenCount = orderedReadKeys.length - INBOX_READ_TOPICS_LIMIT;
      out.push({
        type: 'show-more',
        id: `show-more-agy-fold:${capFoldKey}`,
        groupId: `agy-fold:${capFoldKey}`,
        isIndented: true,
        label: (capExpanded
          ? (t.collapseInboxReadTopics || '收起其余话题')
          : (t.expandInboxReadTopics || '+{n} 个已读话题')
        ).replace('{n}', String(hiddenCount)),
        // Native indented show-more starts at 30px (sbX=38px); +8px aligns flush with topic titles (sbX=46px).
        _agyIndentPx: 8,
      });
    }

    // Band 3: Read standalone rows get an explicit collapsible "未分组" subheader when topics precede them.
    if (emittedTopicCount > 0 && readStandaloneOut.length > 0) {
      const ungroupedHeader = makeUngroupedHeader(readStandaloneConvs, 'inbox', 1, opts);
      out.push(ungroupedHeader);
      if (!ungroupedHeader.isCollapsed) out.push(...readStandaloneOut);
    } else {
      out.push(...readStandaloneOut);
    }
    return out;
  }

  function buildInboxSectionItems(inboxEntries, opts) {
    const { t } = opts;
    const out = [];

    const inboxToggleKey = 'col:inbox';
    const revealTopic = opts._revealOut && opts.mixedTopics
      ? [...opts.mixedTopics.values()].find(group => group.items.some(opts._revealMatchFn))
      : null;
    const inboxOpts = revealTopic ? { ...opts, _revealMatchFn: c => c.reqKey === revealTopic.reqKey } : opts;
    const inboxConvs = inboxEntries.map(e => e.conv);
    const isInboxCollapsed = resolveHeaderCollapse(inboxConvs, inboxToggleKey, false, inboxOpts);
    const inboxUnreadIds = inboxEntries
      .filter(e => Boolean(e.conv.isUnread) || Boolean(e.cls.isManualUnread))
      .map(e => e.conv.id)
      .filter(Boolean);
    const inboxSettleableIds = inboxEntries
      .filter(e => !e.cls.isFollowUp)
      .map(e => e.conv.id)
      .filter(Boolean);
    const inboxUnreadCount = inboxUnreadIds.length;

    out.push({
      type: 'header',
      id: 'header-inbox',
      label: t.inboxTitle || 'Inbox',
      ...dueReminderProps(inboxConvs, opts),
      count: inboxEntries.length,
      isCollapsed: inboxEntries.length === 0 ? true : isInboxCollapsed,
      _agyKind: 'top-header',
      _agyIconName: 'inbox',
      _agyInboxKind: 'inbox',
      _agyDepth: 0,
      _agyToggleKey: inboxToggleKey,
      _agyUnread: inboxUnreadCount,
      _agyUnreadIds: inboxUnreadIds,
      _agySettleableIds: inboxSettleableIds,
    });

    if (!isInboxCollapsed && inboxEntries.length > 0) {
      const compactEligible = opts.inboxCompactLatest === true && inboxEntries.length > 1;
      let compactCollapsed = compactEligible && opts.inboxCompactExpanded !== true;
      if (compactCollapsed && opts?._revealOut && typeof opts._revealMatchFn === 'function'
        && !opts._revealMatchFn(inboxEntries[0].conv) && inboxEntries.some(e => inboxOpts._revealMatchFn(e.conv))) {
        // boundary: 定位目标落在被精简隐藏的条目里时本轮按展开渲染，否则 reveal 会被误判成 not-in-list
        compactCollapsed = false;
        opts._revealOut.inboxCompactExpand = true;
      }
      const bodyEntries = compactCollapsed ? inboxEntries.slice(0, 1) : inboxEntries;
      const visible = sliceWithReveal(bodyEntries, 40, 'inbox:list', e => inboxOpts._revealMatchFn(e.conv), opts);
      if (opts.groupInboxByTopic) {
        if (visible.length < bodyEntries.length) {
          const topics = new Set(visible.filter(isInboxClusterEntry).map(e => e.conv.reqKey));
          if (opts.activeChatId && opts.mixedTopics) {
            for (const group of opts.mixedTopics.values()) {
              if (group.items.some(c => c.id === opts.activeChatId)) topics.add(group.reqKey);
            }
          }
          visible.push(...bodyEntries.slice(visible.length).filter(e => topics.has(e.conv.reqKey)));
        }
        out.push(...buildInboxTopicGroupedItems(visible, compactCollapsed ? { ...opts, _inboxCompactSingle: true } : opts));
      } else {
        for (const e of visible) {
          out.push({
            type: 'row',
            id: e.conv.id,
            cascadeId: e.conv.id,
            isIndented: true,
            groupId: 'inbox',
          });
        }
      }
      if (bodyEntries.length > visible.length) {
        out.push({
          type: 'show-more',
          id: 'show-more-agy-page:inbox:list',
          groupId: 'agy-page:inbox:list',
          isIndented: false,
          label: `${t.showMore || 'Show more'} (${bodyEntries.length - visible.length})`,
          _agyIndentPx: 0,
        });
      }
      if (compactCollapsed) {
        out.push({
          type: 'show-more',
          id: 'show-more-agy-inbox-compact:expand',
          groupId: 'agy-inbox-compact:expand',
          isIndented: false,
          label: (t.inboxCompactExpand || '▸ 展开其余 {n} 条').replace('{n}', String(inboxEntries.length - 1)),
          _agyIndentPx: 0,
        });
      } else if (compactEligible) {
        out.push({
          type: 'show-more',
          id: 'show-more-agy-inbox-compact:collapse',
          groupId: 'agy-inbox-compact:collapse',
          isIndented: false,
          label: t.inboxCompactCollapse || '▾ 收起，仅保留最新 1 条',
          _agyIndentPx: 0,
        });
      }
    }

    return out;
  }

  function buildStatusRequirementItems(convs, prefixPath, depth, opts) {
    const { t, isHistory } = opts;
    const sortBy = opts.sortBy || 'last_updated';
    const { clusters, standaloneRows } = buildReqClusters(convs, sortBy, opts.topicPinnedIds);

    const buckets = {
      blocked: { key: 'blocked', nativeId: 'status-blocked', label: t.statusBlocked, iconName: 'error', entries: [], rawCount: 0 },
      in_progress: { key: 'in_progress', nativeId: 'status-in-progress', label: t.statusInProgress, iconName: 'schedule', entries: [], rawCount: 0 },
      idle: { key: 'idle', nativeId: 'status-idle', label: t.statusIdle, iconName: 'check_circle', entries: [], rawCount: 0 },
    };

    for (const c of standaloneRows) {
      const sg = getStatusGroup(c);
      const b = buckets[sg] || buckets.idle;
      const ts = getSortTimestampMs(c, sortBy);
      b.rawCount += 1;
      b.entries.push({
        kind: 'single',
        conv: c,
        isUnread: Boolean(c.isUnread),
        latestMs: ts,
        latestActiveMs: ts,
      });
    }

    for (const g of clusters) {
      const b = buckets[g.highestStatus] || buckets.idle;
      // boundary: 顶栏状态桶只数真正活跃的成员，空闲留组会话留在组头微标与 idle 桶
      b.rawCount += g.highestStatus === 'blocked'
        ? g.blockedCount
        : (g.highestStatus === 'in_progress' ? g.runningCount : g.items.length);
      b.entries.push(g);
    }

    const sortTopicsFirst = (a, b, cmp) => {
      const ag = a.kind === 'group' ? 0 : 1;
      const bg = b.kind === 'group' ? 0 : 1;
      if (ag !== bg) return ag - bg;
      return cmp(a, b);
    };
    for (const bKey of ['blocked', 'in_progress']) {
      buckets[bKey].entries.sort((a, b) => sortTopicsFirst(a, b, (x, y) => (y.latestActiveMs || 0) - (x.latestActiveMs || 0)));
      buckets[bKey].entries = orderByPinnedTopics(buckets[bKey].entries, opts.pinnedTopics);
    }
    buckets.idle.entries.sort((a, b) => sortTopicsFirst(a, b, (x, y) => {
      if (Boolean(x.isUnread) !== Boolean(y.isUnread)) return x.isUnread ? -1 : 1;
      return (y.latestMs || 0) - (x.latestMs || 0);
    }));
    buckets.idle.entries = orderByPinnedTopics(buckets.idle.entries, opts.pinnedTopics);

    const out = [];
    const inboxInsert = depth === 0 && Array.isArray(opts._inboxItemsBeforeIdle) && opts._inboxItemsBeforeIdle.length > 0
      ? opts._inboxItemsBeforeIdle
      : null;
    for (const bKey of ['blocked', 'in_progress', 'idle']) {
      if (bKey === 'idle' && inboxInsert) out.push(...inboxInsert);
      const bucket = buckets[bKey];
      if (!bucket.entries.length) continue;

      const statusPathKey = prefixPath ? `${prefixPath}/status:${bKey}` : `status:${bKey}`;
      const bucketConvs = bucket.entries.flatMap(e => (e.kind === 'single' ? [e.conv] : e.items));
      const { toggleKey: statusToggleKey, isCollapsed: isStatusCollapsed } = resolveSectionCollapse(bucketConvs, statusPathKey, opts);
      const unreadIds = collectUnreadIds(bucketConvs);

      out.push({
        type: 'header',
        id: depth === 0 ? `header-${bucket.nativeId}` : `header-agy:${statusPathKey}`,
        label: bucket.label,
        count: bucket.rawCount,
        isCollapsed: isStatusCollapsed,
        _agyKind: 'top-header',
        _agyIconName: bucket.iconName,
        _agyDepth: depth,
        _agyToggleKey: statusToggleKey,
        _agyStatusKey: bKey,
        ...(bKey !== 'idle' && dueReminderProps(bucketConvs, opts)),
        _agyUnread: bKey === 'idle' ? unreadIds.length : 0,
        _agyUnreadIds: unreadIds,
      });

      if (isStatusCollapsed) continue;

      let visible = bKey === 'idle' && !isHistory
        ? sliceWithReveal(bucket.entries, 40, statusPathKey, e => (e.kind === 'single' ? opts?._revealMatchFn?.(e.conv) : e.items.some(opts?._revealMatchFn || (() => false))), opts)
        : bucket.entries;
      if (bucket.entries.length > visible.length && opts.activeChatId) {
        const hasActive = visible.some(e => e.kind === 'single' ? e.conv.id === opts.activeChatId : e.items.some(it => it.id === opts.activeChatId));
        if (!hasActive) {
          const activeEntry = bucket.entries.find(e => e.kind === 'single' ? e.conv.id === opts.activeChatId : e.items.some(it => it.id === opts.activeChatId));
          if (activeEntry) visible = [...visible, activeEntry];
        }
      }
      const singleGroupId = depth > 0 ? `agy-nested-d${Math.min(depth, 3)}:${statusPathKey}` : bucket.nativeId;
      const singleConvs = visible.filter(e => e.kind === 'single').map(e => e.conv);
      const singleTotal = singleConvs.length;
      const hasGroupsInVisible = visible.some(e => e.kind === 'group');
      let singleIdx = 0;
      let ungroupedCollapsed = false;

      for (const entry of visible) {
        if (entry.kind === 'single') {
          if (singleIdx === 0 && hasGroupsInVisible) {
            const ungroupedHeader = makeUngroupedHeader(singleConvs, statusPathKey, depth + 1, opts);
            out.push(ungroupedHeader);
            ungroupedCollapsed = ungroupedHeader.isCollapsed;
          }
          if (ungroupedCollapsed) {
            singleIdx += 1;
            continue;
          }
          out.push({
            type: 'row',
            id: entry.conv.id,
            cascadeId: entry.conv.id,
            isIndented: true,
            groupId: markNestedGroupPos(singleGroupId, singleIdx++, singleTotal),
          });
        } else {
          const gPathKey = `${statusPathKey}/req:${entry.reqKey}`;
          emitClusterGroupItems(out, entry, gPathKey, depth + 1, bKey, opts);
        }
      }

      if (bucket.entries.length > visible.length) {
        const remaining = bucket.entries.length - visible.length;
        out.push({
          type: 'show-more',
          id: `show-more-agy-page:${statusPathKey}`,
          groupId: `agy-page:${statusPathKey}`,
          isIndented: depth > 0,
          label: `${t.showMore} (${remaining})`,
          _agyIndentPx: depth > 0 ? depth * 14 : 0,
        });
      }
    }

    return out;
  }

  function buildRequirementOnlyItems(convs, prefixPath, depth, opts) {
    const { t } = opts;
    const sortBy = opts.sortBy || 'last_updated';
    const { clusters, standaloneRows } = buildReqClusters(convs, sortBy, opts.topicPinnedIds);
    const sortedClusters = orderByPinnedTopics(sortReqClusters(clusters), opts.pinnedTopics);

    const pageKey = prefixPath || 'root:requirement';
    const visible = sliceWithReveal(sortedClusters, 40, pageKey, c => c.items.some(opts?._revealMatchFn || (() => false)), opts);

    const out = [];
    for (const cluster of visible) {
      const gPathKey = prefixPath ? `${prefixPath}/req:${cluster.reqKey}` : `req:${cluster.reqKey}`;
      emitClusterGroupItems(out, cluster, gPathKey, depth, cluster.highestStatus, opts);
    }

    if (sortedClusters.length > visible.length) {
      out.push(makePageShowMore(pageKey, sortedClusters.length - visible.length, depth, t));
    }

    if (standaloneRows.length > 0) {
      const { inboxPathKey, isCollapsed: isInboxCollapsed, activeCount, header } = makeStandaloneHeader(
        standaloneRows,
        prefixPath,
        depth,
        opts,
      );
      out.push(header);
      if (!isInboxCollapsed) {
        const sortedStandalone = [...standaloneRows].sort((a, b) => {
          if (isActiveConv(a) !== isActiveConv(b)) return isActiveConv(a) ? -1 : 1;
          if (Boolean(a.isUnread) !== Boolean(b.isUnread)) return a.isUnread ? -1 : 1;
          return getSortTimestampMs(b, sortBy) - getSortTimestampMs(a, sortBy);
        });
        if (!opts.isHistory && activeCount > 0) {
          appendClusterRows(out, sortedStandalone, inboxPathKey, depth, opts, true);
        } else {
          const visStandalone = sliceWithReveal(sortedStandalone, 40, inboxPathKey, opts?._revealMatchFn, opts);
          const childGroupId = `agy-nested-d${Math.min(Math.max(depth, 1), 3)}:${inboxPathKey}`;
          const nestedTotal = visStandalone.length;
          visStandalone.forEach((c, idx) => {
            out.push({
              type: 'row',
              id: c.id,
              cascadeId: c.id,
              isIndented: true,
              groupId: markNestedGroupPos(childGroupId, idx, nestedTotal),
            });
          });
          if (sortedStandalone.length > visStandalone.length) {
            out.push(makePageShowMore(inboxPathKey, sortedStandalone.length - visStandalone.length, depth, t, true));
          }
        }
      }
    }

    return out;
  }

  function partitionByDimension(items, dim, t, sortBy = 'last_updated', topicLeaders) {
    if (dim === 'status') {
      const buckets = {
        blocked: { key: 'status:blocked', nativeId: 'status-blocked', label: t.statusBlocked, iconName: 'error', items: [], isFallback: false },
        in_progress: { key: 'status:in_progress', nativeId: 'status-in-progress', label: t.statusInProgress, iconName: 'schedule', items: [], isFallback: false },
        idle: { key: 'status:idle', nativeId: 'status-idle', label: t.statusIdle, iconName: 'check_circle', items: [], isFallback: true },
      };
      for (const c of items) {
        const sg = getStatusGroup(c);
        (buckets[sg] || buckets.idle).items.push(c);
      }
      return [buckets.blocked, buckets.in_progress, buckets.idle].filter(b => b.items.length > 0);
    }

    if (dim === 'location') {
      const buckets = {
        local: { key: 'loc:local', nativeId: 'loc-local', label: t.envLocal, iconName: 'computer', items: [], isFallback: false },
        cloud: { key: 'loc:cloud', nativeId: 'loc-cloud', label: t.envCloud, iconName: 'cloud', items: [], isFallback: false },
      };
      for (const c of items) {
        const leader = topicLeaders?.get(c.reqKey) || c;
        (leader.envKind === 'cloud' ? buckets.cloud : buckets.local).items.push(c);
      }
      return [buckets.local, buckets.cloud].filter(b => b.items.length > 0);
    }

    const map = new Map();
    for (const c of items) {
      const leader = topicLeaders?.get(c.reqKey) || c;
      let rawKey;
      let label;
      let iconName;
      let isFallback = false;

      if (dim === 'topic') {
        rawKey = `req:${c.reqKey || 'INBOX'}`;
        isFallback = (c.reqKind || 'inbox') === 'inbox';
        label = isFallback ? (t.topicStandalone || t.standalone) : (c.reqLabel || c.reqKey);
        iconName = isFallback ? 'folder' : 'sell';
      } else if (dim === 'project') {
        isFallback = Boolean(leader.isUnassigned);
        rawKey = `proj:${isFallback ? '__unassigned__' : leader.projectKey}`;
        label = isFallback ? t.standalone : (leader.projectName || leader.projectKey);
        iconName = 'folder';
      } else {
        const repo = leader.repoName || '';
        isFallback = !repo;
        rawKey = `repo:${repo || '__standalone__'}`;
        label = isFallback ? t.standalone : repo;
        iconName = isFallback ? 'folder' : 'account_tree';
      }

      if (!map.has(rawKey)) {
        map.set(rawKey, {
          key: rawKey,
          label,
          iconName,
          isFallback,
          items: [],
          activeCount: 0,
          latestMs: 0,
        });
      }
      const g = map.get(rawKey);
      g.items.push(c);
      if (isActiveConv(c)) g.activeCount += 1;
      const ts = getSortTimestampMs(c, sortBy);
      if (ts > g.latestMs) g.latestMs = ts;
    }

    const named = [];
    let fallback = null;
    for (const g of map.values()) {
      if (!g.items.length) continue;
      if (g.isFallback) fallback = g;
      else named.push(g);
    }
    named.sort((a, b) => {
      if ((a.activeCount > 0) !== (b.activeCount > 0)) return b.activeCount - a.activeCount;
      return b.latestMs - a.latestMs;
    });
    if (fallback) named.push(fallback);
    return named;
  }

  function buildNestedTree(items, dims, depth, pathPrefix, t, sortBy = 'last_updated') {
    if (depth >= dims.length) return [];
    const buckets = partitionByDimension(items, dims[depth], t, sortBy);
    return buckets.map(b => {
      const pathKey = pathPrefix ? `${pathPrefix}/${b.key}` : b.key;
      const children = depth + 1 < dims.length
        ? buildNestedTree(b.items, dims, depth + 1, pathKey, t, sortBy)
        : null;
      return {
        ...b,
        pathKey,
        depth,
        children,
      };
    });
  }

  function emitGenericDims(convs, dims, prefixPath, depth, opts) {
    const { t } = opts;
    const sortBy = opts.sortBy || 'last_updated';
    if (dims.length === 0) {
      const sorted = [...convs].sort((a, b) => {
        if (isActiveConv(a) !== isActiveConv(b)) return isActiveConv(a) ? -1 : 1;
        if (Boolean(a.isUnread) !== Boolean(b.isUnread)) return a.isUnread ? -1 : 1;
        return getSortTimestampMs(b, sortBy) - getSortTimestampMs(a, sortBy);
      });
      const key = prefixPath || 'root:none';
      const visible = sliceWithReveal(sorted, 60, key, opts?._revealMatchFn, opts);
      const nestedBase = depth > 0 ? `agy-nested-d${Math.min(depth, 3)}:${key}` : 'all';
      const nestedTotal = visible.length;
      const out = visible.map((c, idx) => ({
        type: 'row',
        id: c.id,
        cascadeId: c.id,
        isIndented: depth > 0,
        groupId: markNestedGroupPos(nestedBase, idx, nestedTotal),
      }));
      if (sorted.length > visible.length) {
        out.push({
          type: 'show-more',
          id: `show-more-agy-page:${key}`,
          groupId: `agy-page:${key}`,
          isIndented: depth > 0,
          label: `${t.showMore} (${sorted.length - visible.length})`,
          _agyIndentPx: depth > 0 ? depth * 14 : 0,
        });
      }
      return out;
    }

    const statusIdx = dims.indexOf('status');
    const reqIdx = dims.indexOf('topic');
    if (statusIdx >= 0 && reqIdx >= 0 && statusIdx < reqIdx) {
      const outerDims = dims.filter(d => d !== 'status' && d !== 'topic');
      if (outerDims.length === 0) {
        return buildStatusRequirementItems(convs, prefixPath, depth, opts);
      }
      const [headDim, ...tailOuter] = outerDims;
      const buckets = partitionByDimension(convs, headDim, t, sortBy, opts.topicLeaders);
      const out = [];
      for (const b of buckets) {
        const pathKey = prefixPath ? `${prefixPath}/${b.key}` : b.key;
        const toggleKey = `col:${pathKey}`;
        const isCollapsed = resolveHeaderCollapse(b.items, toggleKey, false, opts);
        const unreadIds = collectUnreadIds(b.items);
        out.push({
          type: 'header',
          id: `header-agy:${pathKey}`,
          label: b.label,
          count: b.items.length,
          isCollapsed,
          _agyKind: 'top-header',
          _agyIconName: b.iconName,
          _agyDepth: depth,
          _agyToggleKey: toggleKey,
          _agyUnread: unreadIds.length,
          _agyUnreadIds: unreadIds,
        });
        if (!isCollapsed) {
          out.push(...emitGenericDims(b.items, [...tailOuter, 'status', 'topic'], pathKey, depth + 1, opts));
        }
      }
      return out;
    }

    if (dims.length === 1 && dims[0] === 'topic') {
      return buildRequirementOnlyItems(convs, prefixPath, depth, opts);
    }

    const [headDim, ...restDims] = dims;
    if (headDim === 'topic') {
      const { clusters, standaloneRows } = buildReqClusters(convs, sortBy, opts.topicPinnedIds);
      const sortedClusters = orderByPinnedTopics(sortReqClusters(clusters), opts.pinnedTopics);
      const pageKey = prefixPath ? `${prefixPath}/req:groups` : 'root:requirement';
      const visible = sliceWithReveal(sortedClusters, 40, pageKey, c => c.items.some(opts?._revealMatchFn || (() => false)), opts);
      const out = [];
      for (const cluster of visible) {
        const gPathKey = prefixPath ? `${prefixPath}/req:${cluster.reqKey}` : `req:${cluster.reqKey}`;
        const defaultCollapsed = cluster.highestStatus === 'idle';
        const toggleKey = defaultCollapsed ? `exp:${gPathKey}` : `col:${gPathKey}`;
        const isCollapsed = resolveTopicCollapse(cluster, toggleKey, defaultCollapsed, opts);
        out.push(makeReqClusterHeader(cluster, gPathKey, depth, isCollapsed, toggleKey));
        if (!isCollapsed) {
          out.push(...emitGenericDims(cluster.items, restDims, gPathKey, depth + 1, opts));
        }
      }
      if (sortedClusters.length > visible.length) {
        out.push(makePageShowMore(pageKey, sortedClusters.length - visible.length, depth, t));
      }
      if (standaloneRows.length > 0) {
        const { inboxPathKey, isCollapsed: isInboxCollapsed, header } = makeStandaloneHeader(
          standaloneRows,
          prefixPath,
          depth,
          opts,
        );
        out.push(header);
        if (!isInboxCollapsed) {
          out.push(...emitGenericDims(standaloneRows, restDims, inboxPathKey, depth + 1, opts));
        }
      }
      return out;
    }

    const buckets = partitionByDimension(convs, headDim, t, sortBy, reqIdx > 0 ? opts.topicLeaders : undefined);
    const out = [];
    const inboxInsert = depth === 0 && headDim === 'status' && Array.isArray(opts._inboxItemsBeforeIdle) && opts._inboxItemsBeforeIdle.length > 0
      ? opts._inboxItemsBeforeIdle
      : null;
    let inboxSpliced = false;
    for (const b of buckets) {
      if (inboxInsert && b.key === 'status:idle') {
        out.push(...inboxInsert);
        inboxSpliced = true;
      }
      const pathKey = prefixPath ? `${prefixPath}/${b.key}` : b.key;
      const { toggleKey, isCollapsed } = resolveSectionCollapse(b.items, pathKey, opts);
      const unreadIds = collectUnreadIds(b.items);
      out.push({
        type: 'header',
        id: depth === 0 && b.nativeId ? `header-${b.nativeId}` : `header-agy:${pathKey}`,
        label: b.label,
        count: b.items.length,
        isCollapsed,
        _agyKind: 'top-header',
        _agyIconName: b.iconName,
        _agyDepth: depth,
        _agyToggleKey: toggleKey,
        _agyUnread: headDim === 'status' ? (b.key === 'status:idle' ? unreadIds.length : 0) : unreadIds.length,
        _agyUnreadIds: unreadIds,
      });
      if (isCollapsed) continue;
      if (restDims.length > 0) {
        out.push(...emitGenericDims(b.items, restDims, pathKey, depth + 1, { ...opts, _inboxItemsBeforeIdle: null }));
      } else {
        const activeSection = headDim === 'status' && b.key !== 'status:idle';
        const sorted = [...b.items].sort((a, b2) => {
          if (!activeSection && Boolean(a.isUnread) !== Boolean(b2.isUnread)) return a.isUnread ? -1 : 1;
          return getSortTimestampMs(b2, sortBy) - getSortTimestampMs(a, sortBy);
        });
        const baseLimit = !opts.isHistory && (b.isFallback || sorted.length > 40) ? 40 : sorted.length;
        const visible = sliceWithReveal(sorted, baseLimit, pathKey, opts?._revealMatchFn, opts);
        const childGroupId = depth > 0 ? `agy-nested-d${Math.min(depth, 3)}:${pathKey}` : (b.nativeId || `agy:${pathKey}`);
        const nestedTotal = visible.length;
        visible.forEach((c, idx) => {
          out.push({
            type: 'row',
            id: c.id,
            cascadeId: c.id,
            isIndented: true,
            groupId: markNestedGroupPos(childGroupId, idx, nestedTotal),
          });
        });
        if (sorted.length > visible.length) {
          out.push({
            type: 'show-more',
            id: `show-more-agy-page:${pathKey}`,
            groupId: `agy-page:${pathKey}`,
            isIndented: depth > 0,
            label: `${t.showMore} (${sorted.length - visible.length})`,
            _agyIndentPx: depth > 0 ? depth * 14 : 0,
          });
        }
      }
    }
    if (inboxInsert && !inboxSpliced) {
      out.push(...inboxInsert);
    }
    return out;
  }

  function buildPinnedTopicsItems(pinnedClusters, sharedOpts) {
    const { t } = sharedOpts;
    const allConvs = [];
    for (const cluster of pinnedClusters) allConvs.push(...cluster.items);
    const toggleKey = 'col:pinned-topics';
    const isCollapsed = resolveHeaderCollapse(allConvs, toggleKey, false, sharedOpts);
    const unreadIds = collectUnreadIds(allConvs);
    const out = [{
      type: 'header',
      id: 'header-agy:pinned-topics',
      label: t.pinnedTopicsTitle || '置顶话题',
      count: pinnedClusters.length,
      isCollapsed,
      _agyKind: 'top-header',
      _agyIconName: 'push_pin',
      ...dueReminderProps(allConvs, sharedOpts),
      _agyBlocked: pinnedClusters.reduce((n, cluster) => n + cluster.blockedCount, 0),
      _agyRunning: pinnedClusters.reduce((n, cluster) => n + cluster.runningCount, 0),
      _agyDepth: 0,
      _agyToggleKey: toggleKey,
      _agyUnread: unreadIds.length,
      _agyUnreadIds: unreadIds,
    }];
    if (isCollapsed) return out;
    for (const cluster of pinnedClusters) {
      emitClusterGroupItems(out, cluster, `pinned-topics/req:${cluster.reqKey}`, 1, cluster.highestStatus, sharedOpts);
    }
    return out;
  }

  function buildLaterItems(later, opts) {
    if (!later.length) return [];
    const toggleKey = 'exp:reminders';
    const isCollapsed = resolveHeaderCollapse(later, toggleKey, true, opts);
    const items = [{
      type: 'header', id: 'header-agy:reminders', label: opts.t.remindLater || 'Remind later',
      count: later.length, isCollapsed, _agyKind: 'top-header', _agyDepth: 0,
      _agyIconName: 'schedule', _agyToggleKey: toggleKey,
    }];
    if (!isCollapsed) {
      const time = c => opts.inboxMetaById.get(c.id).anchorMs;
      for (const c of later.sort((a, b) => time(a) - time(b))) {
        items.push({ type: 'row', id: c.id, cascadeId: c.id, isIndented: true, groupId: 'agy-reminders' });
      }
    }
    return items;
  }

  function buildVirtualItemsForDims(convs, dims, opts = {}) {
    const t = opts.t || {
      statusBlocked: 'Blocked',
      statusInProgress: 'In Progress',
      statusIdle: 'Idle',
      inboxTitle: 'Inbox',
      envLocal: 'This Computer',
      envCloud: 'Remote',
      standalone: 'Standalone',
      showMore: 'Show more',
      expandReadIdle: '另 {n} 条 ▸',
      collapseReadIdle: '收起 ⌄',
      collapseTopic: '收纳',
      ungroupedTitle: '未分组',
      expandInboxRead: '另 {n} 条 ▸',
      collapseInboxRead: '收起 ⌄',
      expandInboxReadTopics: '+{n} 个已读话题',
      collapseInboxReadTopics: '收起其余话题',
      inboxCompactExpand: '▸ 展开其余 {n} 条',
      inboxCompactCollapse: '▾ 收起，仅保留最新 1 条',
      pinnedTopicsTitle: '置顶话题',
    };
    const allScoped = assignRequirements(convs || [], {
      topicOverrides: opts.topicOverrides,
      explicitTopicsOnly: opts.explicitTopicsOnly === true,
    });
    if (opts.outScopedById instanceof Map) {
      for (const c of allScoped) opts.outScopedById.set(c.id, c);
    }
    const collapsedSet = opts.collapsedSet instanceof Set ? opts.collapsedSet : new Set(opts.collapsedKeys || []);
    const expandedReadIdleGroups = new Set(Array.from(opts.expandedReadIdleGroups || opts.expandedReadIdleKeys || [], topicFoldKey));
    const expandedLimits = opts.expandedLimits || {};
    const activeChatId = opts.activeChatId || null;
    const isHistory = Boolean(opts.isHistory);
    const sortBy = opts.sortBy || 'last_updated';
    const dimList = normalizeDims(dims);

    const isPureTopicsView = dimList.length === 1 && dimList[0] === 'topic';
    const inboxPrefs = opts.inbox && opts.inbox.enabled !== false && !isHistory && !isPureTopicsView ? opts.inbox : null;
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const later = [];
    const scoped = inboxPrefs?.reminders ? allScoped.filter(c => {
      if (isActiveConv(c) || !(inboxPrefs.reminders[c.id] > nowMs)) return true;
      later.push(c);
      return false;
    }) : allScoped;

    const stickyTopics = dimList.includes('topic') && !isHistory;
    const topicPinnedIds = Array.isArray(opts.topicPinnedIds) ? opts.topicPinnedIds : [];
    const topicGroups = [];
    const topicHeldById = new Map();
    const groupCtxById = new Map();
    let stickyClusters = [];
    if (stickyTopics) {
      const { clusters } = buildReqClusters(scoped, sortBy, topicPinnedIds);
      stickyClusters = clusters;
      for (const cluster of stickyClusters) {
        const allIdle = cluster.highestStatus === 'idle';
        topicGroups.push({ topicKey: cluster.reqKey, allIdle, cluster });
        for (const id of cluster.heldDoneIds) {
          topicHeldById.set(id, cluster.reqKey);
          groupCtxById.set(id, { heldDone: true });
        }
      }
    }
    if (opts.outTopicHeldById instanceof Map) {
      for (const [id, topicKey] of topicHeldById.entries()) opts.outTopicHeldById.set(id, topicKey);
    }
    if (Array.isArray(opts.outTopicGroups)) {
      opts.outTopicGroups.push(...topicGroups);
    }

    const sharedOpts = {
      collapsedSet,
      expandedReadIdleGroups,
      expandedLimits,
      activeChatId,
      isHistory,
      sortBy,
      t,
      collapseHistory: opts.collapseHistory === true && !isHistory,
      groupInboxByTopic: dimList.includes('topic'),
      topicLeaders: stickyTopics && dimList.some(dim => dim !== 'topic' && dim !== 'status')
        ? new Map(stickyClusters.map(group => [group.reqKey, group.items[0]]))
        : undefined,
      renamingToggleKey: opts.renamingToggleKey,
      compactSingleLine: inboxPrefs?.compactSingleLine === true,
      pinnedTopics: Array.isArray(opts.pinnedTopics) ? opts.pinnedTopics : [],
      topicPinnedIds,
      inboxCompactLatest: opts.inboxCompactLatest === true || (Boolean(inboxPrefs) && inboxPrefs.inboxCompactLatest === true),
      inboxCompactExpanded: opts.inboxCompactExpanded === true,
      _revealMatchFn: opts._revealMatchFn,
      _revealOut: opts._revealOut,
    };
    let pinnedClusters = [];
    let sectionConvs = scoped;
    const pinnedKeys = sharedOpts.pinnedTopics.filter(Boolean);
    if (pinnedKeys.length > 0 && stickyTopics && !isPureTopicsView) {
      const pinnedSet = new Set(pinnedKeys.map(String));
      pinnedClusters = orderByPinnedTopics(
        stickyClusters.filter(c => pinnedSet.has(String(c.reqKey))),
        pinnedSet,
      );
      if (pinnedClusters.length > 0) {
        const pinnedIds = new Set();
        for (const cluster of pinnedClusters) {
          for (const it of cluster.items) pinnedIds.add(it.id);
        }
        sectionConvs = scoped.filter(c => !pinnedIds.has(c.id));
      }
    }
    if (!inboxPrefs) {
      const pinnedItems = pinnedClusters.length > 0 ? buildPinnedTopicsItems(pinnedClusters, sharedOpts) : [];
      return [...pinnedItems, ...emitGenericDims(sectionConvs, dimList, '', 0, sharedOpts)];
    }

    const { inboxEntries, remainingConvs, metaById } = partitionInboxBuckets(sectionConvs, inboxPrefs, nowMs, groupCtxById);
    for (const c of later) metaById.set(c.id, classifyInboxConversation(c, inboxPrefs, nowMs));
    for (const cluster of pinnedClusters) {
      for (const c of cluster.items) {
        if (!metaById.has(c.id)) {
          metaById.set(c.id, classifyInboxConversation(c, inboxPrefs, nowMs, groupCtxById.get(c.id) || null));
        }
      }
    }
    if (opts.outMetaById instanceof Map) {
      for (const [k, v] of metaById.entries()) opts.outMetaById.set(k, v);
    }

    // Inbox owns the whole topic for display, but only pending members contribute to inbox actions and counts.
    const inboxKeys = new Set(inboxEntries.filter(isInboxClusterEntry).map(e => e.conv.reqKey));
    const mixedTopics = new Map();
    for (const cluster of stickyClusters) {
      if (inboxKeys.has(cluster.reqKey) && cluster.items.some(c => metaById.get(c.id).bucket === 'idle')) {
        mixedTopics.set(cluster.reqKey, cluster);
      }
    }
    const otherConvs = mixedTopics.size ? remainingConvs.filter(c => !mixedTopics.has(c.reqKey)) : remainingConvs;
    const optsWithMeta = { ...sharedOpts, inboxMetaById: metaById, mixedTopics };
    const pinnedItems = pinnedClusters.length > 0 ? buildPinnedTopicsItems(pinnedClusters, optsWithMeta) : [];
    const inboxItems = buildInboxSectionItems(inboxEntries, optsWithMeta);
    inboxItems.push(...buildLaterItems(later, optsWithMeta));

    if (dimList[0] === 'status' && (!stickyTopics || dimList.length === 2)) {
      return [
        ...pinnedItems,
        ...emitGenericDims(otherConvs, dimList, '', 0, {
          ...optsWithMeta,
          _inboxItemsBeforeIdle: inboxItems,
        }),
      ];
    }

    return [
      ...pinnedItems,
      ...inboxItems,
      ...emitGenericDims(otherConvs, dimList, '', 0, optsWithMeta),
    ];
  }

  function resolveRevealPlan(convs, dims, targetId, opts = {}) {
    if (!targetId) return { found: false, reason: 'no-target' };
    const revealOut = { toggleOps: [], limitPatches: {}, readIdleKeys: [] };
    const items = buildVirtualItemsForDims(convs, dims, {
      ...opts,
      collapsedSet: new Set(opts.collapsedSet instanceof Set ? opts.collapsedSet : (opts.collapsedKeys || [])),
      expandedReadIdleGroups: new Set(opts.expandedReadIdleGroups instanceof Set ? opts.expandedReadIdleGroups : (opts.expandedReadIdleKeys || [])),
      expandedLimits: { ...(opts.expandedLimits || {}) },
      _revealMatchFn: c => c?.id === targetId,
      _revealOut: revealOut,
    });
    const virtualIndex = items.findIndex(it => it?.type === 'row' && (it.cascadeId === targetId || it.id === targetId));
    if (virtualIndex < 0) {
      return { found: false, reason: 'not-in-list', inboxCompactExpand: revealOut.inboxCompactExpand === true, items };
    }
    const trail = [];
    let minDepth = Infinity;
    for (let i = virtualIndex - 1; i >= 0; i -= 1) {
      const it = items[i];
      if (it?.type === 'header') {
        const d = Number.isFinite(it._agyDepth) ? it._agyDepth : 0;
        if (d < minDepth) {
          trail.unshift(it.label);
          minDepth = d;
          if (d === 0) break;
        }
      }
    }
    return {
      found: true,
      virtualIndex,
      trail,
      toggleOps: revealOut.toggleOps,
      limitPatches: revealOut.limitPatches,
      readIdleKeys: revealOut.readIdleKeys,
      inboxCompactExpand: revealOut.inboxCompactExpand === true,
      items,
    };
  }

  const NATIVE_DIMS = ['project', 'repo', 'location', 'status'];

  // A stored empty array is what an older build left on disk when the last dimension was unticked;
  // it has to mean "follow the native menu", exactly like an absent value, or the row label, the
  // checkmarks and the rendered list disagree and nothing can be clicked back out of it.
  function getStoredDims(prefs) {
    if (!Array.isArray(prefs?.groupByDimensions)) return null;
    const dims = normalizeDims(prefs.groupByDimensions);
    return dims.length ? dims : null;
  }

  function getEffectiveDimsFromState(prefs, detectedNativeDim) {
    const stored = getStoredDims(prefs);
    if (stored) return stored;
    const nativeDim = normalizeDimKey(detectedNativeDim);
    if (nativeDim && nativeDim !== 'none' && NATIVE_DIMS.includes(nativeDim)) {
      return [nativeDim];
    }
    return [];
  }

  function shouldUseCustomGrouping({ prefs, detectedNativeDim }) {
    const dims = getEffectiveDimsFromState(prefs, detectedNativeDim);
    if (dims.length === 0) return false;
    if (dims.length === 1 && dims[0] !== 'topic') {
      if (dims[0] === 'status' && getStoredDims(prefs) && prefs?.inboxEnabled !== false) {
        return true;
      }
      return Boolean(detectedNativeDim && dims[0] !== detectedNativeDim);
    }
    return true;
  }

  function estimateItemTopPx(items, targetIdx, rawProps = null) {
    const rowHeight = rawProps?.subtitleContext?.setting === 'on' ? 49 : 33;
    let top = 0;
    const end = Math.min(targetIdx, (items || []).length);
    for (let i = 0; i < end; i += 1) {
      const it = items[i];
      const type = it?.type;
      if (type === 'section-header') top += 24;
      else if (type === 'header') top += 37;
      else if (type === 'show-more' || type === 'empty-placeholder') top += 32;
      else if (type === 'sidebar-agent') top += 33;
      else if (type === 'spacer') top += Number(it?.height) || 16;
      else top += rowHeight;
    }
    return top;
  }

  function isPrefixSectionItem(it) {
    if (!it || typeof it !== 'object') return false;
    if (it.type === 'sidebar-agent' || it.type === 'empty-placeholder' || it.type === 'spacer') return true;
    const cid = String(it.collapseId || '');
    const id = String(it.id || '');
    const gid = String(it.groupId || '');
    if (it.type === 'section-header') {
      return cid === 'section-coordinator' || cid === 'pinned' || cid === 'section-pinned'
        || cid.startsWith('convgroup:') || id.startsWith('header-convgroup:');
    }
    if (it.type === 'header') {
      return Boolean(it.folderId) || gid === 'pinned' || gid.startsWith('convgroup:');
    }
    if (it.type === 'row') {
      return gid === 'section-coordinator' || gid === 'pinned' || gid.startsWith('convgroup:');
    }
    return false;
  }

  function splitPrefixAndMainItems(items, isHistory = false) {
    const list = Array.isArray(items) ? items : [];
    if (isHistory) {
      return { prefixItems: [], mainHdr: null, postMainItems: list };
    }
    const mainIdx = list.findIndex(
      it => it?.type === 'section-header' && (it.id === 'main-section-header' || it.collapseId === 'main-section-header'),
    );
    if (mainIdx >= 0) {
      return {
        prefixItems: list.slice(0, mainIdx + 1),
        mainHdr: list[mainIdx],
        postMainItems: list.slice(mainIdx + 1),
      };
    }
    let prefixEnd = 0;
    while (prefixEnd < list.length && isPrefixSectionItem(list[prefixEnd])) {
      prefixEnd += 1;
    }
    return {
      prefixItems: list.slice(0, prefixEnd),
      mainHdr: null,
      postMainItems: list.slice(prefixEnd),
    };
  }

  function normalizeActiveFilters(filterBy, customFilters) {
    const out = new Set();
    const pushVal = val => {
      if (typeof val !== 'string') return;
      const trimmed = val.trim();
      if (!trimmed || trimmed === 'all' || trimmed === 'none') return;
      out.add(trimmed);
    };
    if (typeof filterBy === 'string') {
      pushVal(filterBy);
    } else if (filterBy instanceof Set || Array.isArray(filterBy)) {
      for (const item of filterBy) pushVal(item);
    } else if (filterBy && typeof filterBy === 'object') {
      for (const [k, v] of Object.entries(filterBy)) {
        if (v === true) pushVal(k);
        else if (typeof v === 'string') pushVal(v);
        else if (Array.isArray(v) || v instanceof Set) {
          for (const item of v) pushVal(item);
        }
      }
    }
    if (Array.isArray(customFilters)) {
      for (const cf of customFilters) {
        if (cf && typeof cf === 'object' && (cf.enabled === true || cf.active === true || cf.checked === true) && cf.id) {
          pushVal(cf.id);
        }
      }
    }
    return [...out];
  }

  function findPropsWithSettings(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 4) return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const found = findPropsWithSettings(child, depth + 1);
        if (found) return found;
      }
      return null;
    }
    const props = node.props;
    if (props && typeof props === 'object') {
      if (
        typeof props.sortBy === 'string'
        || typeof props.groupBy === 'string'
        || props.filterBy !== undefined
      ) {
        return props;
      }
      if (props.children !== undefined) {
        const found = findPropsWithSettings(props.children, depth + 1);
        if (found) return found;
      }
    }
    return null;
  }

  function extractNativeSidebarSettings(rawProps, mainHdr) {
    const hdrProps = findPropsWithSettings(mainHdr?.headerActions);
    const groupBy = rawProps?.subtitleContext?.groupBy || hdrProps?.groupBy || null;
    const sortBy = typeof hdrProps?.sortBy === 'string' ? hdrProps.sortBy : 'last_updated';
    const activeFilters = normalizeActiveFilters(hdrProps?.filterBy, hdrProps?.customFilters);
    return {
      groupBy,
      sortBy,
      activeFilters,
      archivedOnly: Boolean(hdrProps?.archivedOnly),
    };
  }

  function matchesNativeFilter(conv, rawEntry, activeFilters, visibleRowIds, nowMs = Date.now()) {
    if (!Array.isArray(activeFilters) || activeFilters.length === 0) return true;
    if (visibleRowIds && visibleRowIds.has(conv.id)) return true;

    const envFilters = activeFilters.filter(f => f === 'env:local' || f === 'env:cloud');
    if (envFilters.length > 0) {
      const targetEnv = conv.envKind === 'cloud' ? 'env:cloud' : 'env:local';
      if (!envFilters.includes(targetEnv)) return false;
    }

    const meta = rawEntry?.summary?.trajectoryMetadata || {};
    const srcMeta = meta.sourceMetadata || {};
    const ann = rawEntry?.summary?.annotations || {};

    for (const f of activeFilters) {
      if (f === 'env:local' || f === 'env:cloud') continue;
      if (f === 'last_7_days') {
        const latestTs = Math.max(Number(conv.updatedAtMs || 0), Number(conv.userInputAtMs || 0));
        if (!(latestTs >= nowMs - 7 * 86400_000)) return false;
        continue;
      }
      if (f === 'scheduled') {
        const isSched = Boolean(meta.scheduled || meta.isScheduled || meta.automationId || ann.scheduled || conv.isScheduled);
        if (!isSched) return false;
        continue;
      }
      if (f === 'plugins') {
        const isPlug = Boolean(meta.pluginId || srcMeta.pluginId || ann.pluginId || conv.isPlugin);
        if (!isPlug) return false;
        continue;
      }
      return false;
    }
    return true;
  }

  function findAnnotationsContext(startFiber) {
    let f = startFiber;
    let hops = 0;
    while (f && hops < 45) {
      let dep = f.dependencies?.firstContext;
      while (dep) {
        if (typeof dep.memoizedValue?.updateConversationAnnotations === 'function') {
          return dep.memoizedValue;
        }
        dep = dep.next;
      }
      if (typeof f.memoizedProps?.value?.updateConversationAnnotations === 'function') {
        return f.memoizedProps.value;
      }
      if (typeof f.memoizedProps?.updateConversationAnnotations === 'function') {
        return f.memoizedProps;
      }
      f = f.return;
      hops += 1;
    }
    return null;
  }

  function markGroupConversationsAsRead(cascadeIds, { updateConversationAnnotations, localViewedMs, nowMs = Date.now() } = {}) {
    const uniqueIds = [...new Set((cascadeIds || []).filter(id => typeof id === 'string' && id))];
    if (!uniqueIds.length || typeof updateConversationAnnotations !== 'function') {
      return { ok: false, count: 0, undo: null };
    }
    const prevLocal = new Map();
    if (localViewedMs instanceof Map) {
      for (const id of uniqueIds) {
        prevLocal.set(id, localViewedMs.has(id) ? localViewedMs.get(id) : null);
        localViewedMs.set(id, nowMs);
      }
    }
    const ts = { seconds: Math.floor(nowMs / 1000), nanos: (nowMs % 1000) * 1e6 };
    updateConversationAnnotations(uniqueIds, { markedAsUnread: false, lastUserViewTime: ts }, true);
    const undo = () => {
      if (localViewedMs instanceof Map) {
        for (const [id, oldVal] of prevLocal.entries()) {
          if (oldVal === null) localViewedMs.delete(id);
          else localViewedMs.set(id, oldVal);
        }
      }
      updateConversationAnnotations(uniqueIds, { markedAsUnread: true }, true);
    };
    return { ok: true, count: uniqueIds.length, undo };
  }

  // 以下字面量须声明在 __unitTestOnly 早退之前，否则单测冷调渲染函数会踩 TDZ
  const ICON_PATHS = {
    bookmark: 'M240-120v-640q0-33 23.5-56.5T320-840h320q33 0 56.5 23.5T720-760v640L480-240 240-120Z',
    chevron: 'M517.85-480l-184-184L376-706.15L602.15-480L376-253.85L333.85-296l184-184Z',
    folder: 'M172.31-180Q142-180 121-201t-21-51.31V-707.69Q100-738 121-759t51.31-21H391.92l80,80H787.69Q818-700 839-679t21,51.31v375.38Q860-222 839-201t-51.31,21H172.31Zm0-60H787.69q5.39,0 8.85-3.46t3.46-8.85V-627.69q0-5.39-3.46-8.85T787.69-640H447.38l-80-80H172.31q-5.39,0-8.85,3.46T160-707.69v455.38q0,5.39 3.46,8.85t8.85,3.46Z',
    sell: 'M856-390 570-104q-12 12-27 18t-30 6q-15 0-30-6t-27-18L103-457q-11-11-17-25.5T80-513v-287q0-33 23.5-56.5T160-880h287q16 0 31 6.5t26 17.5l352 353q12 12 17.5 27t5.5 30q0 15-5.5 29.5T856-390ZM513-160l286-286-353-354H160v286l353 354ZM260-640q25 0 42.5-17.5T320-700q0-25-17.5-42.5T260-760q-25 0-42.5 17.5T200-700q0 25 17.5 42.5T260-640Z',
    error: 'M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Z',
    schedule: 'M480-80q-82 0-155-31.5t-127.5-86Q143-252 111.5-325T80-480q0-83 31.5-155.5t86-127Q252-817 325-848.5T480-880q83 0 155.5 31.5t127 86q54.5 54.5 86 127T880-480q0 82-31.5 155t-86 127.5q-54.5 54.5-127 86T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm88-152 56-56-104-104v-168h-80v200l128 128Z',
    check_circle: 'M424-296 706-578l-56-56-226 226-114-114-56 56 170 170Zm56 216q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Z',
    account_tree: 'M280-120q-33 0-56.5-23.5T200-200q0-23 12-41.5t32-28.5v-420q-20-10-32-28.5T200-760q0-33 23.5-56.5T280-840q33 0 56.5 23.5T360-760q0 23-12 41.5T316-690v210h244q17 0 28.5-11.5T600-520v-170q-20-10-32-28.5T556-760q0-33 23.5-56.5T636-840q33 0 56.5 23.5T716-760q0 23-12 41.5T672-690v170q0 50-35 85t-85 35H316v130q20 10 32 28.5T360-200q0 33-23.5 56.5T280-120Z',
    computer: 'M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-480H160v480Z',
    cloud: 'M260-160q-91 0-155.5-63T40-377q0-78 47-139t123-78q25-92 100-149t170-57q117 0 198.5 81.5T760-520q69 8 114.5 59.5T920-340q0 75-52.5 127.5T740-160H260Zm0-80h480q42 0 71-29t29-71q0-42-29-71t-71-29h-60v-80q0-83-58.5-141.5T480-720q-83 0-141.5 58.5T280-520h-20q-58 0-99 41t-41 99q0 58 41 99t99 41Z',
    inbox: 'M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-120H640q-30 38-71.5 59T480-240q-47 0-88.5-21T320-320H200v120Zm280-120q38 0 69-22t43-58h168v-360H200v360h168q12 36 43 58t69 22ZM200-200h560-560Z',
    check: 'M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z',
    done_all: 'M268-240 42-466l57-56 170 170 56 56-57 56Zm226 0L268-466l56-57 170 170 368-368 56 57-424 424Zm0-226-57-56 198-198 57 56-198 198Z',
    push_pin: 'M240-880h480v80h-60v260l100 110v80H520v220l-40 50-40-50v-220H200v-80l100-110v-260h-60ZM380-800v290l-72 80h344l-72-80v-290Z',
  };

  const TOPIC_HEADER_MENU_BTN_TESTID = 'agy-topic-header-menu-btn';

  let reactElemType = Symbol.for('react.element');

  // 行菜单 testid 与 ctx 诊断对象声明在 __unitTestOnly 早退之前：冷调依赖注入也躲不过它们的 TDZ
  const OVERLAY_MENU_ITEM_CLS = 'agy-overlay-item group w-full pr-2 pl-2 text-left text-compact cursor-pointer outline-none no-focus-ring transition-colors select-none flex items-center rounded-md py-1 gap-1.5 text-secondary-foreground justify-between';
  const CTX_NEW_TOPIC_TESTID = 'conversation-new-topic-menu-item';
  const CTX_MOVE_TOPIC_TESTID = 'conversation-move-topic-submenu';
  const CTX_PIN_IN_TOPIC_TESTID = 'conversation-pin-in-topic-menu-item';
  const CTX_REMOVE_TOPIC_TESTID = 'conversation-remove-topic-menu-item';
  const CTX_MOVE_MORE_TESTID = 'conversation-move-topic-more-menu-item';
  const MOVE_TOPIC_POPOVER_ID = 'agy-move-topic-popover';
  const ctxTargetState = { warned: false };
  const ctxDiag = { menusSeen: 0, passes: 0, nodes: 0, skippedNoTarget: 0, lastError: null, errorStep: null };

  // state 是纯字面量，声明在 __unitTestOnly 早退之前：单测冷调 DOM 接缝时它就是被测对象本身
  const state = {
    prefs: {
      language: 'zh-CN',
      groupByDimensions: null,
      collapsedGroupKeys: [],
      showArchived: false,
      inboxEnabled: true,
      inboxEnabledAtMs: 0,
      inboxAutoRetireHours: 24,
      attentionShortcut: 'Alt+Shift+J',
      inboxSettled: {},
      inboxFollowUp: {},
      inboxReminders: {},
      explicitTopicsOnly: true,
      topicOverrides: {},
      pinnedTopics: [],
      topicPinnedIds: [],
      groupIdleAtMs: {},
      inboxCompactLatest: false,
      compactSingleLine: true,
      mermaidRenderEnabled: true,
    },
    detectedNativeDim: 'status',
    tree: { projects: [], conversations: [], stats: { totalProjects: 0, totalConversations: 0, runningCount: 0 } },
    expandedLimits: {},
    expandedReadIdleGroups: new Set(),
    expandedInboxCompact: false,
    localViewedMs: new Map(),
    pendingViews: new Set(),
    inboxMetaById: new Map(),
    topicHeldById: new Map(),
    topicSummaries: new Map(),
    contextConvId: null,
    topicNaming: null,
    topicRenaming: null,
    namingBlurGraceUntilMs: 0,
    namingPrevGroupBy: null,
    pendingTopic: null,
    moveTopicsExpanded: false,
    scopedById: new Map(),
    convById: new Map(),
    nativeAnnotationsCtx: null,
    toastTimer: null,
    flashTimer: null,
    revealSeq: 0,
    reveal: null,
    refreshTick: 0,
    prefsSeq: 0,
    triggerRefresh: null,
    lastRawProps: null,
    lastPrefixItems: [],
    lastLiveConvs: [],
    attention: null,
    sidebarLayout: {},
    lastRenderedItems: [],
    lastNativeItems: [],
  };

  if (testEnv && testEnv.__unitTestOnly) {
    return {
      parseSessionTitle,
      extractRequirementDescriptor,
      resolveRequirementOverrideDescriptor,
      resolveGroupIdDescriptor,
      assignRequirements,
      partitionByDimension,
      buildNestedTree,
      classifyInboxConversation,
      partitionInboxBuckets,
      buildVirtualItemsForDims,
      buildInboxSectionItems,
      resolveRevealPlan,
      getEffectiveDimsFromState,
      normalizeDims,
      normalizeDimKey,
      readGroupByDimFromTestid,
      getOptionDimFromRadio,
      queryGroupByOption,
      collectGroupByTriggerWraps,
      getStoredDims,
      reconcileGroupIdleAtMs,
      buildReqClusters,
      buildTopicMenuItems,
      findConversationMenuItems,
      injectTopicActions,
      serializeNativeMenu,
      normalizeNativeAccelerator,
      shouldIgnoreTopicNamingBlur,
      TOPIC_NAMING_BLUR_GRACE_MS,
      NATIVE_MENU_MAX_TOPICS,
      resolveTopicSlug,
      sortTopicsByRecency,
      matchExistingTopic,
      transitionTopicNaming,
      topicEffectToPatch,
      planTopicChange,
      normalizeTopicName,
      isPendingTopicKey,
      sameDims,
      PENDING_TOPIC_KEY,
      TOPIC_MENU_LIMIT,
      shouldUseCustomGrouping,
      estimateItemTopPx,
      splitPrefixAndMainItems,
      extractNativeSidebarSettings,
      matchesNativeFilter,
      findAnnotationsContext,
      markGroupConversationsAsRead,
      orderByPinnedTopics,
      togglePinnedTopic,
      toggleTopicPinnedConversation,
      removeTopicPinnedConversations,
      CTX_PIN_IN_TOPIC_TESTID,
      NATIVE_CTX_PIN_IN_TOPIC_ID,
      topicMemberId,
      buildTopicHeaderMenuActions,
      collectTopicMembers,
      topicDeltaFromPrev,
      collectTopicDeltaMembers,
      planTopicRename,
      planTopicUngroup,
      readLiveE3cState,
      computeLiveUnread,
      isTopicMemberPending,
      buildInboxSettlePlan,
      getStatusGroup,
      nativeStatusGroupFromGroupId,
      resolveLiveStatusGroup,
      toggleInboxCompactExpand,
      buildPinnedTopicsItems,
      makeHeaderActions,
      makeTopicStats,
      ensureCtxItem,
      syncRowTopicMenu,
      openMoveTopicPopover,
      removeConversationFromTopic,
      conversationTopicOverride,
      state,
    };
  }

  if (typeof window === 'undefined' || window !== window.top) return;
  if (window.__agyProjectSidebarInstalled) return;
  window.__agyProjectSidebarInstalled = true;

  const STYLE_ID = 'agy-project-sidebar-style';
  const PREFIX_HIGHLIGHT = 'agy-session-prefix';
  const sessionPrefixes = window.CSS?.highlights && new window.Highlight();
  const MANAGED_GROUP_CLASS = 'agy-req-submenu-managed';
  const TOPIC_HEADER_MENU_ID = 'agy-topic-header-menu';
  const CTX_MENU_ANCHOR_TESTIDS = ['conversation-mark-read-menu-item', 'conversation-rename-menu-item', 'conversation-archive-menu-item', 'conversation-delete-menu-item'];
  const topicBridgeState = { warned: false };
  const groupByAnchorState = { missing: false };

  function reportGroupByAnchor(found, where) {
    if (found) {
      groupByAnchorState.missing = false;
      return true;
    }
    if (!groupByAnchorState.missing) {
      groupByAnchorState.missing = true;
      console.warn(`[agy-project-sidebar] Group By anchor missing (${GROUP_BY_ANCHOR_SELECTOR}) at ${where}; Topic item injection and multi-select intercept skipped`);
    }
    return false;
  }

  const CHECK_MASK_URI = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 -960 960 960'%3E%3Cpath fill='black' d='M382-339.38L727.54-684.92q8.92-8.92 20.88-9.12t21.27 9.12T779-663.54t-9.31 21.38l-362.38 363Q396.46-268.31 382-268.31t-25.31-10.85l-167-167q-8.92-8.92-8.81-21.19t9.42-21.58t21.38-9.31t21.38 9.31L382-339.38Z'/%3E%3C/svg%3E")`;


  const MENU_INBOX_TOGGLE_ID = 'agy-menu-inbox-toggle';
  const MENU_INBOX_RETIRE_ID = 'agy-menu-inbox-retire';
  const MENU_SHORTCUT_ID = 'agy-menu-next-attention';
  const MENU_COMPACT_SINGLE_LINE_ID = 'agy-menu-compact-single-line';
  const MENU_MERMAID_RENDER_ID = 'agy-menu-mermaid-render';
  const INBOX_TOAST_ID = 'agy-inbox-toast';
  const REVEAL_BTN_ID = 'agy-reveal-sidebar-btn';
  const ATTENTION_BTN_ID = 'agy-sidebar-attention';
  const VIEW_TOGGLE_BTN_ID = 'agy-view-toggle-btn';
  const REVEAL_FLASH_CLASS = 'agy-reveal-flash';

  const getI18n = lang => {
    const raw = typeof window.__agyProjectSidebarI18nFactory === 'function'
      ? window.__agyProjectSidebarI18nFactory(lang)
      : {};
    return {
      ...raw,
      labels: {
        project: 'Project',
        topic: 'Topics',
        repo: 'Repo',
        location: 'Environment',
        status: 'Status',
        none: 'None',
        ...(raw.labels || {}),
      },
      standalone: raw.standalone || 'Standalone',
      topicGroup: raw.topicGroup || 'Topics',
      topicStandalone: raw.topicStandalone || raw.standalone || 'Standalone',
      topicHeldDone: raw.topicHeldDone || 'Done · held',
      topicGroupHeld: raw.topicGroupHeld || '{n} done · held',
      topicGroupIdle: raw.topicGroupIdle || 'Group idle',
      ctxNewTopic: raw.ctxNewTopic || 'New topic & assign',
      ctxMoveToTopic: raw.ctxMoveToTopic || 'Move to topic',
      ctxMoreTopics: raw.ctxMoreTopics || 'More…',
      ctxPinInTopic: raw.ctxPinInTopic || 'Pin in topic',
      ctxUnpinInTopic: raw.ctxUnpinInTopic || 'Unpin from topic',
      ctxRemoveFromTopic: raw.ctxRemoveFromTopic || 'Remove from topic',
      topicRowPinnedBadge: raw.topicRowPinnedBadge || 'Pinned in topic',
      toastPinnedInTopic: raw.toastPinnedInTopic || 'Pinned in topic',
      toastUnpinnedInTopic: raw.toastUnpinnedInTopic || 'Unpinned from topic',
      ctxTopicInlinePlaceholder: raw.ctxTopicInlinePlaceholder || 'New topic name',
      ctxTopicExists: raw.ctxTopicExists || 'Existing topic, assigning to it',
      ctxBridgeUnavailable: raw.ctxBridgeUnavailable || 'Topic write unavailable',
      attentionWaiting: raw.attentionWaiting || '{n} waiting',
      attentionUnread: raw.attentionUnread || '{n} unread',
      dueCount: raw.dueCount || '{n} due',
      openDue: raw.openDue || 'Open a due reminder. Click again for the next one.',
      unread: raw.unread || 'Unread',
      topicRunning: raw.topicRunning || '{n} running',
      topicBlocked: raw.topicBlocked || '{n} blocked',
      conversations: raw.conversations || 'Conversations',
      statusBlocked: raw.statusBlocked || 'Blocked',
      statusInProgress: raw.statusInProgress || 'In Progress',
      statusIdle: raw.statusIdle || 'Idle',
      inboxTitle: raw.inboxTitle || '收件箱',
      actionSettle: raw.actionSettle || '已完成',
      actionFollowUp: raw.actionFollowUp || '待续保留',
      actionUnfollowUp: raw.actionUnfollowUp || '取消待续',
      actionKeepInbox: raw.actionKeepInbox || '加入收件箱',
      undo: raw.undo || '撤销',
      toastSettled: raw.toastSettled || '已移至历史会话',
      toastFollowUp: raw.toastFollowUp || '已锁定在收件箱',
      menuInboxTriage: raw.menuInboxTriage || '收件箱工作流',
      menuAutoRetire: raw.menuAutoRetire || '已读自动收起',
      menuCompactSingleLine: raw.menuCompactSingleLine || '单行紧凑模式',
      menuMermaidRender: raw.menuMermaidRender || 'Mermaid 图表渲染',
      mermaid: raw.mermaid || {
        options: '图表选项',
        showSource: '查看源码',
        showDiagram: '显示图表',
        copyCode: '复制代码',
        copyImage: '复制图片',
        downloadPng: '下载 PNG',
        expand: '放大查看',
        copied: '已复制',
        close: '关闭',
        zoomIn: '放大',
        zoomOut: '缩小',
        zoomReset: '重置缩放',
      },
      expandTopicPreview: raw.expandTopicPreview || 'Expand topic · {n} chats',
      unreadInTopic: raw.unreadInTopic || 'Includes unread chats',
      retire168h: raw.retire168h || '7 天',
      envLocal: raw.envLocal || 'This Computer',
      envCloud: raw.envCloud || 'Remote',
      showMore: raw.showMore || 'Show more',
      expandReadIdle: raw.expandReadIdle || '另 {n} 条 ▸',
      collapseReadIdle: raw.collapseReadIdle || '收起 ⌄',
      collapseTopic: raw.collapseTopic || '收纳',
      ungroupedTitle: raw.ungroupedTitle || '未分组',
      revealLabel: raw.revealLabel || '定位',
      viewInbox: raw.viewInbox || '收件箱',
      viewTopics: raw.viewTopics || '话题',
      switchToTopics: raw.switchToTopics || '切换到话题视图（按显式话题整组查看）',
      switchToInbox: raw.switchToInbox || '切换到收件箱视图（平铺处理待办）',
      revealTooltip: raw.revealTooltip || '在左侧边栏定位当前会话',
      revealLocated: raw.revealLocated || '已定位：',
      revealPinned: raw.revealPinned || '当前会话位于顶部置顶区',
      revealNotFound: raw.revealNotFound || '当前列表未找到该会话（可能已归档）',
      revealNoChat: raw.revealNoChat || '请先打开一个会话',
      markGroupRead: raw.markGroupRead || '本组全部标为已读',
      toastMarkedGroupRead: raw.toastMarkedGroupRead || '已将「{group}」{n} 条会话标为已读',
      markReadUnavailable: raw.markReadUnavailable || '原生已读接口暂不可用',
      inboxCompactToggle: raw.inboxCompactToggle || '精简模式：仅保留最新 1 条',
      inboxCompactExpand: raw.inboxCompactExpand || '▸ 展开其余 {n} 条',
      inboxCompactCollapse: raw.inboxCompactCollapse || '▾ 收起，仅保留最新 1 条',
      expandInboxRead: raw.expandInboxRead || '另 {n} 条 ▸',
      collapseInboxRead: raw.collapseInboxRead || '收起 ⌄',
      expandInboxReadTopics: raw.expandInboxReadTopics || '+{n} 个已读话题',
      collapseInboxReadTopics: raw.collapseInboxReadTopics || '收起其余话题',
      settleAllInbox: raw.settleAllInbox || '全部完成（含未读）',
      settleReadInbox: raw.settleReadInbox || '收起已读',
      inboxActions: raw.inboxActions || '右键查看收件箱操作，批量完成会保留待续和到期提醒',
      toastSettledAll: raw.toastSettledAll || '已将收件箱中 {n} 条会话移至历史会话',
    };
  };

  const CSS = `
[data-agy-req-groupby="true"] span.ml-auto {
  font-size: 0 !important;
  max-width: 155px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-agy-req-groupby="true"] span.ml-auto::after {
  content: attr(data-agy-req-label);
  font-size: 13px;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"] > span[data-checked] {
  display: none !important;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"] {
  color: var(--secondary-foreground, inherit) !important;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-checked="true"] {
  color: var(--foreground, #000000) !important;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-order]::before {
  content: attr(data-agy-order);
  order: 2;
  margin-left: auto;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--secondary, rgba(10,10,12,0.08));
  color: var(--muted-foreground, #52525b);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-checked="true"]::after {
  content: "";
  order: 3;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  background-color: currentColor;
  -webkit-mask: ${CHECK_MASK_URI} center / contain no-repeat;
  mask: ${CHECK_MASK_URI} center / contain no-repeat;
}
[role="group"].${MANAGED_GROUP_CLASS} [role="menuitemradio"][data-agy-checked="true"]:not([data-agy-order])::after {
  margin-left: auto;
}
#${MENU_OPT_ID}:hover,
#${MENU_OPT_ID}[data-highlighted] {
  background: var(--secondary, rgba(10,10,12,0.07));
  color: var(--foreground, #000000) !important;
}
[data-sidebar-section-id^="agy-nested-d1:"] { --agy-tree-x: 25px; }
[data-sidebar-section-id^="agy-nested-d2:"] { --agy-tree-x: 39px; }
[data-sidebar-section-id^="agy-nested-d3:"] { --agy-tree-x: 53px; }
:is([data-testid="conversation-list-sidebar"], [data-testid="conversation-list-history"]) [data-sidebar-section-id^="agy-nested-d"] {
  position: relative;
  box-sizing: border-box;
  padding-left: calc(var(--agy-tree-x) + 13px);
}
[data-sidebar-section-id^="agy-nested-d"]:is([data-sidebar-section-id*="/req:"], [data-sidebar-section-id*=":req:"]):not([data-sidebar-section-id$="req:INBOX"], [data-sidebar-section-id*="req:INBOX::pos="]) {
  --agy-tree-color: color-mix(in srgb, currentColor var(--agy-tree-strength, 19%), var(--sidebar, transparent));
  padding-left: calc(var(--agy-tree-x) + 25px);
  &:has(.agy-topic-row-pin) {
    padding-left: calc(var(--agy-tree-x) + 13px);
    --agy-tree-arm: 11px;
  }
  &[data-agy-tree-hover] {
    --agy-tree-strength: 32%;
  }
  &::after,
  &:not([data-sidebar-section-id$="::pos=last"]):not([data-sidebar-section-id$="::pos=only"])::before {
    content: "";
    position: absolute;
    left: var(--agy-tree-x);
    top: 0;
    pointer-events: none;
    border-left: 1px solid var(--border, rgba(127,127,127,0.2));
    border-left-color: var(--agy-tree-color);
  }
  &::before {
    bottom: 0;
  }
  &::after {
    width: var(--agy-tree-arm, 21px);
    height: 50%;
    box-sizing: border-box;
    border-bottom: 1px solid var(--border, rgba(127,127,127,0.2));
    border-bottom-color: var(--agy-tree-color);
    border-bottom-left-radius: 6px;
  }
  &[data-sidebar-section-id$="::pos=first"]::before,
  &[data-sidebar-section-id$="::pos=first"]::after,
  &[data-sidebar-section-id$="::pos=only"]::after {
    top: 2px;
  }
  &[data-sidebar-section-id$="::pos=first"]::after,
  &[data-sidebar-section-id$="::pos=only"]::after {
    height: calc(50% - 2px);
  }
}
.agy-group-header:has(.agy-native-hdr-btn[data-agy-top-header="col:inbox"]) {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--border, rgba(127,127,127,0.14));
  border-top-color: color-mix(in srgb, currentColor 10%, transparent);
}
.agy-ungrouped-header {
  margin-top: 6px;
}
[data-testid="conversation-list-sidebar"] [data-testid="pinned-section-header"] h2 {
  color: light-dark(#956113, #eac071);
  font-weight: 600;
}
.agy-native-ungrouped-btn {
  transition: background-color 120ms ease;
}
.agy-native-ungrouped-btn :is(.truncate, .agy-req-chev) {
  color: light-dark(#696969, #b2b2b2);
}
.agy-native-ungrouped-btn .truncate {
  font-size: 12px;
  font-weight: 500;
}
.agy-native-ungrouped-btn .agy-req-chev {
  display: inline-flex;
  transition: transform 120ms ease;
  opacity: 0.65;
}
.agy-native-ungrouped-btn:not(.is-collapsed) .agy-req-chev {
  transform: rotate(90deg);
}
.agy-native-hdr-btn {
  font-size: 12px;
  letter-spacing: 0.015em;
}
.agy-native-hdr-btn .truncate {
  font-size: 12px;
  font-weight: 600;
  color: var(--agy-section-color, color-mix(in srgb, currentColor 72%, transparent));
}
.agy-native-hdr-btn :is(.agy-native-glyph, .agy-native-chev) {
  color: var(--agy-section-color, color-mix(in srgb, currentColor 65%, transparent));
}
.agy-native-hdr-btn[data-agy-top-header="col:pinned-topics"] {
  --agy-section-color: light-dark(#08796f, #60cdbb);
}
.agy-native-hdr-btn[data-agy-top-header$=":status:idle"],
.agy-native-hdr-btn[data-agy-top-header$="/status:idle"] {
  --agy-section-color: light-dark(#536781, #a4b6cf);
}
.agy-native-hdr-btn[data-agy-top-header="col:inbox"] {
  --agy-section-color: var(--primary, #2563eb);
}
.agy-native-hdr-btn[data-agy-top-header$=":status:in_progress"],
.agy-native-hdr-btn[data-agy-top-header$="/status:in_progress"] {
  --agy-section-color: light-dark(#7c3aed, #bb9afa);
}
.agy-group-header:has(> .agy-due-btn) {
  container: agy-due / inline-size;
  display: grid;
  grid-template-columns: minmax(0, max-content) minmax(max-content, 1fr) auto;
  align-items: center;
  & > .agy-native-hdr-btn {
    grid-area: 1 / 1 / 2 / -1;
    display: grid;
    grid-template-columns: subgrid;
  }
  & .agy-header-right-meta {
    grid-column: 3;
    justify-content: flex-end;
  }
  & > .agy-group-header-actions {
    grid-area: 1 / 3;
    position: static;
    transform: none;
    justify-self: end;
    margin-right: 6px;
  }
}
.agy-due-btn {
  grid-area: 1 / 2;
  justify-self: start;
  margin: 0 4px 0 6px;
  padding: 2px 6px;
  border: none;
  border-radius: 5px;
  color: light-dark(#87500c, #efc27e);
  background: color-mix(in srgb, currentColor 9%, transparent);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;
}
.agy-due-btn:hover {
  background: color-mix(in srgb, currentColor 16%, transparent);
}
@container agy-due (max-width: 326px) {
  .agy-native-hdr-btn .agy-header-right-meta {
    gap: 2px;
    margin-left: 2px;
  }
  .agy-header-right-meta .agy-activity {
    display: none;
  }
}
@container agy-due (max-width: 240px) {
  .agy-native-hdr-btn[data-agy-top-header] {
    padding-right: 2px;
    letter-spacing: normal;
  }
  .agy-native-hdr-btn .truncate {
    font-size: 11px;
  }
  .agy-header-right-meta .agy-native-unread {
    width: 6px;
    height: 6px;
  }
  .agy-native-hdr-btn > span:first-child {
    gap: 2px;
  }
  .agy-native-hdr-btn > span > :has(.agy-native-glyph) {
    width: 16px;
  }
  .agy-due-btn {
    margin-inline: 4px 1px;
    padding-inline: 3px;
    font-size: 11px;
  }
  .agy-group-header:has(> .agy-due-btn) > .agy-group-header-actions {
    gap: 0;
    margin-right: 2px;
  }
}
.agy-native-req-btn {
  transition: background-color 120ms ease;
}
.agy-native-req-btn .truncate {
  font-size: 13px;
  font-weight: 600;
  color: color-mix(in srgb, var(--foreground, inherit) 88%, transparent);
}
.agy-topic-header {
  container-type: inline-size;
  display: flex;
  align-items: center;
}
.agy-topic-header > .agy-native-req-btn {
  flex: 1;
  min-width: 0;
}
.agy-topic-header > .agy-group-header-actions {
  position: static;
  transform: none;
}
.agy-topic-stats {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  gap: 5px;
  min-height: 24px;
  margin-right: 4px;
  padding: 2px 6px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;
}
.agy-topic-stats .agy-native-unread {
  width: 6px;
  height: 6px;
}
.agy-header-fold-btn {
  flex-shrink: 0;
  font-size: 12px;
  line-height: 1.3;
  min-height: 24px;
  min-width: 64px;
  margin-right: 4px;
  padding: 2px 6px;
  text-align: center;
  background: transparent;
  border: none;
  border-radius: 5px;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease;
}
@container (max-width: 310px) {
  .agy-topic-header .agy-group-topic-pin-btn {
    display: none;
  }
  .agy-topic-header .agy-native-req-btn {
    padding-right: 2px;
  }
  .agy-topic-header .agy-header-fold-btn,
  .agy-topic-stats {
    min-width: 0;
    gap: 2px;
    margin-right: 0;
    padding-inline: 2px;
  }
}
.agy-topic-stats:hover,
.agy-topic-stats:focus-visible,
.agy-header-fold-btn:hover,
.agy-header-fold-btn:focus-visible {
  color: var(--foreground, inherit);
  background: color-mix(in srgb, currentColor 9%, transparent);
}
.agy-fold-label {
  font-size: 11.5px;
  line-height: 1.3;
  opacity: 0.6;
  transition: opacity 120ms ease, color 120ms ease;
}
button:has(.agy-fold-label) {
  padding-top: 2px !important;
  padding-bottom: 4px !important;
}
button:has(.agy-fold-label):hover {
  background: transparent !important;
}
button:has(.agy-fold-label):hover .agy-fold-label {
  opacity: 1;
  color: var(--foreground, inherit);
}
.agy-topic-pinned-badge {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1.4;
  padding: 0 4px;
  border-radius: 4px;
  color: var(--muted-foreground, #71717a);
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.agy-inbox-pop-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border, rgba(127,127,127,0.22));
}
.agy-inbox-pop-item.agy-topic-act-danger {
  color: var(--destructive, #dc2626);
}
.agy-inbox-pop-item.agy-topic-act-danger:not(:disabled):hover {
  background: color-mix(in srgb, var(--destructive, #dc2626) 12%, transparent);
}
.agy-native-hdr-btn .agy-native-chev {
  display: none;
  transition: transform 120ms ease;
}
.agy-native-hdr-btn:hover .agy-native-glyph,
.agy-native-hdr-btn.is-collapsed .agy-native-glyph {
  display: none;
}
.agy-native-hdr-btn:hover .agy-native-chev,
.agy-native-hdr-btn.is-collapsed .agy-native-chev {
  display: inline-flex;
}
.agy-native-hdr-btn:not(.is-collapsed) .agy-native-chev {
  transform: rotate(90deg);
}
.agy-native-req-btn .agy-req-chev {
  display: inline-flex;
  transition: transform 120ms ease;
  opacity: 0.72;
}
.agy-native-req-btn:not(.is-collapsed) .agy-req-chev {
  transform: rotate(90deg);
}
.bg-sidebar > :first-child:has(> #agy-sidebar-attention) {
  container: agy-titlebar / inline-size;
}
#agy-sidebar-attention {
  -webkit-app-region: no-drag;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
#agy-sidebar-attention button:not([hidden]) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 8px;
  height: 24px;
  border: none;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;
}
#agy-sidebar-attention[data-dual="false"] button::after {
  content: '';
  width: 5px;
  height: 5px;
  border-top: 1.5px solid;
  border-right: 1.5px solid;
  transform: rotate(45deg);
}
#agy-sidebar-attention [data-kind="unread"] {
  color: var(--secondary-foreground);
  background: transparent;
}
#agy-sidebar-attention [data-kind="unread"]::before,
.agy-row-status[data-agy-unseen]::before {
  content: '';
  width: 6px;
  height: 6px;
  background: #3b82f6;
  border-radius: 50%;
}
#agy-sidebar-attention [data-kind="waiting"] {
  background: light-dark(#f8e9cf, #493723);
}
#agy-sidebar-attention button:hover {
  background: color-mix(in srgb, currentColor 13%, transparent);
}
@container agy-titlebar (max-width: 420px) {
  #agy-sidebar-attention[data-dual="true"] button:not([hidden]) {
    min-width: 26px;
    padding: 0;
    font-size: 0;
    gap: 0;
  }
  #agy-sidebar-attention[data-dual="true"] button::after {
    content: attr(data-count);
    font-size: 11px;
  }
  #agy-sidebar-attention[data-dual="true"] [data-kind="unread"] {
    color: light-dark(#1d63b5, #93c5fd);
    background: color-mix(in srgb, currentColor 12%, transparent);
  }
  #agy-sidebar-attention[data-dual="true"] [data-kind="unread"]::before {
    display: none;
  }
}
@container agy-titlebar (max-width: 330px) {
  #agy-sidebar-attention[data-dual="false"] button:not([hidden]) {
    min-width: 26px;
    padding: 0;
    font-size: 0;
    gap: 0;
  }
  #agy-sidebar-attention[data-dual="false"] button::after {
    content: attr(data-count);
    width: auto;
    height: auto;
    border: none;
    transform: none;
    font-size: 11px;
  }
  #agy-sidebar-attention[data-dual="false"] [data-kind="unread"] {
    color: light-dark(#1d63b5, #93c5fd);
    background: color-mix(in srgb, currentColor 12%, transparent);
  }
  #agy-sidebar-attention[data-dual="false"] [data-kind="unread"]::before {
    display: none;
  }
}
@container agy-titlebar (max-width: 296px) {
  #agy-sidebar-attention[data-dual="true"] {
    flex-direction: column;
    gap: 2px;
  }
  #agy-sidebar-attention[data-dual="true"] button:not([hidden]) {
    height: 18px;
  }
}
.agy-task-button {
  position: relative;
  pointer-events: auto;
  flex: none;
  display: inline-flex;
  gap: 3px;
  align-items: center;
  padding: 0 4px;
  margin-left: 5px;
  border-radius: 5px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
}
.agy-task-button[data-active] { color: light-dark(#6554be, #c4b5fd); }
.agy-task-button[data-waiting] { color: light-dark(#995006, #f9bf70); }
.agy-task-button:hover, .agy-task-button[aria-expanded=true], .agy-reminder button:hover {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.agy-tasks, .agy-reminder {
  color: var(--foreground, CanvasText);
  background: var(--popover, Canvas);
  border: 1px solid var(--border, #8884);
  border-radius: 12px;
  box-shadow: 0 6px 24px #0002;
  padding: 12px;
  font-size: 13px;
  width: min(320px, 92vw);
  max-height: min(420px, 75vh);
  overflow: auto;
}
.agy-tasks { position: fixed; inset: auto; margin: 0; }
.agy-tasks summary, .agy-reminder button { cursor: pointer; }
.agy-tasks summary { margin-top: 6px; color: var(--muted-foreground, #777); }
.agy-tasks div { display: flex; gap: 8px; margin-top: 6px; overflow-wrap: anywhere; }
.agy-tasks span { flex: none; font-size: 12px; }
.agy-reminder { margin: auto; }
.agy-reminder::backdrop { background: #0003; }
.agy-reminder button, .agy-reminder input {
  display: block;
  width: 100%;
  border-radius: 6px;
  text-align: left;
  padding: 6px 8px;
}
.agy-reminder input { border: 1px solid var(--border, #8886); margin: 6px 0; }
.agy-reminder strong { display: block; padding: 0 8px 6px; }
.agy-row-status[data-agy-state-label]::after {
  content: attr(data-agy-state-label);
  font-size: 12px;
  white-space: nowrap;
  color: var(--muted-foreground, #71717a);
}
#agy-sidebar-attention [data-kind="waiting"],
.agy-waiting,
.agy-row-status[data-agy-waiting]::after {
  color: light-dark(#995006, #f9bf70);
}
.agy-native-unread {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: #3b82f6;
  flex-shrink: 0;
}
.agy-group-header-actions {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  pointer-events: none;
  z-index: 3;
  transition: opacity 120ms ease;
}
.agy-group-header:hover .agy-group-header-actions,
.agy-group-header:focus-within .agy-group-header-actions {
  opacity: 1;
  pointer-events: auto;
}
.agy-header-right-meta {
  transition: opacity 120ms ease;
}
.agy-group-header:has(.agy-group-header-actions):hover .agy-header-right-meta,
.agy-group-header:has(.agy-group-header-actions):focus-within .agy-header-right-meta {
  opacity: 0;
  pointer-events: none;
}
.agy-group-mark-read-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
  padding: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
.agy-group-mark-read-btn:hover {
  background: var(--secondary, rgba(10,10,12,0.08));
  color: #2563eb;
}
.agy-group-settle-read-btn:hover {
  color: #16a34a;
}
.agy-group-topic-pin-btn[data-pinned="true"] {
  color: var(--muted-foreground, #71717a);
  background: color-mix(in srgb, currentColor 10%, transparent);
}
::highlight(${PREFIX_HIGHLIGHT}) {
  color: color-mix(in srgb, var(--foreground) 61%, var(--sidebar));
}
[data-agy-preview] {
  font-size: 12.5px;
  font-weight: 400;
  line-height: 18px;
  color: var(--muted-foreground);
}
[data-agy-preview]::before {
  content: attr(data-agy-preview);
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 550;
  line-height: 20px;
  color: var(--secondary-foreground);
}
.agy-inbox-btn[data-agy-action="expand-topic"] {
  position: relative;
  z-index: 1;
  width: auto;
  min-width: 24px;
  font-size: 12px;
  gap: 2px;
  padding: 0 4px;
  margin: 0 1px 0 5px;
}
[data-agy-action="expand-topic"] .agy-native-unread {
  width: 6px;
  height: 6px;
}
.agy-topic-row-pin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  margin-left: -6px;
  margin-right: 4px;
  flex-shrink: 0;
  color: var(--muted-foreground, #71717a);
  pointer-events: none;
  transform: translateY(-1px);
  z-index: 1;
}
.agy-inbox-controls {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.agy-inbox-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
.agy-inbox-btn:hover {
  background: var(--secondary, rgba(10,10,12,0.08));
  color: var(--foreground, #18181b);
}
.agy-inbox-btn[data-agy-action="followup"][data-agy-active="true"],
.agy-inbox-btn .agy-bookmark,
.agy-inbox-badge[data-agy-kind="followup"] {
  color: color-mix(in srgb, #d99b32 74%, var(--foreground, #18181b));
}
.agy-inbox-btn[data-agy-action="settle"]:hover {
  color: #16a34a;
}
.agy-inbox-badge {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  margin-right: 4px;
  pointer-events: none;
}
.agy-topic-pill {
  position: absolute;
  right: 8px;
  bottom: 4px;
  max-width: 112px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  line-height: 1.2;
  color: var(--muted-foreground, #71717a);
  background: var(--secondary, rgba(127,127,127,0.12));
  border: 1px solid var(--border, rgba(127,127,127,0.18));
  padding: 1px 6px;
  border-radius: 999px;
  pointer-events: none;
  z-index: 2;
}
.agy-ctx-chevron {
  display: inline-flex;
  align-items: center;
  opacity: 0.6;
  flex-shrink: 0;
}
.agy-move-topic-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${TOPIC_HEADER_MENU_ID},
#${MOVE_TOPIC_POPOVER_ID} {
  position: fixed;
  z-index: 99999;
  min-width: 168px;
  max-width: 268px;
  max-height: 340px;
  overflow-y: auto;
  padding: 4px;
  border-radius: 10px;
  background: var(--popover, var(--background, #ffffff));
  border: 1px solid var(--border, rgba(127,127,127,0.22));
  box-shadow: 0 8px 24px rgba(0,0,0,0.14);
}
.agy-topic-inline-input {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.5;
  color: var(--foreground, inherit);
  background: var(--background, #ffffff);
  border: 1px solid var(--primary, #2563eb);
  border-radius: 6px;
  padding: 0 6px;
  outline: none;
}
[data-testid="conversation-row-sidebar"]:hover .agy-inbox-badge,
[data-testid="conversation-row-sidebar"]:has(:focus-visible) .agy-inbox-badge,
[data-testid="conversation-row-sidebar"]:hover .agy-topic-pill,
[data-testid="conversation-row-sidebar"]:has(:focus-visible) .agy-topic-pill {
  opacity: 0;
}
.agy-inbox-pop-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  width: 100%;
  border: none;
  background: transparent;
  color: inherit;
  border-radius: 6px;
  padding: 5px 8px;
  cursor: pointer;
  text-align: left;
  font-size: 12.5px;
}
.agy-inbox-pop-item:disabled {
  opacity: 0.48;
  cursor: default;
}
.agy-inbox-pop-item:not(:disabled):hover {
  background: var(--secondary, rgba(10,10,12,0.07));
}
.agy-inbox-pop-time {
  color: var(--muted-foreground, #71717a);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
#${INBOX_TOAST_ID} {
  position: fixed;
  z-index: 99998;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 10px;
  border: 1px solid var(--border, rgba(0,0,0,0.12));
  background: var(--card, #ffffff);
  color: var(--foreground, #18181b);
  box-shadow: 0 6px 20px rgba(0,0,0,0.16);
  font-size: 12px;
  pointer-events: auto;
}
.agy-inbox-undo-btn {
  border: none;
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  background: var(--secondary, rgba(10,10,12,0.08));
  color: #2563eb;
  flex-shrink: 0;
}
.agy-inbox-undo-btn:hover {
  filter: brightness(0.95);
}
#${MENU_INBOX_TOGGLE_ID}[data-checked="true"]::after,
#${MENU_COMPACT_SINGLE_LINE_ID}[data-checked="true"]::after,
#${MENU_MERMAID_RENDER_ID}[data-checked="true"]::after {
  content: "";
  margin-left: auto;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  background-color: currentColor;
  -webkit-mask: ${CHECK_MASK_URI} center / contain no-repeat;
  mask: ${CHECK_MASK_URI} center / contain no-repeat;
}
#${MENU_INBOX_TOGGLE_ID}:hover,
#${MENU_INBOX_RETIRE_ID}:hover,
#${MENU_SHORTCUT_ID}:hover,
#${MENU_COMPACT_SINGLE_LINE_ID}:hover,
#${MENU_MERMAID_RENDER_ID}:hover {
  background: var(--secondary, rgba(10,10,12,0.07));
  color: var(--foreground, #000000);
}
#${REVEAL_BTN_ID} {
  -webkit-app-region: no-drag !important;
  app-region: no-drag !important;
  position: relative;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 120ms ease, color 120ms ease;
}
#${REVEAL_BTN_ID}:hover,
#${REVEAL_BTN_ID}:focus-visible {
  background: var(--secondary, rgba(10,10,12,0.06));
  color: var(--foreground, #18181b);
}
@keyframes agyRevealFade {
  from { background-color: rgba(59, 130, 246, 0.14); }
}
.${REVEAL_FLASH_CLASS} {
  border-radius: 8px;
  animation: agyRevealFade 650ms ease-out;
}
@media (prefers-reduced-motion: reduce) {
  .agy-native-hdr-btn .agy-native-chev,
  .agy-native-req-btn .agy-req-chev,
  .agy-native-ungrouped-btn .agy-req-chev { transition: none; }
  .${REVEAL_FLASH_CLASS} {
    animation: none;
    background-color: rgba(59, 130, 246, 0.10);
  }
}
`;

  function ensureStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function closeOpenOverlayMenus() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    setTimeout(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }, 30);
  }

  function currentChatId() {
    const m = window.location.pathname.match(/^\/c\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  }

  const NATIVE_TEXT_TO_DIM = {
    project: 'project',
    repo: 'repo',
    environment: 'location',
    location: 'location',
    status: 'status',
    none: 'none',
  };


  const RETIRE_CYCLE = [12, 24, 48, 168];

  function getInboxPrefsFromState(prefs = state.prefs) {
    return {
      enabled: prefs.inboxEnabled !== false,
      enabledAtMs: Number(prefs.inboxEnabledAtMs || 0),
      unreadSinceMs: prefs.inboxUnreadSinceMs,
      autoRetireHours: Number(prefs.inboxAutoRetireHours || 24),
      settled: prefs.inboxSettled || {},
      followUp: prefs.inboxFollowUp || {},
      reminders: prefs.inboxReminders || {},
      inboxCompactLatest: prefs.inboxCompactLatest === true,
      compactSingleLine: prefs.compactSingleLine === true,
    };
  }

  function svgDomIcon(pathD, size = 14) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 -960 960 960');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', pathD);
    svg.appendChild(path);
    return svg;
  }

  function cloneInboxSnapshot(prefs = state.prefs) {
    return {
      inboxSettled: { ...(prefs.inboxSettled || {}) },
      inboxFollowUp: { ...(prefs.inboxFollowUp || {}) },
      inboxReminders: { ...(prefs.inboxReminders || {}) },
    };
  }

  function clearUndoToast() {
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = null;
    }
    document.getElementById(INBOX_TOAST_ID)?.remove();
  }

  function showSidebarToast(message, undoAction = null, durationMs = undoAction ? 5000 : 2800) {
    clearUndoToast();
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    const rect = listEl?.getBoundingClientRect?.();
    const t = getI18n(state.prefs.language);

    const toast = el('div', '');
    toast.id = INBOX_TOAST_ID;
    if (rect && rect.width > 120) {
      toast.style.left = `${Math.max(8, Math.round(rect.left + 8))}px`;
      toast.style.width = `${Math.max(180, Math.round(rect.width - 16))}px`;
      toast.style.bottom = `${Math.max(12, Math.round(window.innerHeight - rect.bottom + 10))}px`;
    } else {
      toast.style.left = '12px';
      toast.style.bottom = '14px';
      toast.style.minWidth = '220px';
    }

    toast.appendChild(el('span', 'truncate', message));
    if (undoAction) {
      const undoBtn = el('button', 'agy-inbox-undo-btn', t.undo);
      undoBtn.type = 'button';
      undoBtn.setAttribute('data-testid', 'agy-inbox-undo-button');
      undoBtn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        clearUndoToast();
        if (typeof undoAction === 'function') {
          undoAction();
        } else {
          void updatePrefs(undoAction);
        }
      });
      toast.appendChild(undoBtn);
    }
    document.body.appendChild(toast);

    state.toastTimer = setTimeout(() => {
      clearUndoToast();
    }, durationMs);
  }

  function showUndoToast(message, undoAction) {
    showSidebarToast(message, undoAction, 5000);
  }

  function handleMarkGroupAsRead(unreadIds, groupLabel) {
    const t = getI18n(state.prefs.language);
    const ctx = state.nativeAnnotationsCtx || findAnnotationsContext(patchedFiber);
    if (ctx) state.nativeAnnotationsCtx = ctx;
    const updateFn = typeof testEnv?.updateConversationAnnotations === 'function'
      ? testEnv.updateConversationAnnotations
      : ctx?.updateConversationAnnotations?.bind(ctx);
    if (typeof updateFn !== 'function') {
      showSidebarToast(t.markReadUnavailable);
      return;
    }
    const res = markGroupConversationsAsRead(unreadIds, {
      updateConversationAnnotations: updateFn,
      localViewedMs: state.localViewedMs,
      nowMs: Date.now(),
    });
    if (!res.ok) return;
    requestReactRefresh();
    const msg = t.toastMarkedGroupRead
      .replace('{group}', String(groupLabel || ''))
      .replace('{n}', String(res.count));
    showUndoToast(msg, () => {
      res.undo?.();
      requestReactRefresh();
    });
  }

  async function applyInboxDelta(delta = {}) {
    state.prefsSeq += 1;
    const seq = state.prefsSeq;
    const nextSettled = { ...(state.prefs.inboxSettled || {}) };
    const nextFollow = { ...(state.prefs.inboxFollowUp || {}) };
    const nextReminders = { ...state.prefs.inboxReminders };
    for (const [id, at] of Object.entries(delta.remind || {})) {
      if (at) nextReminders[id] = at;
      else delete nextReminders[id];
    }

    for (const id of delta.unsettle || []) delete nextSettled[id];
    for (const [id, entry] of Object.entries(delta.settle || {})) nextSettled[id] = entry;
    for (const id of delta.unfollowUp || []) delete nextFollow[id];
    for (const [id, ts] of Object.entries(delta.followUp || {})) nextFollow[id] = ts;

    state.prefs = {
      ...state.prefs,
      inboxSettled: nextSettled,
      inboxFollowUp: nextFollow,
      inboxReminders: nextReminders,
    };
    syncOfficialMenus();
    requestReactRefresh();
    requestAnimationFrame(() => syncRowInboxControls());

    const host = window.__agyProjectSidebarHost;
    if (typeof host?.patchInbox !== 'function') {
      void updatePrefs(cloneInboxSnapshot());
      return;
    }

    // Chunk deltas to stay well under Electron/Chromium's 8192-byte Runtime.addBinding payload cap
    const CHUNK = 25;
    const chunks = [];
    const pushObjChunks = (field, obj) => {
      const entries = Object.entries(obj || {});
      for (let i = 0; i < entries.length; i += CHUNK) {
        chunks.push({ [field]: Object.fromEntries(entries.slice(i, i + CHUNK)) });
      }
    };
    const pushArrChunks = (field, arr) => {
      const list = Array.isArray(arr) ? arr : [];
      for (let i = 0; i < list.length; i += CHUNK) {
        chunks.push({ [field]: list.slice(i, i + CHUNK) });
      }
    };
    pushArrChunks('unsettle', delta.unsettle);
    pushArrChunks('unfollowUp', delta.unfollowUp);
    pushObjChunks('settle', delta.settle);
    pushObjChunks('followUp', delta.followUp);
    pushObjChunks('remind', delta.remind);

    try {
      let lastSaved = null;
      for (const ch of chunks) {
        const saved = await host.patchInbox(ch);
        if (saved && typeof saved === 'object' && !saved.offline) lastSaved = saved;
      }
      if (state.prefsSeq === seq && lastSaved) {
        state.prefs = { ...state.prefs, ...lastSaved };
        syncOfficialMenus();
        requestReactRefresh();
        requestAnimationFrame(() => syncRowInboxControls());
      }
    } catch { /* ignore optimistic fallback */ }
  }

  function settleConversation(id) {
    const t = getI18n(state.prefs.language);
    settleConversations([id], t.toastSettled);
  }

  function settleConversations(ids, message) {
    const plan = buildInboxSettlePlan(ids, { clearFollowUp: true });
    if (!plan) return;
    closeMoveTopicPopover();
    showUndoToast(message, () => void applyInboxDelta(plan.undoDelta));
    void applyInboxDelta(plan.delta);
  }

  function inboxReadIds(item) {
    const unread = new Set(item._agyUnreadIds);
    return item._agySettleableIds.filter(id => !unread.has(id));
  }

  function settleInboxItems(ids, readOnly) {
    const eligible = ids.filter(id => {
      const meta = state.inboxMetaById.get(id);
      const conv = state.convById.get(id);
      return meta?.bucket === 'inbox' && !meta.isFollowUp && (!readOnly || !(conv.isUnread || conv.markedAsUnread));
    });
    const plan = buildInboxSettlePlan(eligible);
    if (!plan) return;
    closeMoveTopicPopover();
    const t = getI18n(state.prefs.language);
    showUndoToast(t.toastSettledAll.replace('{n}', String(plan.ids.length)), () => {
      void applyInboxDelta(plan.undoDelta);
    });
    void applyInboxDelta(plan.delta);
  }

  function buildInboxSettlePlan(ids = [], { clearFollowUp = false } = {}) {
    const cleanIds = [...new Set((ids || []).filter(Boolean))];
    if (!cleanIds.length) return null;
    const nowMs = Date.now();
    const settleMap = {};
    const restoreSettled = {};
    const unsettleOnUndo = [];
    for (const id of cleanIds) {
      const conv = state.convById.get(id);
      settleMap[id] = {
        atMs: nowMs,
        updatedMs: Number(conv?.updatedAtMs || 0),
        ...(conv?.markedAsUnread ? { settledMarkedUnread: true } : {}),
      };
      if (state.prefs.inboxSettled?.[id]) restoreSettled[id] = state.prefs.inboxSettled[id];
      else unsettleOnUndo.push(id);
    }
    const delta = { settle: settleMap };
    const undoDelta = { settle: restoreSettled, unsettle: unsettleOnUndo };
    const scheduled = cleanIds.filter(id => state.prefs.inboxReminders?.[id]);
    if (scheduled.length) {
      delta.remind = Object.fromEntries(scheduled.map(id => [id, 0]));
      undoDelta.remind = Object.fromEntries(scheduled.map(id => [id, state.prefs.inboxReminders[id]]));
    }
    if (clearFollowUp) {
      delta.unfollowUp = cleanIds.filter(id => state.prefs.inboxFollowUp[id]);
      undoDelta.followUp = Object.fromEntries(delta.unfollowUp.map(id => [id, state.prefs.inboxFollowUp[id]]));
    }
    return { ids: cleanIds, delta, undoDelta };
  }

  function toggleFollowUpConversation(id, forceValue = null) {
    if (!id) return;
    const meta = state.inboxMetaById.get(id);
    const nextEnable = typeof forceValue === 'boolean' ? forceValue : !Boolean(meta?.isFollowUp);
    const nowMs = Date.now();
    closeMoveTopicPopover();
    if (nextEnable) {
      const t = getI18n(state.prefs.language);
      showSidebarToast(t.toastFollowUp, null, 2400);
      void applyInboxDelta({
        followUp: { [id]: nowMs },
        unsettle: [id],
      });
    } else {
      void applyInboxDelta({ unfollowUp: [id], ...(meta?.reminderDue && { remind: { [id]: 0 } }) });
    }
  }

  function makeHoverBtn({ iconPath, title, action, active = false, onClick }) {
    const btn = el('button', 'agy-inbox-btn');
    btn.type = 'button';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('data-agy-action', action);
    if (active) btn.setAttribute('data-agy-active', 'true');
    btn.appendChild(svgDomIcon(iconPath, 15));
    const stopOnly = ev => {
      ev.stopPropagation();
    };
    btn.addEventListener('pointerdown', stopOnly);
    btn.addEventListener('mousedown', stopOnly);
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      onClick(btn, ev);
    });
    return btn;
  }

  function conversationTopicOverride(convId) {
    const map = state.prefs.topicOverrides;
    return map && typeof map === 'object' ? map[convId] || null : null;
  }

  function conversationAlreadyUnassigned(convId) {
    const ov = conversationTopicOverride(convId);
    return Boolean(ov && String(ov.key || '').toUpperCase() === 'INBOX');
  }

  function conversationHasTopicOverride(convId) {
    const ov = conversationTopicOverride(convId);
    return Boolean(ov && String(ov.key || '').toUpperCase() !== 'INBOX');
  }

  function conversationIsInTopic(convId) {
    const scoped = state.scopedById.get(convId);
    if (scoped) {
      return Boolean(scoped.reqKind && scoped.reqKind !== 'inbox' && scoped.reqKey && scoped.reqKey !== 'INBOX' && !isPendingTopicKey(scoped.reqKey));
    }
    const ov = conversationTopicOverride(convId);
    return Boolean(ov && String(ov.key || '').toUpperCase() !== 'INBOX' && !isPendingTopicKey(ov.key));
  }

  function conversationIsPinnedInTopic(convId) {
    const list = Array.isArray(state.prefs.topicPinnedIds) ? state.prefs.topicPinnedIds : [];
    return list.includes(convId);
  }

  function effectiveTopicOverrides() {
    const base = state.prefs.topicOverrides && typeof state.prefs.topicOverrides === 'object'
      ? state.prefs.topicOverrides
      : {};
    const pending = state.pendingTopic;
    if (!pending?.convId || !pending.entry) return base;
    return { ...base, [pending.convId]: pending.entry };
  }

  function collectTopicCatalog() {
    const convs = Array.isArray(state.tree?.conversations) ? state.tree.conversations : [];
    const overrides = effectiveTopicOverrides();
    const scoped = assignRequirements(convs, {
      topicOverrides: overrides,
      explicitTopicsOnly: state.prefs.explicitTopicsOnly !== false,
    });
    const byKey = new Map();
    for (const c of scoped) {
      const key = String(c.reqKey || '');
      if (!key || key === 'INBOX' || isPendingTopicKey(key) || !c.reqKind || c.reqKind === 'inbox') continue;
      const ts = Number(c.updatedAtMs || 0);
      const prev = byKey.get(key);
      if (!prev) byKey.set(key, { key, label: c.reqLabel || key, lastModifiedMs: ts });
      else if (ts > prev.lastModifiedMs) prev.lastModifiedMs = ts;
    }
    for (const ov of Object.values(overrides || {})) {
      const key = String(ov?.key || '');
      if (!key.toLowerCase().startsWith('topic:') || isPendingTopicKey(key) || byKey.has(key)) continue;
      byKey.set(key, { key, label: ov.label || key.slice(6), lastModifiedMs: 0 });
    }
    return [...byKey.values()];
  }

  async function writeTopicPatch(patch) {
    if (!patch) return;
    state.pendingTopic = null;
    const host = window.__agyProjectSidebarHost;
    if (typeof host?.patchTopics !== 'function') {
      if (!topicBridgeState.warned) {
        topicBridgeState.warned = true;
        console.warn('[agy-project-sidebar] topicPatch bridge missing (renderer/runtime skew); topic write skipped instead of rewriting the whole topicOverrides map');
      }
      const t = getI18n(state.prefs.language);
      showSidebarToast(t.ctxBridgeUnavailable, null, 2600);
      requestReactRefresh();
      return;
    }
    await host.patchTopics(patch);
    void updatePrefs({});
  }

  function applyTopicEffect(effect) {
    if (!effect?.convId) return;
    const t = getI18n(state.prefs.language);
    if (effect.type === 'provisional') {
      state.pendingTopic = { convId: effect.convId, entry: effect.entry };
      requestReactRefresh();
      requestAnimationFrame(() => syncRowInboxControls());
      return;
    }
    if (effect.type === 'revert') {
      state.pendingTopic = null;
      requestReactRefresh();
      requestAnimationFrame(() => syncRowInboxControls());
      return;
    }
    const { patch, undoPatch } = planTopicChange(effect, state.prefs.topicPinnedIds);
    void writeTopicPatch(patch);
    const message = effect.type === 'unassign'
      ? t.ctxRemoveFromTopic
      : effect.merged ? t.ctxTopicExists : `${t.topicGroup}: ${effect.label}`;
    showSidebarToast(message, undoPatch ? () => void writeTopicPatch(undoPatch) : null);
  }

  // boundary: macOS hands focus back to the window asynchronously after a native menu closes, so a
  // plain autoFocus can fire onBlur and self-cancel the input before the user types a single char
  const onTopicNamingOutsidePointer = ev => {
    const active = state.topicNaming || state.topicRenaming;
    if (!active) return;
    if (ev.target?.closest?.('.agy-topic-inline-input')) return;
    if (shouldIgnoreTopicNamingBlur({
      nowMs: Date.now(),
      phase: active.phase,
      graceUntilMs: state.namingBlurGraceUntilMs,
    })) return;
    if (state.topicNaming) cancelTopicNaming();
    else cancelTopicRenaming();
  };

  function focusTopicNamingInput(attempt = 0) {
    const input = document.querySelector('.agy-topic-inline-input');
    if (input) {
      if (document.activeElement !== input) input.focus();
      return;
    }
    if (attempt < 3 && (state.topicNaming || state.topicRenaming)) requestAnimationFrame(() => focusTopicNamingInput(attempt + 1));
  }

  function armTopicNamingFocusGuard() {
    state.namingBlurGraceUntilMs = Date.now() + TOPIC_NAMING_BLUR_GRACE_MS;
    document.addEventListener('pointerdown', onTopicNamingOutsidePointer, true);
    requestAnimationFrame(focusTopicNamingInput);
  }

  function disarmTopicNamingFocusGuard() {
    state.namingBlurGraceUntilMs = 0;
    document.removeEventListener('pointerdown', onTopicNamingOutsidePointer, true);
  }

  function startTopicNaming(convId) {
    if (!convId) return;
    if (state.topicNaming) cancelTopicNaming();
    if (state.topicRenaming) cancelTopicRenaming();
    const dims = getEffectiveDims();
    const prevGroupBy = Array.isArray(state.prefs.groupByDimensions) ? [...state.prefs.groupByDimensions] : null;
    const res = transitionTopicNaming(null, {
      type: 'enter',
      convId,
      previousEntry: conversationTopicOverride(convId),
      prevGroupBy,
    });
    state.topicNaming = res.state;
    applyTopicEffect(res.effect);
    if (!dims.includes('topic')) void updatePrefs({ groupByDimensions: [...dims, 'topic'] });
    armTopicNamingFocusGuard();
  }

  function commitTopicNaming() {
    if (!state.topicNaming) return;
    disarmTopicNamingFocusGuard();
    const res = transitionTopicNaming(state.topicNaming, {
      type: 'commit',
      topics: collectTopicCatalog(),
    });
    state.topicNaming = res.state;
    applyTopicEffect(res.effect);
  }

  function cancelTopicNaming() {
    if (!state.topicNaming) return;
    disarmTopicNamingFocusGuard();
    const prevGroupBy = state.topicNaming.prevGroupBy;
    const res = transitionTopicNaming(state.topicNaming, { type: 'cancel' });
    state.topicNaming = res.state;
    applyTopicEffect(res.effect);
    if (Array.isArray(prevGroupBy) ? !sameDims(prevGroupBy, state.prefs.groupByDimensions) : Boolean(state.prefs.groupByDimensions)) {
      void updatePrefs({ groupByDimensions: prevGroupBy });
    }
  }

  function moveConversationToTopic(convId, topic) {
    if (!convId || !topic?.key) return;
    applyTopicEffect({
      type: 'assign',
      convId,
      key: topic.key,
      label: topic.label,
      merged: false,
      previousEntry: conversationTopicOverride(convId),
    });
    closeMoveTopicPopover();
    closeOpenOverlayMenus();
  }

  function togglePinConversationInTopic(convId, deps = null) {
    if (!convId) return;
    const t = getI18n(state.prefs.language);
    const prev = Array.isArray(state.prefs.topicPinnedIds) ? [...state.prefs.topicPinnedIds] : [];
    const res = toggleTopicPinnedConversation(prev, convId);
    if (!res.changed) return;
    const applyPrefs = deps?.updatePrefs || updatePrefs;
    void applyPrefs({ topicPinnedIds: res.next });
    (deps?.showUndoToast || showUndoToast)(
      res.pinned ? (t.toastPinnedInTopic || 'Pinned in topic') : (t.toastUnpinnedInTopic || 'Unpinned from topic'),
      () => void applyPrefs({ topicPinnedIds: prev }),
    );
    if (deps) return;
    closeMoveTopicPopover();
    closeOpenOverlayMenus();
  }

  function removeConversationFromTopic(convId, deps = null) {
    if (!convId) return;
    (deps?.applyTopicEffect || applyTopicEffect)({ type: 'unassign', convId, previousEntry: conversationTopicOverride(convId) });
    if (deps) return;
    closeMoveTopicPopover();
    closeOpenOverlayMenus();
  }

  function closeMoveTopicPopover() {
    document.getElementById(MOVE_TOPIC_POPOVER_ID)?.remove();
    state.moveTopicsExpanded = false;
  }

  function openMoveTopicPopover(anchorEl, options = {}) {
    const convId = state.contextConvId;
    if (!convId || !anchorEl) return;
    closeMoveTopicPopover();
    state.moveTopicsExpanded = options.expanded === true;
    const t = getI18n(state.prefs.language);
    const spec = buildTopicMenuItems({
      topics: collectTopicCatalog(),
      groupIdleAtMs: state.prefs.groupIdleAtMs,
      limit: options.expanded ? 200 : TOPIC_MENU_LIMIT,
      hasTopicOverride: conversationHasTopicOverride(convId),
      alreadyUnassigned: conversationAlreadyUnassigned(convId),
    });
    const pop = el('div', '');
    pop.id = MOVE_TOPIC_POPOVER_ID;
    pop.setAttribute('role', 'menu');
    pop.setAttribute('data-cascade-id', convId);
    const stopEv = ev => ev.stopPropagation();
    pop.addEventListener('pointerdown', stopEv);
    pop.addEventListener('mousedown', stopEv);

    for (const item of spec.items) {
      const btn = el('button', 'agy-inbox-pop-item');
      btn.type = 'button';
      btn.setAttribute('data-testid', item.testid);
      btn.appendChild(el('span', 'agy-move-topic-name', item.label));
      const hint = formatRelativeTime(item.recencyMs, t);
      if (hint) btn.appendChild(el('span', 'agy-inbox-pop-time', hint));
      btn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        moveConversationToTopic(convId, item);
      });
      pop.appendChild(btn);
    }

    if (spec.showMore) {
      const more = el('button', 'agy-inbox-pop-item');
      more.type = 'button';
      more.setAttribute('data-testid', CTX_MOVE_MORE_TESTID);
      more.appendChild(el('span', 'agy-move-topic-name', t.ctxMoreTopics));
      more.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        openMoveTopicPopover(anchorEl, { expanded: true });
      });
      pop.appendChild(more);
    }

    document.body.appendChild(pop);
    positionPopoverAt(anchorEl, pop);
  }

  function positionPopoverAt(anchorEl, pop, point) {
    const anchorRect = point
      ? { left: point.clientX, right: point.clientX, top: point.clientY }
      : anchorEl.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const flipLeft = anchorRect.right + popRect.width > window.innerWidth - 8;
    const left = flipLeft
      ? Math.max(8, anchorRect.left - popRect.width - 2)
      : Math.min(Math.max(8, anchorRect.right + 2), Math.max(8, window.innerWidth - popRect.width - 8));
    const top = Math.min(Math.max(8, anchorRect.top), Math.max(8, window.innerHeight - popRect.height - 8));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function isTopicPinned(topicKey) {
    const pinned = Array.isArray(state.prefs.pinnedTopics) ? state.prefs.pinnedTopics : [];
    return pinned.includes(String(topicKey || ''));
  }

  function collectTopicMembers(topicKey) {
    const out = [];
    if (!(state.scopedById instanceof Map)) return out;
    const key = String(topicKey || '');
    for (const c of state.scopedById.values()) {
      if (!c || c.id == null) continue;
      if (String(c.reqKey) !== key) continue;
      if (!c.reqKind || c.reqKind === 'inbox') continue;
      const meta = state.inboxMetaById.get(c.id) || classifyInboxConversation(
        c, getInboxPrefsFromState(), Date.now(),
        state.topicHeldById.has(c.id) ? { heldDone: true } : null,
      );
      out.push({
        id: c.id,
        override: conversationTopicOverride(c.id),
        isUnread: Boolean(c.isUnread || c.markedAsUnread),
        followUp: Boolean(meta.isFollowUp),
        inInbox: meta.bucket === 'inbox' || meta.heldBucket === 'inbox',
      });
    }
    return out;
  }

  const onTopicHeaderMenuKeydown = ev => {
    if (ev.key === 'Escape') closeTopicHeaderMenu();
  };

  function closeTopicHeaderMenu() {
    const pop = document.getElementById(TOPIC_HEADER_MENU_ID);
    if (!pop) return;
    pop.remove();
    document.removeEventListener('keydown', onTopicHeaderMenuKeydown, true);
  }

  function toggleTopicHeaderMenu(anchorEl, item) {
    const open = document.getElementById(TOPIC_HEADER_MENU_ID);
    if (open?.dataset.toggleKey === item._agyToggleKey) {
      closeTopicHeaderMenu();
      return;
    }
    openTopicHeaderMenu(anchorEl, item._agyTopicKey, item.label, item._agyToggleKey);
  }

  function openTopicHeaderMenu(anchorEl, topicKey, topicLabel, toggleKey, point) {
    if (!anchorEl || !topicKey || isPendingTopicKey(topicKey)) return;
    const t = getI18n(state.prefs.language);
    const run = action => {
      closeTopicHeaderMenu();
      if (action.id === 'pin') pinTopicGroup(topicKey);
      else if (action.id === 'edit') startTopicRenaming(topicKey, topicLabel, toggleKey);
      else if (action.id === 'remove-inbox') {
        const toast = (t.topicToastRemovedInbox || 'Removed from inbox · {n}').replace('{n}', action.ids.length);
        settleConversations(action.ids, toast);
      } else if (action.id === 'complete') completeTopicGroup(topicKey);
      else if (action.id === 'ungroup') ungroupTopic(topicKey);
    };

    const members = collectTopicMembers(topicKey);
    const actions = buildTopicHeaderMenuActions({ t, pinned: isTopicPinned(topicKey), members });
    openHeaderMenu(anchorEl, topicLabel, toggleKey, point, actions, run, topicKey);
  }

  function openInboxMenu(ev, item, t) {
    ev.preventDefault();
    ev.stopPropagation();
    const actions = [
      { testid: 'agy-inbox-read', label: t.settleReadInbox, ids: inboxReadIds(item),
        run: ids => settleInboxItems(ids, true) },
      { testid: 'agy-inbox-mark-read', label: t.markGroupRead, ids: item._agyUnreadIds,
        run: ids => handleMarkGroupAsRead(ids, item.label) },
      { testid: 'agy-inbox-settle-all', label: t.settleAllInbox, ids: item._agySettleableIds,
        run: ids => settleInboxItems(ids, false) },
    ].filter(action => action.ids.length);
    if (!actions.length) return;
    openHeaderMenu(ev.currentTarget, item.label, item._agyToggleKey, ev, actions, action => {
      closeTopicHeaderMenu();
      action.run(action.ids);
    });
  }

  function openHeaderMenu(anchorEl, label, toggleKey, point, actions, run, topicKey) {
    closeTopicHeaderMenu();
    const pop = el('div', '');
    pop.id = TOPIC_HEADER_MENU_ID;
    pop.setAttribute('aria-label', label);
    pop.dataset.toggleKey = toggleKey;
    pop.setAttribute('role', 'menu');
    if (topicKey) pop.setAttribute('data-agy-topic-key', topicKey);
    const stopEv = ev => ev.stopPropagation();
    pop.addEventListener('pointerdown', stopEv);
    pop.addEventListener('mousedown', stopEv);

    for (const action of actions) {
      if (action.separator) {
        pop.appendChild(el('div', 'agy-inbox-pop-sep'));
        continue;
      }
      const btn = el('button', action.danger ? 'agy-inbox-pop-item agy-topic-act-danger' : 'agy-inbox-pop-item');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.setAttribute('data-testid', action.testid);
      btn.disabled = Boolean(action.disabled);
      btn.appendChild(el('span', 'agy-move-topic-name', action.label));
      if (action.ids) btn.appendChild(el('span', 'agy-inbox-pop-time', String(action.ids.length)));
      btn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        run(action);
      });
      pop.appendChild(btn);
    }

    document.body.appendChild(pop);
    positionPopoverAt(anchorEl, pop, point);
    document.addEventListener('keydown', onTopicHeaderMenuKeydown, true);
  }

  function pinTopicGroup(topicKey) {
    const t = getI18n(state.prefs.language);
    const prev = Array.isArray(state.prefs.pinnedTopics) ? [...state.prefs.pinnedTopics] : [];
    const res = togglePinnedTopic(prev, topicKey);
    if (!res.changed) return;
    void updatePrefs({ pinnedTopics: res.next });
    showUndoToast(res.pinned ? (t.topicToastPinned || 'Topic pinned') : (t.topicToastUnpinned || 'Topic unpinned'), () => {
      void updatePrefs({ pinnedTopics: prev });
    });
  }

  function completeTopicGroup(topicKey) {
    const t = getI18n(state.prefs.language);
    const members = collectTopicMembers(topicKey);
    if (!members.length) return;
    const undoSteps = [];
    const unreadIds = members.filter(m => m.isUnread).map(m => m.id);
    if (unreadIds.length) {
      const ctx = state.nativeAnnotationsCtx || findAnnotationsContext(patchedFiber);
      if (ctx) state.nativeAnnotationsCtx = ctx;
      const updateFn = typeof testEnv?.updateConversationAnnotations === 'function'
        ? testEnv.updateConversationAnnotations
        : ctx?.updateConversationAnnotations?.bind(ctx);
      if (typeof updateFn === 'function') {
        const res = markGroupConversationsAsRead(unreadIds, {
          updateConversationAnnotations: updateFn,
          localViewedMs: state.localViewedMs,
          nowMs: Date.now(),
        });
        if (res.ok) undoSteps.push(res.undo);
      }
    }
    const settlePlan = buildInboxSettlePlan(members.filter(m => m.inInbox && !m.followUp).map(m => m.id));
    if (settlePlan) {
      undoSteps.push(() => void applyInboxDelta(settlePlan.undoDelta));
      void applyInboxDelta(settlePlan.delta);
    }
    closeMoveTopicPopover();
    showUndoToast(t.topicToastCompleted || 'Topic completed', () => {
      for (let i = undoSteps.length - 1; i >= 0; i -= 1) undoSteps[i]?.();
      requestReactRefresh();
    });
    requestReactRefresh();
  }

  function ungroupTopic(topicKey) {
    const t = getI18n(state.prefs.language);
    const prevPinned = Array.isArray(state.prefs.pinnedTopics) ? [...state.prefs.pinnedTopics] : [];
    const prevTopicPinnedIds = Array.isArray(state.prefs.topicPinnedIds) ? [...state.prefs.topicPinnedIds] : [];
    const members = collectTopicMembers(topicKey);
    const plan = planTopicUngroup({
      topicKey,
      members,
      pinnedTopics: prevPinned,
      explicitTopicsOnly: state.prefs.explicitTopicsOnly !== false,
    });
    closeMoveTopicPopover();
    if (!plan) return;
    const prunedRows = removeTopicPinnedConversations(prevTopicPinnedIds, members.map(m => m.id));
    void writeTopicPatch({ updates: plan.updates, remove: plan.remove });
    const prefPatch = {};
    if (plan.pinnedChanged) prefPatch.pinnedTopics = plan.nextPinned;
    if (prunedRows.changed) prefPatch.topicPinnedIds = prunedRows.next;
    if (Object.keys(prefPatch).length > 0) void updatePrefs(prefPatch);
    showUndoToast(t.topicToastUngrouped || 'Topic ungrouped (chats kept)', () => {
      void writeTopicPatch(plan.undoPatch);
      const undoPatch = {};
      if (plan.pinnedChanged) undoPatch.pinnedTopics = prevPinned;
      if (prunedRows.changed) undoPatch.topicPinnedIds = prevTopicPinnedIds;
      if (Object.keys(undoPatch).length > 0) void updatePrefs(undoPatch);
    });
  }

  function startTopicRenaming(topicKey, topicLabel, toggleKey) {
    if (!topicKey || isPendingTopicKey(topicKey)) return;
    if (state.topicNaming) cancelTopicNaming();
    closeMoveTopicPopover();
    const label = String(topicLabel || topicKey);
    state.topicRenaming = { topicKey: String(topicKey), toggleKey, label, draft: label, phase: 'naming' };
    requestReactRefresh();
    armTopicNamingFocusGuard();
  }

  function cancelTopicRenaming() {
    if (!state.topicRenaming) return;
    state.topicRenaming = null;
    disarmTopicNamingFocusGuard();
    requestReactRefresh();
  }

  function commitTopicRenaming() {
    const renaming = state.topicRenaming;
    if (!renaming) return;
    const t = getI18n(state.prefs.language);
    const prevPinned = Array.isArray(state.prefs.pinnedTopics) ? [...state.prefs.pinnedTopics] : [];
    const plan = planTopicRename({
      topicKey: renaming.topicKey,
      currentLabel: renaming.label,
      newName: renaming.draft,
      members: collectTopicMembers(renaming.topicKey),
      topics: collectTopicCatalog(),
      pinnedTopics: prevPinned,
    });
    state.topicRenaming = null;
    disarmTopicNamingFocusGuard();
    if (!plan) {
      requestReactRefresh();
      return;
    }
    void writeTopicPatch({ updates: plan.updates, remove: plan.remove });
    if (plan.pinnedChanged) void updatePrefs({ pinnedTopics: plan.nextPinned });
    showUndoToast(t.topicToastRenamed || 'Topic renamed', () => {
      void writeTopicPatch(plan.undoPatch);
      if (plan.pinnedChanged) void updatePrefs({ pinnedTopics: prevPinned });
    });
    requestReactRefresh();
  }

  function findRowContextMenu() {
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      if (menu.id === MOVE_TOPIC_POPOVER_ID) continue;
      for (const testid of CTX_MENU_ANCHOR_TESTIDS) {
        if (menu.querySelector(`[data-testid="${testid}"]`)) return menu;
      }
    }
    return null;
  }

  function findCtxRow(menu, testid) {
    const node = menu.querySelector(`[data-testid="${testid}"]`);
    const row = node?.closest?.('[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]');
    return row && menu.contains(row) ? row : null;
  }

  function ctxInsertionRef(menu) {
    const copyRow = findCtxRow(menu, 'conversation-copy-submenu');
    if (copyRow) return copyRow;
    const markRow = findCtxRow(menu, 'conversation-mark-read-menu-item');
    if (markRow?.nextElementSibling) return markRow.nextElementSibling;
    const deleteRow = findCtxRow(menu, 'conversation-delete-menu-item');
    return deleteRow?.nextElementSibling || null;
  }

  function ensureCtxItem(menu, testid, label, onActivate, withChevron) {
    let node = menu.querySelector(`[data-testid="${testid}"][data-agy-ctx="true"]`);
    if (node) {
      const labelSpan = node.querySelector('span.truncate');
      if (labelSpan && labelSpan.textContent !== label) labelSpan.textContent = label;
      return node;
    }
    node = el('div', OVERLAY_MENU_ITEM_CLS);
    node.setAttribute('role', 'menuitem');
    node.setAttribute('tabindex', '-1');
    node.setAttribute('data-testid', testid);
    node.setAttribute('data-agy-ctx', 'true');
    const labelSpan = el('span', 'truncate', label);
    labelSpan.setAttribute('data-testid', testid);
    node.appendChild(labelSpan);
    if (withChevron) {
      const chev = el('span', 'agy-ctx-chevron');
      chev.appendChild(svgDomIcon(ICON_PATHS.chevron, 13));
      node.appendChild(chev);
    }
    attachMenuHoverHighlight(node, menu);
    node.addEventListener('pointerdown', ev => ev.stopPropagation());
    node.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      onActivate(node, ev);
    });
    const ref = ctxInsertionRef(menu);
    if (ref?.parentElement) ref.parentElement.insertBefore(node, ref);
    else menu.appendChild(node);
    return node;
  }

  function formatReminder(at) {
    return new Date(at).toLocaleString(state.prefs.language, {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    });
  }

  function canRemind(id) {
    const meta = state.inboxMetaById.get(id);
    if (!meta || !shouldRenderCustomGrouping() || state.prefs.inboxEnabled === false) return false;
    if (state.prefs.inboxReminders?.[id]) return true;
    return meta.bucket !== 'active' && !state.prefs.pinnedTopics?.includes(state.scopedById.get(id)?.reqKey);
  }

  function openReminderPicker(id) {
    if (!canRemind(id)) return;
    const t = getI18n(state.prefs.language);
    const current = state.prefs.inboxReminders?.[id];
    const dialog = el('dialog', 'agy-reminder');
    dialog.id = 'agy-reminder-picker';
    dialog.setAttribute('aria-label', t.remindLater);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.append(el('strong', '', current ? t.remindLater + ' · ' + formatReminder(current) : t.remindLater));
    const addButton = (label, action) => {
      const button = el('button', '', label);
      button.type = 'button';
      button.onclick = action;
      dialog.append(button);
    };
    const save = at => {
      if (at === 0 || canRemind(id)) void applyInboxDelta({ remind: { [id]: at } });
      dialog.close();
    };
    addButton(t.remindHalfHour, () => save(Date.now() + 1800000));
    addButton(t.remindTwoHours, () => save(Date.now() + 7200000));
    addButton(t.remindTomorrow, () => {
      const morning = new Date();
      morning.setDate(morning.getDate() + 1);
      save(morning.setHours(9, 0, 0, 0));
    });
    const input = el('input');
    input.type = 'datetime-local';
    input.required = true;
    input.setAttribute('aria-label', t.reminderSave);
    input.oninput = () => input.setCustomValidity('');
    dialog.append(input);
    addButton(t.reminderSave, () => {
      const at = new Date(input.value).getTime();
      if (at > Date.now()) save(at);
      else {
        input.setCustomValidity(t.reminderFuture);
        input.reportValidity();
      }
    });
    if (current) addButton(t.reminderCancel, () => save(0));
    addButton(t.reminderClose, () => dialog.close());
    document.body.append(dialog);
    dialog.showModal();
  }

  let reminderTimer;
  let nextReminder = 0;
  function syncReminders() {
    const now = Date.now();
    let next = Infinity;
    const clear = {};
    for (const [id, at] of Object.entries(state.prefs.inboxReminders || {})) {
      if (state.convById.get(id)?.statusGroup === 'blocked') clear[id] = 0;
      else if (at > now) next = Math.min(next, at);
    }
    if (next !== nextReminder) {
      clearTimeout(reminderTimer);
      nextReminder = next;
      if (Number.isFinite(next)) {
        reminderTimer = setTimeout(() => {
          nextReminder = 0;
          requestReactRefresh();
          requestAnimationFrame(() => syncRowInboxControls());
        }, Math.min(next - now, 2147483647));
      }
    }
    if (Object.keys(clear).length) void applyInboxDelta({ remind: clear });
  }

  function syncRowTopicMenu(deps = null) {
    const menu = deps?.menu || findRowContextMenu();
    if (!menu) {
      closeMoveTopicPopover();
      return;
    }
    ctxDiag.menusSeen += 1;
    const convId = state.contextConvId;
    if (!convId) {
      ctxDiag.skippedNoTarget += 1;
      if (!ctxTargetState.warned) {
        ctxTargetState.warned = true;
        console.warn('[agy-project-sidebar] row menu open without a tracked conversation target; topic actions skipped');
      }
      return;
    }
    ctxTargetState.warned = false;
    const t = getI18n(state.prefs.language);
    const spec = buildTopicMenuItems({
      topics: collectTopicCatalog(),
      groupIdleAtMs: state.prefs.groupIdleAtMs,
      hasTopicOverride: conversationHasTopicOverride(convId),
      alreadyUnassigned: conversationAlreadyUnassigned(convId),
      inTopic: conversationIsInTopic(convId),
      isPinnedInTopic: conversationIsPinnedInTopic(convId),
    });
    if (canRemind(convId)) {
      ensureCtxItem(menu, 'agy-session-reminder', t.remindLater, () => {
        const id = state.contextConvId;
        closeOpenOverlayMenus();
        openReminderPicker(id);
      }, false);
    } else {
      menu.querySelector('[data-testid="agy-session-reminder"][data-agy-ctx="true"]')?.remove();
    }
    ensureCtxItem(menu, CTX_NEW_TOPIC_TESTID, t.ctxNewTopic, () => {
      closeOpenOverlayMenus();
      startTopicNaming(convId);
    }, false);
    ctxDiag.passes += 1;
    if (spec.showMoveSubmenu) {
      ensureCtxItem(menu, CTX_MOVE_TOPIC_TESTID, t.ctxMoveToTopic, node => openMoveTopicPopover(node, { expanded: false }), true);
    } else {
      menu.querySelector(`[data-testid="${CTX_MOVE_TOPIC_TESTID}"][data-agy-ctx="true"]`)?.remove();
      closeMoveTopicPopover();
    }
    if (spec.showPinInTopic) {
      ensureCtxItem(
        menu,
        CTX_PIN_IN_TOPIC_TESTID,
        spec.isPinnedInTopic ? t.ctxUnpinInTopic : t.ctxPinInTopic,
        () => togglePinConversationInTopic(convId, deps),
        false,
      );
    } else {
      menu.querySelector(`[data-testid="${CTX_PIN_IN_TOPIC_TESTID}"][data-agy-ctx="true"]`)?.remove();
    }
    if (spec.showRemove) {
      ensureCtxItem(menu, CTX_REMOVE_TOPIC_TESTID, t.ctxRemoveFromTopic, () => removeConversationFromTopic(convId, deps), false);
    } else {
      menu.querySelector(`[data-testid="${CTX_REMOVE_TOPIC_TESTID}"][data-agy-ctx="true"]`)?.remove();
    }
    ctxDiag.nodes = menu.querySelectorAll('[data-agy-ctx="true"]').length;
  }

  function resolveCascadeIdFromNode(node) {
    let cur = node;
    let hops = 0;
    while (cur && hops < 12) {
      const id = cur.getAttribute?.('data-cascade-id');
      if (id) return id;
      cur = cur.parentElement;
      hops += 1;
    }
    return null;
  }

  const NATIVE_ROW_EDITABLE_SELECTOR = 'input,textarea,[contenteditable]';
  const nativeCtxDiag = {
    nativeMenusShown: 0,
    nativeMenuFallback: 0,
    lastMode: null,
    nativeMenuLastError: null,
    nativeMenuErrorStep: null,
  };

  function nativeBridgePresent() {
    return typeof window.electronNative?.showContextMenu === 'function';
  }

  function buildRowTopicMenuInput(convId) {
    const spec = buildTopicMenuItems({
      topics: collectTopicCatalog(),
      groupIdleAtMs: state.prefs.groupIdleAtMs,
      limit: NATIVE_MENU_MAX_TOPICS,
      hasTopicOverride: conversationHasTopicOverride(convId),
      alreadyUnassigned: conversationAlreadyUnassigned(convId),
      inTopic: conversationIsInTopic(convId),
      isPinnedInTopic: conversationIsPinnedInTopic(convId),
    });
    return {
      convId,
      spec,
      labels: getI18n(state.prefs.language),
      onReminder: canRemind(convId) ? openReminderPicker : null,
      topics: spec.items,
      handlers: new Map(),
    };
  }

  function selfCallRowMenu(ev, row, convId) {
    const rawItems = findConversationMenuItems(row);
    if (!rawItems) return false;
    const input = buildRowTopicMenuInput(convId);
    const handlers = input.handlers;
    const payload = serializeNativeMenu(injectTopicActions(rawItems, input), handlers);
    if (payload.length === 0) return false;
    ev.preventDefault();
    ev.stopPropagation();
    window.electronNative.showContextMenu(payload)
      .then(clickedId => {
        if (clickedId) handlers.get(String(clickedId))?.();
      })
      .catch(err => {
        nativeCtxDiag.nativeMenuLastError = String(err?.message || err);
        nativeCtxDiag.nativeMenuErrorStep = 'dispatch';
      });
    return true;
  }

  function takeOverNativeRowMenu(ev, row, convId) {
    nativeCtxDiag.lastMode = 'fallback';
    try {
      if (selfCallRowMenu(ev, row, convId)) {
        nativeCtxDiag.nativeMenusShown += 1;
        nativeCtxDiag.lastMode = 'selfcall';
        return;
      }
    } catch (err) {
      nativeCtxDiag.nativeMenuLastError = String(err?.message || err);
      nativeCtxDiag.nativeMenuErrorStep = 'prepare';
    }
    nativeCtxDiag.nativeMenuFallback += 1;
  }

  const onRowMenuTrigger = ev => {
    const trigger = ev.target?.closest?.('[data-testid="conversation-kebab"],[data-testid="conversation-archive-button"]');
    const row = trigger || ev.target?.closest?.('[data-testid="conversation-row-sidebar"]');
    if (!row) return;
    const id = resolveCascadeIdFromNode(row);
    if (id) state.contextConvId = id;
    if (ev.type !== 'contextmenu' || trigger || !id) return;
    if (ev.target?.closest?.(NATIVE_ROW_EDITABLE_SELECTOR)) return;
    const preview = state.inboxMetaById.get(id)?.preview;
    if (preview) {
      const caption = row.querySelector('[data-agy-preview]');
      const onTitle = caption && ev.clientY < caption.getBoundingClientRect().top + parseFloat(getComputedStyle(caption, '::before').lineHeight);
      if (ev.target.closest('[data-agy-action="expand-topic"]') || (onTitle && ev.target.closest('a[href]'))) {
        ev.preventDefault();
        ev.stopPropagation();
        openTopicHeaderMenu(row, preview.topicKey, preview.label, preview.toggleKey, ev);
        return;
      }
    }
    if (!nativeBridgePresent()) return;
    takeOverNativeRowMenu(ev, row, id);
  };

  function syncTopicHeldBadges(listEl, t) {
    if (!listEl) return;
    const rows = listEl.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]');
    for (const row of rows) {
      const id = row.getAttribute('data-cascade-id');
      row.querySelector('.agy-topic-held')?.remove();
      const topicKey = id ? state.topicHeldById.get(id) : null;
      if (!topicKey) {
        if (row.hasAttribute('data-agy-topic-held')) {
          row.removeAttribute('data-agy-topic-held');
          if (row.getAttribute('title') === row.getAttribute('data-agy-hsig')) row.removeAttribute('title');
          row.removeAttribute('data-agy-hsig');
        }
        continue;
      }
      row.setAttribute('data-agy-topic-held', topicKey);
      row.setAttribute('data-agy-hsig', t.topicHeldDone);
      if (!row.getAttribute('title') || row.getAttribute('title') === t.topicHeldDone) {
        row.setAttribute('title', t.topicHeldDone);
      }
    }
  }

  function syncRowCaption(row, compact, preview, t, waiting) {
    const title = row.querySelector('span.truncate.text-left');
    const link = row.querySelector('a[href]');
    const button = row.querySelector('[data-agy-action="expand-topic"]');
    const raw = title?.textContent;
    const match = compact && raw && raw.match(SESSION_NAME_RE);
    if (!raw || !link || (!preview && !match && !waiting)) {
      title?.removeAttribute('data-agy-preview');
      if (link?.hasAttribute('data-agy-tooltip')) {
        link.removeAttribute('title');
        link.removeAttribute('data-agy-tooltip');
      }
      button?.remove();
      return;
    }
    const text = title.firstChild;
    if (sessionPrefixes && match && text?.data === raw) {
      sessionPrefixes.add(new window.StaticRange({
        startContainer: text, startOffset: 0,
        endContainer: text, endOffset: raw.length - match[3].length,
      }));
    }
    if (!link.title || link.hasAttribute('data-agy-tooltip')) {
      const detail = waiting ? waitTooltip(waiting.wait, t) : preview && topicSummary(preview.topicKey, t);
      link.title = detail ? raw + '\n' + detail : raw;
      link.setAttribute('data-agy-tooltip', '');
    }
    if (!preview) {
      title.removeAttribute('data-agy-preview');
      button?.remove();
      return;
    }
    title.setAttribute('data-agy-preview', preview.label);
    const hint = [t.expandTopicPreview.replace('{n}', String(preview.count)), preview.label];
    if (preview.unread) hint.push(t.unreadInTopic);
    if (preview.followUp) hint.push(t.actionFollowUp);
    if (preview.pinned) hint.push(t.topicRowPinnedBadge);
    const label = hint.join(' · ');
    if (button?.title === label && button.dataset.toggleKey === preview.toggleKey) return;
    button?.remove();
    const expand = makeHoverBtn({
      iconPath: ICON_PATHS.chevron, title: label, action: 'expand-topic',
      onClick: () => setTopicExpanded(preview.topicKey, true),
    });
    expand.dataset.toggleKey = preview.toggleKey;
    expand.setAttribute('aria-expanded', 'false');
    expand.appendChild(el('span', 'tabular-nums', String(preview.count)));
    if (preview.unread) expand.appendChild(el('span', 'agy-native-unread'));
    if (preview.pinned) expand.appendChild(svgDomIcon(ICON_PATHS.push_pin, 14));
    if (preview.followUp) {
      const bookmark = svgDomIcon(ICON_PATHS.bookmark, 14);
      bookmark.classList.add('agy-bookmark');
      expand.appendChild(bookmark);
    }
    row.prepend(expand);
  }

  const nestedRowSelector = '[data-sidebar-section-id^="agy-nested-d"]';
  const rowGroupPath = row => row.dataset.sidebarSectionId.replace(/^agy-nested-d[123]:/, '').replace(/::pos=(first|only|last)$/, '');

  function onTopicHover(event) {
    const target = event.target.closest(`.agy-topic-header, ${nestedRowSelector}`);
    if (!target || target.contains(event.relatedTarget)) return;
    const list = target.closest('[data-testid="conversation-list-sidebar"], [data-testid="conversation-list-history"]');
    if (!list) return;
    const path = target.dataset.sidebarSectionId
      ? rowGroupPath(target)
      : target.querySelector('[data-agy-req-header]').dataset.agyReqHeader.replace(/^(exp|col):/, '').replace(/^inbox\/preview:/, 'inbox/req:');
    for (const row of list.querySelectorAll(nestedRowSelector)) {
      if (rowGroupPath(row) === path) row.toggleAttribute('data-agy-tree-hover', event.type === 'pointerover');
    }
  }

  function syncTopicPinnedRowBadges(listEl, t) {
    if (!listEl) return;
    const pinnedSet = new Set(Array.isArray(state.prefs.topicPinnedIds) ? state.prefs.topicPinnedIds : []);
    const rows = listEl.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]');
    for (const row of rows) {
      const id = row.getAttribute('data-cascade-id');
      const meta = id ? state.inboxMetaById.get(id) : null;
      const inTopicDom = Boolean(row.closest(nestedRowSelector));
      const showPin = Boolean(id && pinnedSet.has(id) && inTopicDom && !meta?.preview);
      const existing = row.querySelector('.agy-topic-row-pin');
      if (!showPin) {
        existing?.remove();
        continue;
      }
      const tip = t.topicRowPinnedBadge || 'Pinned in topic';
      if (existing && existing.title === tip) continue;
      existing?.remove();
      const pin = el('span', 'agy-topic-row-pin');
      pin.setAttribute('data-testid', 'agy-topic-row-pin');
      pin.title = tip;
      pin.appendChild(svgDomIcon(ICON_PATHS.push_pin, 14));
      row.prepend(pin);
    }
  }

  function renderTaskList(pop, tasks, t) {
    const sig = JSON.stringify([state.prefs.language, tasks]);
    if (pop.taskSignature === sig) return;
    pop.taskSignature = sig;
    const expanded = pop.querySelector('details')?.open;
    pop.replaceChildren(el('strong', '', t.subtasks + ' · ' + tasks.length));
    const done = el('details');
    const count = tasks.filter(c => c.statusGroup === 'idle').length;
    done.open = Boolean(expanded);
    done.append(el('summary', '', t.tasksDone + ' · ' + count));
    for (const task of tasks) {
      const line = el('div');
      if (task.statusGroup === 'idle') done.append(line);
      else {
        const waiting = task.statusGroup === 'blocked';
        line.append(el('span', waiting ? 'agy-waiting' : '', waiting ? waitLabel(task.wait, t) : t.statusInProgress));
        if (waiting) line.title = waitTooltip(task.wait, t);
        pop.append(line);
      }
      line.append(task.title || t.subtasks);
    }
    if (count) pop.append(done);
  }

  function syncSubtasks(row, conv, t) {
    let button = row.querySelector('.agy-task-button');
    const tasks = conv?.subtasks;
    if (button && button.dataset.parentId !== conv?.id) {
      button.remove();
      button = null;
    }
    if (!tasks) {
      button?.remove();
      return;
    }
    if (!button) {
      button = el('button', 'agy-task-button');
      button.type = 'button';
      button.dataset.parentId = conv.id;
      button.setAttribute('aria-expanded', 'false');
      button.append(svgDomIcon(ICON_PATHS.account_tree, 13), el('span'));
      button.addEventListener('pointerdown', ev => ev.stopPropagation());
      button.addEventListener('click', ev => {
        ev.stopPropagation();
        if (button.popoverTargetElement) return;
        const current = state.convById.get(button.dataset.parentId)?.subtasks;
        if (!current) return;
        const pop = el('div', 'agy-tasks');
        pop.popover = 'auto';
        pop.id = 'agy-task-list';
        pop.anchorButton = button;
        pop.addEventListener('beforetoggle', e => {
          const open = e.newState === 'open';
          button.setAttribute('aria-expanded', String(open));
          if (!open) {
            button.popoverTargetElement = null;
            pop.remove();
          }
        });
        document.body.append(pop);
        button.popoverTargetElement = pop;
        renderTaskList(pop, current, getI18n(state.prefs.language));
      });
      row.append(button);
    }
    const active = tasks.filter(isActiveConv).length;
    const waiting = tasks.filter(c => c.statusGroup === 'blocked').length;
    const count = active ? active + '/' + tasks.length : String(tasks.length);
    if (button.lastChild.textContent !== count) button.lastChild.textContent = count;
    button.toggleAttribute('data-active', active > 0);
    button.toggleAttribute('data-waiting', waiting > 0);
    button.title = [t.subtasks, t.statusBlocked + ' ' + waiting, t.statusInProgress + ' ' + (active - waiting),
      t.tasksDone + ' ' + (tasks.length - active)].join(' · ');
    button.setAttribute('aria-label', button.title);
  }

  function positionTasks(pop) {
    const r = pop.anchorButton.getBoundingClientRect();
    pop.style.left = Math.max(6, r.right - pop.offsetWidth) + 'px';
    const below = r.bottom + 4;
    pop.style.top = (below + pop.offsetHeight <= innerHeight ? below : Math.max(6, r.top - pop.offsetHeight - 4)) + 'px';
  }

  function syncRowInboxControls() {
    if (disposed) return;
    sessionPrefixes?.clear();
    const grouped = shouldRenderCustomGrouping();
    const enabled = grouped && state.prefs.inboxEnabled !== false && !state.prefs.showArchived;
    const dims = getEffectiveDims();
    const showTopicPills = !dims.includes('topic') && !state.prefs.showArchived;
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    const i18n = getI18n(state.prefs.language);
    if (enabled) syncReminders();
    syncRevealRoute();
    syncAttentionButton(listEl, i18n);
    syncReading();
    syncTopicHeldBadges(listEl, i18n);
    syncTopicPinnedRowBadges(listEl, i18n);
    if (!listEl) {
      document.getElementById('agy-task-list')?.hidePopover();
      return;
    }
    const rows = listEl.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]');
    const compact = grouped && state.prefs.compactSingleLine;
    if (!enabled && !showTopicPills) {
      for (const n of document.querySelectorAll('.agy-inbox-controls, .agy-inbox-badge, .agy-topic-pill')) n.remove();
      closeMoveTopicPopover();
    }
    const t = i18n;

    for (const row of rows) {
      const id = row.getAttribute('data-cascade-id');
      const meta = enabled ? state.inboxMetaById.get(id) : null;
      const conv = grouped && state.convById.get(id);
      const waiting = conv && !conv.isArchived && getStatusGroup(conv) === 'blocked';
      syncRowCaption(row, compact, meta?.preview, i18n, waiting && conv);
      syncSubtasks(row, conv, t);
      const status = row.querySelector('.agy-row-status');
      if (status) {
        const unseen = conv?.isUnread && state.pendingViews.has(id)
          && !row.querySelector('[aria-label="Unread"], [aria-label="未读"], [data-testid*="unread"]');
        status.toggleAttribute('data-agy-unseen', Boolean(unseen));
        if (conv && !conv.isArchived && isActiveConv(conv)) {
          status.setAttribute('data-agy-state-label', waiting ? waitLabel(conv.wait, t) : t.statusInProgress);
          status.toggleAttribute('data-agy-waiting', waiting);
        } else if (meta?.bucket === 'later' || meta?.reminderDue) {
          status.removeAttribute('data-agy-waiting');
          status.setAttribute('data-agy-state-label', meta.reminderDue ? t.reminderDue : formatReminder(meta.anchorMs));
        } else {
          status.removeAttribute('data-agy-state-label');
          status.removeAttribute('data-agy-waiting');
        }
      }
      if (!enabled && !showTopicPills) continue;
      const scopedConv = showTopicPills ? state.scopedById.get(id) : null;
      const topicLabel = (scopedConv && scopedConv.reqKind !== 'inbox' && scopedConv.reqLabel) ? scopedConv.reqLabel : '';
      const actions = row.querySelector('.agy-row-actions');
      const existingCtrl = row.querySelector('.agy-inbox-controls');
      const existingBadge = row.querySelector('.agy-inbox-badge');
      const existingPill = row.querySelector('.agy-topic-pill');

      const effectiveBucket = meta?.isTopicHeld ? meta.heldBucket : meta?.bucket;
      if (!meta || !effectiveBucket || effectiveBucket === 'active' || effectiveBucket === 'later') {
        existingCtrl?.remove();
        existingBadge?.remove();
        if (!topicLabel) {
          existingPill?.remove();
        } else if (!existingPill || existingPill.getAttribute('data-agy-tsig') !== topicLabel) {
          existingPill?.remove();
          const pill = el('span', 'agy-topic-pill', topicLabel);
          pill.setAttribute('data-agy-tsig', topicLabel);
          pill.title = `${t.viewTopics}: ${topicLabel}`;
          row.appendChild(pill);
        }
        continue;
      }

      const desiredSig = `${effectiveBucket}|${meta.isFollowUp ? 1 : 0}|${state.prefs.language}`;
      if (actions) {
        if (!existingCtrl || existingCtrl.getAttribute('data-agy-sig') !== desiredSig) {
          existingCtrl?.remove();
          const wrap = el('span', 'agy-inbox-controls');
          wrap.setAttribute('data-agy-sig', desiredSig);
          if (effectiveBucket === 'inbox') {
            wrap.appendChild(makeHoverBtn({
              iconPath: ICON_PATHS.bookmark,
              title: meta.isFollowUp ? t.actionUnfollowUp : t.actionFollowUp,
              action: 'followup',
              active: Boolean(meta.isFollowUp),
              onClick: () => toggleFollowUpConversation(id),
            }));
            wrap.appendChild(makeHoverBtn({
              iconPath: ICON_PATHS.check,
              title: t.actionSettle,
              action: 'settle',
              onClick: () => settleConversation(id),
            }));
          } else {
            wrap.appendChild(makeHoverBtn({
              iconPath: ICON_PATHS.bookmark,
              title: t.actionKeepInbox,
              action: 'keep',
              onClick: () => toggleFollowUpConversation(id, true),
            }));
          }
          actions.insertBefore(wrap, actions.firstChild);
        }
      }

      if (effectiveBucket !== 'inbox' || !meta.isFollowUp || meta.preview) {
        existingBadge?.remove();
        if (!topicLabel) {
          existingPill?.remove();
        } else if (!existingPill || existingPill.getAttribute('data-agy-tsig') !== topicLabel) {
          existingPill?.remove();
          const pill = el('span', 'agy-topic-pill', topicLabel);
          pill.setAttribute('data-agy-tsig', topicLabel);
          pill.title = `${t.viewTopics}: ${topicLabel}`;
          row.appendChild(pill);
        }
      } else {
        existingPill?.remove();
        if (existingBadge?.title !== t.actionFollowUp) {
          existingBadge?.remove();
          const badge = el('span', 'agy-inbox-badge');
          badge.setAttribute('data-agy-kind', 'followup');
          badge.title = t.actionFollowUp;
          badge.appendChild(svgDomIcon(ICON_PATHS.bookmark));
          row.prepend(badge);
        }
      }
    }
    const pop = document.getElementById('agy-task-list');
    if (pop) {
      const tasks = state.convById.get(pop.anchorButton.dataset.parentId)?.subtasks;
      if (!pop.anchorButton.isConnected || !tasks) pop.hidePopover();
      else {
        renderTaskList(pop, tasks, t);
        positionTasks(pop);
      }
    }
  }

  // AGY can advance its own view timestamp while a conversation is open in a background window.
  function retainUnseenResults(convs, openId) {
    for (const c of convs) {
      const pending = state.pendingViews.has(c.id);
      if (!pending && c.id !== openId) continue;
      if (c.isArchived || isActiveConv(c) || c.markedAsUnread || state.localViewedMs.get(c.id) >= c.updatedAtMs) {
        state.pendingViews.delete(c.id);
        continue;
      }
      const previous = state.convById.get(c.id);
      const finished = previous && (isActiveConv(previous) || c.stepCount > previous.stepCount);
      if (pending || c.isUnread || previous?.isUnread || finished) {
        state.pendingViews.add(c.id);
        c.isUnread = true;
      }
    }
  }

  const CHAT_VIEWPORT = '[data-testid="conversation-view"] [data-testid="autoscroll-viewport"]';
  const READ_DELAY_MS = 800;
  let reading = null;

  function cancelReading() {
    if (!reading) return;
    clearTimeout(reading.timer);
    reading = null;
  }

  function visibleResult() {
    const id = currentChatId();
    if (!state.pendingViews.has(id) || document.visibilityState !== 'visible' || !document.hasFocus()) return null;
    const viewport = document.querySelector(CHAT_VIEWPORT);
    if (!viewport?.clientHeight || viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > 24) return null;
    return state.convById.get(id);
  }

  function syncReading() {
    const result = visibleResult();
    if (reading && result && reading.id === result.id && reading.updatedAtMs === result.updatedAtMs) return;
    cancelReading();
    if (!result) return;
    const { id, updatedAtMs } = result;
    const timer = setTimeout(() => {
      reading = null;
      const current = visibleResult();
      if (current?.id !== id || current.updatedAtMs !== updatedAtMs) return;
      state.pendingViews.delete(id);
      state.localViewedMs.set(id, Math.max(Date.now(), updatedAtMs));
      requestReactRefresh();
    }, READ_DELAY_MS);
    reading = { id, updatedAtMs, timer };
  }

  function onChatScroll(event) {
    if (event.target.matches?.(CHAT_VIEWPORT)) syncReading();
    if (event.target.closest?.('[data-testid="conversation-list-sidebar"]')) {
      lastListScroll = Date.now();
      stopRowMotion();
      document.getElementById('agy-task-list')?.hidePopover();
    }
  }

  function requestReactRefresh() {
    if (typeof state.triggerRefresh !== 'function') return;
    state.refreshTick += 1;
    const token = `__agy_refresh_${state.refreshTick}`;
    state.triggerRefresh(token);
  }

  function getOptionDimFromRadio(item) {
    if (!item) return null;
    if (item.id === MENU_OPT_ID) return 'topic';
    // AGY 2.43.1 puts customize-group-by-option-* directly on [role="menuitemradio"]; older builds nest it on a child span.
    const ownDim = readGroupByDimFromTestid(item.getAttribute?.('data-testid') || '');
    if (ownDim) return ownDim;
    const span = item.querySelector(GROUP_BY_ANCHOR_SELECTOR);
    return readGroupByDimFromTestid(span?.getAttribute('data-testid') || '');
  }

  function refreshDetectedNativeDim() {
    const radios = document.querySelectorAll('[role="menuitemradio"]');
    for (const r of radios) {
      if (r.id === MENU_OPT_ID) continue;
      const dim = getOptionDimFromRadio(r);
      if (dim && r.getAttribute('aria-checked') === 'true') {
        state.detectedNativeDim = dim;
        return;
      }
    }
    for (const wrap of collectGroupByTriggerWraps(document)) {
      const value = wrap.querySelector('span.ml-auto');
      const valText = (translatedNodes.get(value?.firstChild)?.original || value?.textContent)?.trim().toLowerCase();
      if (valText && NATIVE_TEXT_TO_DIM[valText]) {
        state.detectedNativeDim = NATIVE_TEXT_TO_DIM[valText];
        return;
      }
    }
  }

  function getEffectiveDims() {
    return getEffectiveDimsFromState(state.prefs, state.detectedNativeDim);
  }

  function shouldRenderCustomGrouping() {
    return shouldUseCustomGrouping({ prefs: state.prefs, detectedNativeDim: state.detectedNativeDim });
  }

  function formatSummaryLabel(dims, t) {
    if (!dims.length) return t.labels.none;
    return dims.map(d => t.labels[d] || d).join(' + ');
  }

  function formatRetireLabel(hours, t) {
    return hours === 168 ? (t.retire168h || '7d') : (t.retireHours || '{n}h').replace('{n}', hours);
  }

  function attachMenuHoverHighlight(itemEl, menuBox) {
    itemEl.addEventListener('pointerenter', () => {
      for (const sib of menuBox.querySelectorAll('[data-highlighted]')) {
        if (sib !== itemEl) sib.removeAttribute('data-highlighted');
      }
      itemEl.setAttribute('data-highlighted', '');
    });
    itemEl.addEventListener('pointerleave', () => {
      itemEl.removeAttribute('data-highlighted');
    });
  }

  function syncInboxDisplayMenu(t) {
    const archivedItem = document.querySelector('[data-testid="customize-archived-only"], [data-testid="view-option-archived"]');
    const archivedRow = archivedItem?.closest('[role="menuitemcheckbox"], [role="menuitem"]');
    const menuBox = archivedRow?.parentElement;
    if (!menuBox) return;

    const inboxEnabled = state.prefs.inboxEnabled !== false;
    const retireHours = Number(state.prefs.inboxAutoRetireHours || 24);
    const baseItemCls = OVERLAY_MENU_ITEM_CLS;

    let toggleItem = menuBox.querySelector(`#${MENU_INBOX_TOGGLE_ID}`);
    if (!toggleItem) {
      toggleItem = el('div', baseItemCls);
      toggleItem.id = MENU_INBOX_TOGGLE_ID;
      toggleItem.setAttribute('role', 'menuitemcheckbox');
      toggleItem.setAttribute('tabindex', '-1');
      const lbl = el('span', 'truncate', t.menuInboxTriage);
      toggleItem.appendChild(lbl);
      attachMenuHoverHighlight(toggleItem, menuBox);
      if (archivedRow.nextSibling) menuBox.insertBefore(toggleItem, archivedRow.nextSibling);
      else menuBox.appendChild(toggleItem);
    }
    if (toggleItem.firstChild.textContent !== t.menuInboxTriage) toggleItem.firstChild.textContent = t.menuInboxTriage;
    toggleItem.setAttribute('aria-checked', inboxEnabled ? 'true' : 'false');
    if (inboxEnabled) toggleItem.setAttribute('data-checked', 'true');
    else toggleItem.removeAttribute('data-checked');

    let retireItem = menuBox.querySelector(`#${MENU_INBOX_RETIRE_ID}`);
    if (!retireItem) {
      retireItem = el('div', baseItemCls);
      retireItem.id = MENU_INBOX_RETIRE_ID;
      retireItem.setAttribute('role', 'menuitem');
      retireItem.setAttribute('tabindex', '-1');
      const l = el('span', 'truncate', t.menuAutoRetire);
      const r = el('span', 'ml-auto pl-2 text-muted-foreground tabular-nums', '');
      retireItem.appendChild(l);
      retireItem.appendChild(r);
      attachMenuHoverHighlight(retireItem, menuBox);
      if (toggleItem.nextSibling) menuBox.insertBefore(retireItem, toggleItem.nextSibling);
      else menuBox.appendChild(retireItem);
    }
    retireItem.style.display = inboxEnabled ? '' : 'none';
    if (retireItem.firstChild.textContent !== t.menuAutoRetire) retireItem.firstChild.textContent = t.menuAutoRetire;
    const retireLabel = formatRetireLabel(retireHours, t);
    if (retireItem.lastChild.textContent !== retireLabel) retireItem.lastChild.textContent = retireLabel;

    const compactSingle = state.prefs.compactSingleLine === true;
    let compactSingleItem = menuBox.querySelector(`#${MENU_COMPACT_SINGLE_LINE_ID}`);
    if (!compactSingleItem) {
      compactSingleItem = el('div', baseItemCls);
      compactSingleItem.id = MENU_COMPACT_SINGLE_LINE_ID;
      compactSingleItem.setAttribute('role', 'menuitemcheckbox');
      compactSingleItem.setAttribute('tabindex', '-1');
      compactSingleItem.appendChild(el('span', 'truncate', t.menuCompactSingleLine));
      attachMenuHoverHighlight(compactSingleItem, menuBox);
      if (retireItem.nextSibling) menuBox.insertBefore(compactSingleItem, retireItem.nextSibling);
      else menuBox.appendChild(compactSingleItem);
    }
    if (compactSingleItem.firstChild.textContent !== t.menuCompactSingleLine) compactSingleItem.firstChild.textContent = t.menuCompactSingleLine;
    compactSingleItem.setAttribute('aria-checked', compactSingle ? 'true' : 'false');
    if (compactSingle) compactSingleItem.setAttribute('data-checked', 'true');
    else compactSingleItem.removeAttribute('data-checked');

    let shortcut = menuBox.querySelector('#' + MENU_SHORTCUT_ID);
    if (!shortcut) {
      shortcut = el('button', baseItemCls);
      shortcut.type = 'button';
      shortcut.id = MENU_SHORTCUT_ID;
      shortcut.setAttribute('role', 'menuitem');
      shortcut.append(el('span', 'truncate'), el('span', 'ml-auto pl-2 text-muted-foreground'));
      attachMenuHoverHighlight(shortcut, menuBox);
      compactSingleItem.after(shortcut);
    }
    const keys = state.prefs.attentionShortcut || t.shortcutOff;
    if (shortcut.firstChild.textContent !== t.nextAttention) shortcut.firstChild.textContent = t.nextAttention;
    if (shortcut.lastChild.textContent !== keys) shortcut.lastChild.textContent = keys;
    shortcut.title = t.shortcutHint;

    const mermaidEnabled = state.prefs.mermaidRenderEnabled !== false;
    let mermaidItem = menuBox.querySelector(`#${MENU_MERMAID_RENDER_ID}`);
    if (!mermaidItem) {
      mermaidItem = el('div', baseItemCls);
      mermaidItem.id = MENU_MERMAID_RENDER_ID;
      mermaidItem.setAttribute('role', 'menuitemcheckbox');
      mermaidItem.setAttribute('tabindex', '-1');
      mermaidItem.appendChild(el('span', 'truncate', t.menuMermaidRender));
      attachMenuHoverHighlight(mermaidItem, menuBox);
      shortcut.after(mermaidItem);
    }
    if (mermaidItem.firstChild.textContent !== t.menuMermaidRender) mermaidItem.firstChild.textContent = t.menuMermaidRender;
    mermaidItem.setAttribute('aria-checked', mermaidEnabled ? 'true' : 'false');
    if (mermaidEnabled) mermaidItem.setAttribute('data-checked', 'true');
    else mermaidItem.removeAttribute('data-checked');
  }

  async function updatePrefs(patch) {
    if (patch.inboxEnabled && !state.prefs.inboxUnreadSinceMs) {
      const now = Date.now();
      const enabled = state.prefs.inboxEnabledAtMs || now;
      patch = { ...patch, inboxEnabledAtMs: enabled,
        inboxUnreadSinceMs: Math.max(enabled, now - state.prefs.inboxAutoRetireHours * 3600000) };
    }
    state.prefsSeq += 1;
    const seq = state.prefsSeq;
    state.prefs = { ...state.prefs, ...patch };
    syncOfficialMenus();
    requestReactRefresh();
    requestAnimationFrame(() => { syncRowInboxControls(); syncMermaid(); });
    try {
      const saved = await window.__agyProjectSidebarHost?.setPreferences?.(patch);
      if (state.prefsSeq === seq && saved && typeof saved === 'object' && !saved.offline) {
        state.prefs = { ...state.prefs, ...saved };
        syncOfficialMenus();
        requestReactRefresh();
        requestAnimationFrame(() => { syncRowInboxControls(); syncMermaid(); });
      }
    } catch { /* ignore optimistic fallback */ }
  }

  function setTopicExpanded(topicKey, expanded) {
    if (state.reveal) {
      state.reveal.toggleOps = state.reveal.toggleOps.filter(op =>
        op.toggleKey !== 'col:topic:' + topicKey && op.toggleKey !== 'exp:topic:' + topicKey);
    }
    const keys = new Set(state.prefs.collapsedGroupKeys);
    keys.delete(`${expanded ? 'col' : 'exp'}:topic:${topicKey}`);
    keys.add(`${expanded ? 'exp' : 'col'}:topic:${topicKey}`);
    void updatePrefs({ collapsedGroupKeys: [...keys] });
  }

  function toggleCollapseGroup(toggleKey) {
    const reveal = state.reveal;
    if (reveal?.toggleOps.some(op => op.toggleKey === toggleKey)) {
      reveal.toggleOps = reveal.toggleOps.filter(op => op.toggleKey !== toggleKey);
      requestReactRefresh();
      return;
    }
    const set = new Set(state.prefs.collapsedGroupKeys || []);
    if (set.has(toggleKey)) set.delete(toggleKey);
    else set.add(toggleKey);
    void updatePrefs({ collapsedGroupKeys: [...set] });
  }

  function toggleReadIdleFold(pathKey) {
    if (!pathKey) return;
    const key = topicFoldKey(pathKey);
    if (state.reveal?.readIdleKeys.delete(key)) {
      requestReactRefresh();
      return;
    }
    if (state.expandedReadIdleGroups.has(key)) state.expandedReadIdleGroups.delete(key);
    else state.expandedReadIdleGroups.add(key);
    requestReactRefresh();
  }

  const translatedNodes = new Map();

  function syncSidebarLanguage(t) {
    for (const [node, { original, translated }] of translatedNodes) {
      const owner = node.ownerElement || node;
      if (!t?.nativeSidebar || !owner.isConnected || node.nodeValue !== translated) {
        if (node.nodeValue === translated) node.nodeValue = original;
        translatedNodes.delete(node);
      }
    }
    if (!t?.nativeSidebar) return;
    const statusLabels = { Blocked: t.statusBlocked, 'In Progress': t.statusInProgress, Idle: t.statusIdle };
    const translate = node => {
      const original = node.nodeValue;
      const dim = NATIVE_TEXT_TO_DIM[original.toLowerCase()];
      const translated = dim ? t.labels[dim] : statusLabels[original] || t.nativeSidebar[original];
      if (typeof translated !== 'string' || original === translated) return;
      translatedNodes.set(node, { original, translated });
      node.nodeValue = translated;
    };
    const controls = [
      '[data-testid="new-conversation-button"] > span.truncate',
      '[data-testid="automations-button"] > span.truncate',
      '[data-testid="plugins-button"] > span.truncate',
      '[data-testid="settings-button"] > span.truncate',
      '[data-testid="conversation-list-sidebar"] [data-testid="section-header"] h2 span.truncate',
      '[data-testid="customize-sidebar-menu"]',
    ];
    if (!shouldRenderCustomGrouping() && state.detectedNativeDim === 'status') {
      controls.push('[data-testid="conversation-list-sidebar"] [data-testid="project-header"] .truncate');
    }
    for (const control of document.querySelectorAll(controls.join(','))) {
      const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) translate(walker.currentNode);
    }
    const sidebar = document.querySelector('[data-testid="conversation-list-sidebar"]')?.closest('.bg-sidebar');
    if (!sidebar) return;
    for (const control of sidebar.querySelectorAll('button[aria-label], [data-testid="status-icon-stack"] [aria-label]')) {
      translate(control.getAttributeNode('aria-label'));
    }
  }

  function syncOfficialMenus() {
    refreshDetectedNativeDim();
    const t = getI18n(state.prefs.language);
    syncSidebarLanguage(t);
    syncInboxDisplayMenu(t);
    const dims = getEffectiveDims();
    const customActive = shouldRenderCustomGrouping();

    for (const wrap of collectGroupByTriggerWraps(document)) {
      const valSpan = wrap.querySelector('span.ml-auto');
      if (!valSpan) continue;
      if (customActive) {
        wrap.setAttribute('data-agy-req-groupby', 'true');
        valSpan.setAttribute('data-agy-req-label', formatSummaryLabel(dims, t));
      } else {
        wrap.removeAttribute('data-agy-req-groupby');
        valSpan.removeAttribute('data-agy-req-label');
      }
    }

    const projOptLabel = queryGroupByOption(document, 'project');
    const projItem = projOptLabel?.closest('[role="menuitemradio"]');
    let groupBox = projItem?.parentElement || null;
    if (!groupBox) {
      groupBox = queryGroupByOption(document, 'status')?.closest('[role="menuitemradio"]')?.parentElement || null;
    }
    if (!reportGroupByAnchor(Boolean(groupBox), 'syncOfficialMenus')) return;

    groupBox.classList.add(MANAGED_GROUP_CLASS);

    let reqItem = groupBox.querySelector(`#${MENU_OPT_ID}`);
    if (!reqItem) {
      reqItem = el(
        'div',
        'agy-overlay-item group w-full pr-2 pl-2 text-left text-compact cursor-pointer outline-none no-focus-ring transition-colors select-none flex items-center rounded-md py-1 gap-1.5 text-secondary-foreground justify-between',
      );
      reqItem.id = MENU_OPT_ID;
      reqItem.setAttribute('role', 'menuitemradio');
      reqItem.setAttribute('tabindex', '-1');

      const labelOuter = el('span', 'min-w-0 truncate');
      const labelInner = el('span', '', t.labels.topic || t.topicGroup);
      labelInner.setAttribute('data-testid', 'customize-group-by-option-topic');
      labelOuter.appendChild(labelInner);
      reqItem.appendChild(labelOuter);

      reqItem.addEventListener('pointerenter', () => {
        for (const sib of groupBox.querySelectorAll('[role="menuitemradio"][data-highlighted]')) {
          if (sib !== reqItem) sib.removeAttribute('data-highlighted');
        }
        reqItem.setAttribute('data-highlighted', '');
      });
      reqItem.addEventListener('pointerleave', () => {
        reqItem.removeAttribute('data-highlighted');
      });

      if (projItem.nextSibling) groupBox.insertBefore(reqItem, projItem.nextSibling);
      else groupBox.appendChild(reqItem);
    }

    const showOrder = dims.length >= 2;
    for (const radio of groupBox.querySelectorAll('[role="menuitemradio"]')) {
      const optDim = getOptionDimFromRadio(radio);
      if (!optDim) continue;
      const isChecked = optDim === 'none' ? dims.length === 0 : dims.includes(optDim);
      if (isChecked) {
        radio.setAttribute('data-agy-checked', 'true');
        if (radio.id === MENU_OPT_ID) radio.setAttribute('aria-checked', 'true');
        if (showOrder && optDim !== 'none') {
          radio.setAttribute('data-agy-order', String(dims.indexOf(optDim) + 1));
        } else {
          radio.removeAttribute('data-agy-order');
        }
      } else {
        radio.removeAttribute('data-agy-checked');
        radio.removeAttribute('data-agy-order');
        if (radio.id === MENU_OPT_ID) radio.setAttribute('aria-checked', 'false');
      }
    }
  }

  function protoTsMs(ts) {
    if (!ts) return 0;
    const sec = Number(ts.seconds || 0);
    if (!Number.isFinite(sec) || sec <= 0) return 0;
    const nanos = Number(ts.nanos || 0);
    return sec * 1000 + (Number.isFinite(nanos) ? Math.floor(nanos / 1e6) : 0);
  }

  function basenameUri(uri) {
    if (!uri || typeof uri !== 'string') return '';
    try {
      const clean = uri.replace(/\/+$/, '');
      const parts = clean.split('/');
      return decodeURIComponent(parts[parts.length - 1] || '');
    } catch {
      return '';
    }
  }

  function computeLiveUnread(sum, {
    updatedAtMs = 0,
    pendingAnn = null,
    localLastViewedSec = 0,
    localViewedMs = 0,
  } = {}) {
    if (!sum || sum.offlineRemoteControlCache) return { isUnread: false, markedAsUnread: false };
    const ann = pendingAnn && typeof pendingAnn === 'object'
      ? { ...(sum.annotations || {}), ...pendingAnn }
      : (sum.annotations || {});
    const markedAsUnread = Boolean(ann.markedAsUnread);
    if (ann.archived || sum.notFullyIdle) return { isUnread: false, markedAsUnread };
    if (markedAsUnread) return { isUnread: true, markedAsUnread: true };
    const viewedAtMs = Math.max(protoTsMs(ann.lastUserViewTime), localLastViewedSec * 1000, localViewedMs);
    const isUnread = (protoTsMs(sum.lastModifiedTime) || updatedAtMs) > viewedAtMs;
    return { isUnread, markedAsUnread: false };
  }

  function readLiveE3cState(uMcFiber) {
    // 1. Antigravity 2.43.1+ keeps live summaries, pending annotations and local view times in Redux.
    let rf = uMcFiber;
    let rHops = 0;
    while (rf && rHops < 40) {
      let dep = rf.dependencies?.firstContext;
      while (dep) {
        const store = dep.memoizedValue?.store;
        if (store && typeof store.getState === 'function') {
          try {
            const st = store.getState();
            const rawSummaries = st?.trajectorySummaries?.summaries;
            if (rawSummaries && typeof rawSummaries === 'object' && !Array.isArray(rawSummaries)) {
              const summaries = [];
              for (const [cascadeId, summary] of Object.entries(rawSummaries)) {
                if (cascadeId && summary && typeof summary === 'object') {
                  summaries.push({ cascadeId, summary });
                }
              }
              if (summaries.length > 0) {
                const projectsById = new Map();
                const rawProjects = st?.sidebarProjects?.projects;
                if (Array.isArray(rawProjects)) {
                  for (const p of rawProjects) {
                    if (p?.id) projectsById.set(p.id, p);
                  }
                }
                return {
                  summaries,
                  projectsById,
                  localLastViewedTimes: st?.conversation?.localLastViewedTimes || null,
                  pendingAnnotations: st?.trajectorySummaries?.pendingAnnotations || null,
                  pendingWorking: st?.trajectorySummaries?.pendingWorking || null,
                };
              }
            }
          } catch { /* boundary: fall through to legacy hook scan */ }
        }
        dep = dep.next;
      }
      rf = rf.return;
      rHops += 1;
    }

    let f = uMcFiber?.return;
    let e3c = null;
    let hops = 0;
    while (f && hops < 30) {
      if (typeof f.type === 'function' && f.type.toString().includes('section-pinned')) {
        e3c = f;
        break;
      }
      f = f.return;
      hops += 1;
    }

    const scanFiberState = fiber => {
      let summaries = null;
      const projectsById = new Map();
      let ms = fiber?.memoizedState;
      let guard = 0;
      while (ms && guard < 120) {
        const raw = ms.memoizedState;
        const val = Array.isArray(raw) && raw.length === 2 && Array.isArray(raw[1]) ? raw[0] : raw;
        if (Array.isArray(val) && val.length > 0 && val[0] && typeof val[0] === 'object') {
          if (typeof val[0].cascadeId === 'string' && val[0].summary && typeof val[0].summary === 'object') {
            if (!summaries || val.length >= summaries.length) summaries = val;
          } else if (val[0].project && typeof val[0].project.id === 'string') {
            for (const p of val) {
              if (p?.project?.id) projectsById.set(p.project.id, p.project);
            }
          }
        }
        ms = ms.next;
        guard += 1;
      }
      return { summaries, projectsById };
    };

    if (e3c) {
      const res = scanFiberState(e3c);
      if (res.summaries) return res;
    }

    let cur = uMcFiber?.return;
    let curHops = 0;
    let bestSummaries = null;
    const mergedProjects = new Map();
    while (cur && curHops < 30) {
      const { summaries, projectsById } = scanFiberState(cur);
      if (summaries && (!bestSummaries || summaries.length >= bestSummaries.length)) {
        bestSummaries = summaries;
      }
      for (const [k, v] of projectsById.entries()) {
        if (!mergedProjects.has(k)) mergedProjects.set(k, v);
      }
      cur = cur.return;
      curHops += 1;
    }
    return { summaries: bestSummaries, projectsById: mergedProjects };
  }

  function nativeStatusGroupFromGroupId(groupId) {
    if (groupId === 'status-blocked') return 'blocked';
    if (groupId === 'status-in-progress') return 'in_progress';
    if (groupId === 'status-idle') return 'idle';
    return '';
  }

  function toggleInboxCompactExpand(state, expanded = !state.expandedInboxCompact) {
    const next = Boolean(expanded);
    if (state.reveal) state.reveal.inboxCompactExpand = false;
    if (state.expandedInboxCompact === next) return false;
    state.expandedInboxCompact = next;
    return true;
  }

  // boundary: 原生 row 是实时信号，SQLite 快照约 1.5s 滞后。blocked/in_progress 一律提升；
  // 原生明确 idle 时只压掉 notFullyIdle 撑起的活跃，显式 blocked（WAITING）保留。
  function resolveLiveStatusGroup(conv, nativeStatus) {
    if (nativeStatus === 'blocked' || nativeStatus === 'in_progress') return nativeStatus;
    const baseGroup = getStatusGroup(conv);
    if (nativeStatus === 'idle' && conv.notFullyIdle === true
      && !Number(conv.backgroundTaskCount || 0) && !conv.hasRunningSubagents
      && baseGroup === 'in_progress') return 'idle';
    return baseGroup;
  }

  function waitingDetails(sum) {
    const step = sum.waitingSteps?.[0]?.step;
    if (!step) return null;
    const interaction = step.requestedInteraction?.interaction ?? step.step;
    const kind = interaction?.case;
    const question = kind === 'askQuestion' ? interaction.value?.questions?.[0]?.question
      : kind === 'elicitation' ? interaction.value?.message : '';
    const approval = ['permission', 'filePermission', 'approvalInteraction'].includes(kind);
    const answer = kind === 'askQuestion' || kind === 'elicitation';
    return {
      reason: approval ? 'approval' : answer ? 'answer' : null,
      question: question?.trim().slice(0, 160),
      since: protoTsMs(step.metadata?.viewableAt) || protoTsMs(step.metadata?.createdAt),
    };
  }

  function waitLabel(wait, t) {
    if (wait?.reason === 'approval') return t.waitApproval;
    if (wait?.reason === 'answer') return t.waitAnswer;
    return t.statusBlocked;
  }

  function waitTooltip(wait, t) {
    const minutes = wait?.since ? Math.max(0, Math.floor((Date.now() - wait.since) / 60000)) : 0;
    const duration = minutes >= 60 ? t.waitHours.replace('{n}', Math.floor(minutes / 60))
      : minutes ? t.waitMinutes.replace('{n}', minutes) : '';
    return [waitLabel(wait, t), wait?.source, wait?.question, duration].filter(Boolean).join(' · ');
  }

  function summaryStatus(sum, pending) {
    if (sum.waitingSteps?.length) return 'blocked';
    return sum.notFullyIdle || sum.backgroundTaskCount > 0 || sum.hasRunningSubagents
      || pending || sum.status === 2 || sum.status === 4 ? 'in_progress' : 'idle';
  }

  function attachSubtasks(convs, children) {
    const rank = { blocked: 0, in_progress: 1, idle: 2 };
    for (const root of convs) {
      if (!children.has(root.id)) continue;
      const tasks = [...children.get(root.id)];
      for (const child of tasks) {
        if (children.has(child.id)) tasks.push(...children.get(child.id));
      }
      tasks.sort((a, b) => rank[a.statusGroup] - rank[b.statusGroup]);
      root.subtasks = tasks;
      if (root.statusGroup !== 'blocked' && tasks[0].statusGroup === 'blocked') {
        root.wait = { ...tasks[0].wait, source: tasks[0].title };
      }
      if (rank[tasks[0].statusGroup] < rank[root.statusGroup]) {
        root.statusGroup = tasks[0].statusGroup;
        root.status = 'running';
      }
    }
  }

  function buildLiveConversations(uMcFiber, nativeItems, archivedOnly, nativeSettings = {}) {
    const collectorMap = new Map();
    for (const c of state.tree.conversations || []) {
      collectorMap.set(c.id, c);
    }

    const activeFilters = nativeSettings?.activeFilters || [];
    const visibleRowIds = new Set();
    const nativeStatusById = new Map();
    for (const it of nativeItems || []) {
      if (it?.type !== 'row') continue;
      const nativeStatus = nativeStatusGroupFromGroupId(it.groupId);
      const key = it.cascadeId || it.id;
      if (nativeStatus && key) nativeStatusById.set(key, nativeStatus);
    }
    let hasCollapseOrShowMore = false;
    for (const it of nativeItems || []) {
      if (it?.type === 'row' && (it.cascadeId || it.id)) {
        visibleRowIds.add(it.cascadeId || it.id);
      } else if (it?.type === 'show-more' || (it?.type === 'header' && it.isCollapsed)) {
        hasCollapseOrShowMore = true;
      }
    }
    const useExactVisibleFilter = activeFilters.length > 0 && !hasCollapseOrShowMore;
    const nowMs = Date.now();

    const {
      summaries,
      projectsById,
      localLastViewedTimes = null,
      pendingAnnotations = null,
      pendingWorking = null,
    } = readLiveE3cState(uMcFiber);
    if (!summaries || !summaries.length) {
      const fallbackList = [];
      for (const c of collectorMap.values()) {
        if (archivedOnly ? !c.isArchived : c.isArchived) continue;
        if (useExactVisibleFilter && !visibleRowIds.has(c.id)) continue;
        if (!useExactVisibleFilter && activeFilters.length > 0 && !matchesNativeFilter(c, null, activeFilters, visibleRowIds, nowMs)) {
          continue;
        }
        const statusGroup = resolveLiveStatusGroup(c, nativeStatusById.get(c.id));
        fallbackList.push({
          ...c,
          statusGroup,
          status: statusGroup === 'idle' ? 'idle' : 'running',
          isUnread: Boolean(c.isUnread) && !(state.localViewedMs.get(c.id) >= c.updatedAtMs),
        });
      }
      return fallbackList;
    }

    const merged = [];
    const children = new Map();
    const seen = new Set();
    for (const entry of summaries) {
      const id = entry?.cascadeId;
      const sum = entry?.summary;
      if (!id || !sum || seen.has(id)) continue;
      seen.add(id);

      if (sum.killed) continue;
      const meta = sum.trajectoryMetadata || {};
      if (meta.isBattleModeFork || meta.sourceMetadata?.hideFromConversationList
        || sum.trajectoryType === 3 || sum.trajectoryType === 5) continue;
      const pendingAnn = pendingAnnotations && typeof pendingAnnotations === 'object' ? pendingAnnotations[id] : null;
      const ann = pendingAnn && typeof pendingAnn === 'object' ? { ...(sum.annotations || {}), ...pendingAnn } : (sum.annotations || {});
      if (Array.isArray(ann.tags) && ann.tags.includes('coordinator')) continue;

      const parent = meta.parentConversationId;
      if (parent || meta.subagentSpec) {
        if (parent && meta.subagentSpec && !ann.archived && !archivedOnly) {
          if (!children.has(parent)) children.set(parent, []);
          children.get(parent).push({
            id, title: String(ann.title || sum.summary || meta.subagentSpec.role || '').trim(),
            statusGroup: summaryStatus(sum, pendingWorking?.[id]),
            wait: waitingDetails(sum),
          });
        }
        continue;
      }

      const base = collectorMap.get(id);
      const isArchived = Boolean(ann.archived) || Boolean(base?.isArchived);
      if (archivedOnly ? !isArchived : isArchived) continue;

      const updatedAtMs = protoTsMs(sum.lastModifiedTime) || base?.updatedAtMs || 0;
      const userInputAtMs = protoTsMs(sum.lastUserInputTime) || base?.userInputAtMs || 0;
      if (collectorMap.size > 0 && !base && meta.nestingDepth && meta.nestingDepth > 0) continue;

      const statusGroup = summaryStatus(sum, pendingWorking?.[id]);

      const { isUnread, markedAsUnread } = computeLiveUnread(sum, {
        updatedAtMs,
        pendingAnn,
        localLastViewedSec: Number(localLastViewedTimes?.[id] || 0),
        localViewedMs: state.localViewedMs.get(id) || 0,
      });

      const rawProjectId = meta.projectId && meta.projectId !== 'outside-of-project' ? meta.projectId : '';
      const liveProj = rawProjectId ? projectsById.get(rawProjectId) : null;
      const projectKey = base?.projectKey || rawProjectId || '__unassigned__';
      const projectName = base?.projectName || liveProj?.name || null;
      const isUnassigned = base ? base.isUnassigned : !liveProj;
      const wsUri = meta.workspaceUris?.[0] || sum.workspaces?.[0]?.workspaceFolderAbsoluteUri || '';
      const repoName = base?.repoName || basenameUri(wsUri) || projectName || '';
      const envKind = base?.envKind || (/(?:vscode-remote|ssh|https?):\/\//i.test(wsUri) ? 'cloud' : 'local');
      const rawTitle = ann.title || sum.summary || base?.title || 'Untitled';
      const title = String(rawTitle).replace(/\s+/g, ' ').trim();
      const groupId = String(ann.groupId || sum.groupId || base?.groupId || '').trim();

      const convObj = {
        id,
        title,
        status: statusGroup === 'idle' ? 'idle' : 'running',
        stepCount: sum.stepCount,
        statusGroup,
        wait: waitingDetails(sum),
        isUnread,
        markedAsUnread,
        isArchived,
        updatedAtMs,
        userInputAtMs,
        projectKey,
        projectName,
        isUnassigned,
        repoName,
        envKind,
        groupId,
        ...(base?.reqSource === 'group_id' ? { reqSource: base.reqSource, reqKey: base.reqKey, reqLabel: base.reqLabel, reqKind: base.reqKind } : {}),
      };

      if (useExactVisibleFilter && !visibleRowIds.has(id)) continue;
      if (!useExactVisibleFilter && activeFilters.length > 0 && !matchesNativeFilter(convObj, entry, activeFilters, visibleRowIds, nowMs)) {
        continue;
      }

      merged.push(convObj);
    }

    if (collectorMap.size > 0) {
      for (const rawItem of nativeItems || []) {
        if (rawItem.type !== 'row' || !rawItem.cascadeId || seen.has(rawItem.cascadeId)) continue;
        const base = collectorMap.get(rawItem.cascadeId);
        if (base) {
          seen.add(rawItem.cascadeId);
          merged.push({
            ...base,
            statusGroup: getStatusGroup(base),
            isUnread: Boolean(base.isUnread) && !(state.localViewedMs.get(base.id) >= base.updatedAtMs),
            markedAsUnread: Boolean(base.markedAsUnread),
          });
        }
      }
    }

    attachSubtasks(merged, children);
    return merged;
  }


  function detectReactElementType(rawItems, customHeaderRenderer) {
    for (const it of rawItems || []) {
      if (it?.icon?.$$typeof) {
        reactElemType = it.icon.$$typeof;
        return;
      }
    }
    const hdr = (rawItems || []).find(it => it?.type === 'header');
    if (hdr && typeof customHeaderRenderer === 'function') {
      try {
        const elOut = customHeaderRenderer(hdr);
        if (elOut?.$$typeof) reactElemType = elOut.$$typeof;
      } catch { /* ignore */ }
    }
  }

  function h(type, props, ...children) {
    const flatChildren = children.length === 0 ? undefined : (children.length === 1 ? children[0] : children);
    return {
      $$typeof: reactElemType,
      type,
      key: props?.key ?? null,
      ref: null,
      props: flatChildren !== undefined ? { ...(props || {}), children: flatChildren } : { ...(props || {}) },
      _owner: null,
    };
  }

  function svgReactIcon(pathD, size = 16, className = '') {
    return h(
      'svg',
      {
        viewBox: '0 -960 960 960',
        width: size,
        height: size,
        fill: 'currentColor',
        className,
        style: { flexShrink: 0 },
        'aria-hidden': 'true',
      },
      h('path', { d: pathD }),
    );
  }

  function makeHeaderActions(item, bgCls, deps = null) {
    const t = deps?.t || getI18n(state.prefs.language);
    const prefs = deps?.prefs || state.prefs;
    const buttons = [];
    const unreadIds = Array.isArray(item?._agyUnreadIds) ? item._agyUnreadIds : [];
    const inbox = item?._agyInboxKind === 'inbox';
    if (!inbox && unreadIds.length) {
      buttons.push(h(
        'button',
        {
          key: 'mark-read',
          type: 'button',
          'data-testid': 'agy-group-mark-read',
          'data-agy-group-id': item.id,
          title: t.markGroupRead,
          'aria-label': t.markGroupRead,
          onPointerDown: ev => ev.stopPropagation(),
          onMouseDown: ev => ev.stopPropagation(),
          onClick: ev => {
            ev.preventDefault();
            ev.stopPropagation();
            handleMarkGroupAsRead(unreadIds, item.label);
          },
          className: `agy-group-mark-read-btn ${bgCls}`,
        },
        svgReactIcon(ICON_PATHS.done_all, 14),
      ));
    }
    const readIds = inbox ? inboxReadIds(item) : [];
    if (readIds.length) {
      const label = t.settleReadInbox + ' · ' + readIds.length;
      buttons.push(h(
        'button',
        {
          key: 'settle-read',
          type: 'button',
          'data-testid': 'agy-inbox-settle-read',
          'data-agy-group-id': item.id,
          title: label,
          'aria-label': label,
          onPointerDown: ev => ev.stopPropagation(),
          onMouseDown: ev => ev.stopPropagation(),
          onClick: ev => {
            ev.preventDefault();
            ev.stopPropagation();
            settleInboxItems(readIds, true);
          },
          className: `agy-group-mark-read-btn agy-group-settle-read-btn ${bgCls}`,
        },
        svgReactIcon(ICON_PATHS.check, 14),
      ));
    }
    if (item?._agyInboxKind === 'inbox' && (Number(item?.count) > 1 || prefs.inboxCompactLatest === true)) {
      buttons.push(h(
        'button',
        {
          key: 'inbox-compact-toggle',
          type: 'button',
          'data-testid': 'agy-inbox-compact-toggle',
          'data-agy-group-id': item.id,
          'data-agy-active': prefs.inboxCompactLatest === true ? '1' : '0',
          title: t.inboxCompactToggle,
          'aria-label': t.inboxCompactToggle,
          onPointerDown: ev => ev.stopPropagation(),
          onMouseDown: ev => ev.stopPropagation(),
          onClick: ev => {
            ev.preventDefault();
            ev.stopPropagation();
            toggleInboxCompactExpand(state, false);
            void updatePrefs({ inboxCompactLatest: !(state.prefs.inboxCompactLatest === true) });
            requestReactRefresh();
          },
          className: `agy-group-mark-read-btn agy-inbox-compact-toggle-btn ${bgCls}`,
        },
        svgReactIcon(ICON_PATHS.inbox, 14),
      ));
    }

    const topicKey = item?._agyKind === 'req-header' ? String(item?._agyTopicKey || '') : '';
    if (topicKey && !isPendingTopicKey(topicKey)) {
      const pinnedNow = (Array.isArray(prefs.pinnedTopics) ? prefs.pinnedTopics : []).includes(topicKey);
      buttons.push(h(
        'button',
        {
          key: 'topic-pin',
          type: 'button',
          'data-testid': 'agy-topic-pin-btn',
          'data-agy-topic-key': topicKey,
          'data-pinned': pinnedNow ? 'true' : 'false',
          title: pinnedNow ? (t.topicMenuUnpin || 'Unpin topic') : (t.topicMenuPin || 'Pin topic'),
          'aria-label': pinnedNow ? (t.topicMenuUnpin || 'Unpin topic') : (t.topicMenuPin || 'Pin topic'),
          onPointerDown: ev => ev.stopPropagation(),
          onMouseDown: ev => ev.stopPropagation(),
          onClick: ev => {
            ev.preventDefault();
            ev.stopPropagation();
            (deps?.pinTopicGroup || pinTopicGroup)(topicKey);
          },
          className: `agy-group-mark-read-btn agy-group-topic-pin-btn ${bgCls}`,
        },
        svgReactIcon(ICON_PATHS.push_pin, 14),
      ));
    }
    if (!buttons.length) return null;
    return h('span', { className: `agy-group-header-actions ${bgCls}` }, ...buttons);
  }

  function renderUngroupedHeaderElement(item, bgCls) {
    const padLeft = 4 + Math.min(Math.max(item._agyDepth ?? 1, 1), 3) * 14;
    const countEl = item.isCollapsed && (item._agyUnread || 0) > 0
      ? h(
          'span',
          { className: 'agy-header-right-meta ml-2 shrink-0 inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums' },
          h('span', { className: 'agy-native-unread', title: getI18n(state.prefs.language).unread }),
          h('span', null, String(item.count ?? '')),
        )
      : h(
          'span',
          { className: 'agy-header-right-meta ml-2 shrink-0 text-xs text-muted-foreground opacity-60 tabular-nums' },
          String(item.count ?? ''),
        );
    return h(
      'div',
      { className: 'relative w-full group/header agy-group-header agy-ungrouped-header' },
      h(
        'button',
        {
          type: 'button',
          'data-agy-ungrouped-header': item._agyToggleKey,
          'aria-expanded': !item.isCollapsed,
          style: { paddingLeft: `${padLeft}px` },
          onClick: ev => {
            ev.stopPropagation();
            toggleCollapseGroup(item._agyToggleKey);
          },
          className: `agy-native-ungrouped-btn ${item.isCollapsed ? 'is-collapsed ' : ''}flex items-center pr-2.5 py-1.5 rounded-lg select-none cursor-pointer w-full border-none outline-none text-left text-muted-foreground hover:bg-muted hover:text-secondary-foreground ${bgCls}`,
        },
        h(
          'span',
          { className: 'inline-flex items-center gap-1.5 min-w-0 flex-1' },
          h('span', { className: 'agy-req-chev shrink-0' }, svgReactIcon(ICON_PATHS.chevron, 14)),
          h('span', { className: 'truncate' }, item.label),
        ),
        countEl,
      ),
    );
  }

  function collapsedActivity(item, t) {
    if (!item.isCollapsed) return null;
    if (item._agyBlocked) return h('span', { className: 'agy-activity agy-waiting' }, t.topicBlocked.replace('{n}', item._agyBlocked));
    if (item._agyRunning) return h('span', { className: 'agy-activity' }, t.topicRunning.replace('{n}', item._agyRunning));
    return null;
  }

  function topicSummary(key, t) {
    const cluster = state.topicSummaries.get(key);
    if (!cluster) return '';
    const latest = latestConversation(cluster.items);
    return [
      t.topicBlocked.replace('{n}', cluster.blockedCount),
      t.topicRunning.replace('{n}', cluster.runningCount),
      t.topicUnread.replace('{n}', cluster.unreadIds.length),
    ].join(' · ') + '\n' + [t.topicLatest, formatRelativeTime(latest.updatedAtMs, t), latest.title].filter(Boolean).join(' · ');
  }

  function makeTopicStats(item, t, heldNote) {
    const key = item._agyTopicKey;
    if (!key || isPendingTopicKey(key)) return null;
    const total = (t.topicCount || '{n}').replace('{n}', item._agyTotal);
    const unread = item._agyUnreadIds.length;
    const running = item._agyRunning;
    const details = [
      total,
      running && (t.topicRunning || '{n} running').replace('{n}', running),
      item._agyBlocked && (t.topicBlocked || '{n} blocked').replace('{n}', item._agyBlocked),
      unread && (t.topicUnread || '{n} unread').replace('{n}', unread),
      heldNote,
      !running && !item._agyBlocked && !unread && t.topicGroupIdle,
      formatRelativeTime(item._agyLatestMs, t),
      t.topicMenuMore || 'Topic actions',
    ].filter(Boolean).join(' · ');
    return h('button', {
      type: 'button',
      className: 'agy-topic-stats',
      'data-testid': TOPIC_HEADER_MENU_BTN_TESTID,
      'data-agy-topic-key': key,
      'aria-haspopup': 'menu',
      'aria-label': [item.label, details].join(' · '),
      title: details,
      onClick: ev => {
        ev.stopPropagation();
        toggleTopicHeaderMenu(ev.currentTarget, item);
      },
    },
    item.isCollapsed && unread > 0 ? h('span', { className: 'agy-native-unread', title: t.unread }) : null,
    collapsedActivity(item, t),
    h('span', null, total));
  }

  function renderCustomHeaderElement(item, surface) {
    const isBg = surface === 'background';
    const bgCls = isBg ? 'bg-background' : 'bg-sidebar';
    if (item._agyKind === 'ungrouped-header') {
      return renderUngroupedHeaderElement(item, bgCls);
    }
    const t = getI18n(state.prefs.language);
    const markReadBtn = makeHeaderActions(item, bgCls);

    if (item._agyKind === 'req-header') {
      const padLeft = 4 + Math.min(Math.max(item._agyDepth ?? 1, 1), 3) * 14;
      const inPinnedSection = String(item._agyToggleKey || '').includes('pinned-topics/');
      const heldNote = item._agyHeldDone > 0 && t.topicGroupHeld
        ? String(t.topicGroupHeld).replace('{n}', String(item._agyHeldDone))
        : '';
      return h(
        'div',
        {
          className: 'relative w-full group/header agy-group-header agy-topic-header',
          onContextMenu: ev => {
            const key = item._agyTopicKey;
            if (!key || isPendingTopicKey(key) || ev.target.closest('input')) return;
            ev.preventDefault();
            ev.stopPropagation();
            openTopicHeaderMenu(ev.currentTarget, key, item.label, item._agyToggleKey, ev);
          },
        },
        h(
          'button',
          {
            type: 'button',
            'data-agy-req-header': item._agyToggleKey,
            'aria-expanded': !item.isCollapsed,
            title: !isBg && !isPendingTopicKey(item._agyTopicKey)
              ? topicSummary(item._agyTopicKey, t) || heldNote : heldNote,
            style: { paddingLeft: `${padLeft}px` },
            onClick: ev => {
              ev.stopPropagation();
              setTopicExpanded(item._agyTopicKey, item.isCollapsed);
            },
            className: `agy-native-req-btn ${item.isCollapsed ? 'is-collapsed ' : ''}flex items-center pr-2.5 py-1.5 rounded-lg select-none cursor-pointer w-full border-none outline-none text-left text-muted-foreground hover:bg-muted hover:text-secondary-foreground ${bgCls}`,
          },
          h(
            'span',
            { className: 'inline-flex items-center gap-1.5 min-w-0 flex-1' },
            h('span', { className: 'agy-req-chev shrink-0' }, svgReactIcon(ICON_PATHS.chevron, 14)),
            item._agyTopicKey && isTopicPinned(item._agyTopicKey) && !inPinnedSection
              ? h('span', {
                  className: 'agy-topic-pinned-badge shrink-0',
                  'data-testid': 'agy-topic-pinned-badge',
                }, t.topicPinnedBadge || 'Pinned')
              : null,
            state.topicRenaming?.phase === 'naming' && item._agyToggleKey === state.topicRenaming.toggleKey
              ? h('input', {
                  type: 'text',
                  className: 'agy-topic-inline-input agy-topic-rename-input',
                  'aria-label': t.topicMenuEdit || 'Rename topic',
                  placeholder: t.topicMenuEdit || 'Rename topic',
                  defaultValue: state.topicRenaming.draft,
                  maxLength: 160,
                  autoFocus: true,
                  onPointerDown: ev => ev.stopPropagation(),
                  onMouseDown: ev => ev.stopPropagation(),
                  onClick: ev => ev.stopPropagation(),
                  onInput: ev => {
                    state.topicRenaming = { ...state.topicRenaming, draft: normalizeTopicName(ev?.target?.value) };
                  },
                  onKeyDown: ev => {
                    if (ev.key === 'Enter') {
                      ev.preventDefault();
                      ev.stopPropagation();
                      commitTopicRenaming();
                    } else if (ev.key === 'Escape') {
                      ev.preventDefault();
                      ev.stopPropagation();
                      cancelTopicRenaming();
                    }
                  },
                  onBlur: () => {
                    if (shouldIgnoreTopicNamingBlur({
                      nowMs: Date.now(),
                      phase: state.topicRenaming?.phase,
                      graceUntilMs: state.namingBlurGraceUntilMs,
                    })) {
                      focusTopicNamingInput();
                      return;
                    }
                    cancelTopicRenaming();
                  },
                })
              : state.topicNaming?.phase === 'naming' && item._agyTopicKey === PENDING_TOPIC_KEY
                ? h('input', {
                    type: 'text',
                    className: 'agy-topic-inline-input',
                    'aria-label': t.ctxTopicInlinePlaceholder,
                    placeholder: t.ctxTopicInlinePlaceholder,
                    defaultValue: state.topicNaming.draft,
                    maxLength: 160,
                    autoFocus: true,
                    onPointerDown: ev => ev.stopPropagation(),
                    onMouseDown: ev => ev.stopPropagation(),
                    onClick: ev => ev.stopPropagation(),
                    onInput: ev => {
                      const res = transitionTopicNaming(state.topicNaming, { type: 'draft', value: ev?.target?.value });
                      state.topicNaming = res.state;
                    },
                    onKeyDown: ev => {
                      if (ev.key === 'Enter') {
                        ev.preventDefault();
                        ev.stopPropagation();
                        commitTopicNaming();
                      } else if (ev.key === 'Escape') {
                        ev.preventDefault();
                        ev.stopPropagation();
                        cancelTopicNaming();
                      }
                    },
                    onBlur: () => {
                      if (shouldIgnoreTopicNamingBlur({
                        nowMs: Date.now(),
                        phase: state.topicNaming?.phase,
                        graceUntilMs: state.namingBlurGraceUntilMs,
                      })) {
                        focusTopicNamingInput();
                        return;
                      }
                      cancelTopicNaming();
                    },
                  })
                : h('span', { className: 'truncate text-[12.5px] font-medium' }, item.label),
          ),
        ),
        markReadBtn,
        item._agyFoldKey
          ? h('button', {
              type: 'button',
              className: 'agy-header-fold-btn',
              'data-agy-fold-key': item._agyFoldKey,
              'aria-expanded': Boolean(item._agyFoldExpanded),
              onClick: ev => {
                ev.stopPropagation();
                toggleReadIdleFold(item._agyFoldKey);
              },
            }, item._agyFoldLabel)
          : null,
        makeTopicStats(item, t, heldNote),
      );
    }

    const padLeft = 4 + Math.min(item._agyDepth || 0, 4) * 14;
    const iconPath = ICON_PATHS[item._agyIconName] || ICON_PATHS.folder;
    const dueIds = item._agyDueIds;
    const dueLabel = dueIds && t.dueCount.replace('{n}', dueIds.length);
    const dueAction = dueIds?.length > 1 ? t.openDue : t.reminderDue;
    const activity = collapsedActivity(item, t);
    const topRightEl = h(
      'span',
      { className: 'agy-header-right-meta ml-2 shrink-0 inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums' },
      item._agyUnread > 0 ? h('span', { className: 'agy-native-unread', title: t.unread }) : null,
      activity,
      h('span', { className: 'opacity-70' }, String(item.count ?? '')),
    );
    return h(
      'div',
      {
        className: 'relative w-full group/header agy-group-header',
        onContextMenu: item._agyInboxKind === 'inbox' ? ev => openInboxMenu(ev, item, t) : undefined,
      },
      h(
        'button',
        {
          type: 'button',
          'data-agy-top-header': item._agyToggleKey,
          title: item._agyInboxKind === 'inbox' ? t.inboxActions : dueIds && activity?.props.children,
          'data-project-card': true,
          'data-testid': 'project-header',
          'data-project-label': item.label,
          'aria-expanded': !item.isCollapsed,
          style: { paddingLeft: `${padLeft}px` },
          onClick: ev => {
            ev.stopPropagation();
            toggleCollapseGroup(item._agyToggleKey);
          },
          className: `agy-native-hdr-btn ${item.isCollapsed ? 'is-collapsed ' : ''}flex items-center pr-2.5 py-1.5 rounded-lg select-none cursor-pointer w-full border-none outline-none text-left text-muted-foreground hover:bg-muted hover:text-secondary-foreground ${bgCls}`,
        },
        h(
          'span',
          { className: 'flex items-center gap-1 min-w-0 flex-1' },
          h(
            'span',
            { className: 'w-6 h-6 -my-1 shrink-0 inline-flex items-center justify-center' },
            h('span', { className: 'agy-native-glyph inline-flex' }, svgReactIcon(iconPath, 16)),
            h('span', { className: 'agy-native-chev inline-flex' }, svgReactIcon(ICON_PATHS.chevron, 16)),
          ),
          h('span', { className: 'truncate font-medium text-[13px]' }, item.label),
        ),
        topRightEl,
      ),
      dueIds && h('button', {
        type: 'button',
        className: 'agy-due-btn',
        title: dueAction,
        'aria-label': dueLabel + ' · ' + dueAction,
        onClick: ev => {
          ev.stopPropagation();
          openNextAttention(dueIds, 'due');
        },
      }, dueLabel),
      markReadBtn,
    );
  }

  let patchedFiber = null;
  let origUMcFn = null;

  let lastSidebarItems = [];
  let holdingList = false;
  let orderDeferred = false;
  let motionFrame = 0;
  let lastListScroll = 0;
  let lastSidebarConvs = new Map();
  let rowMotion = null;

  function stopRowMotion() {
    if (motionFrame) cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    rowMotion?.cancel();
    rowMotion = null;
  }

  function releaseList() {
    if (!holdingList) return;
    holdingList = false;
    if (orderDeferred) {
      orderDeferred = false;
      requestAnimationFrame(requestReactRefresh);
    }
  }

  function onWindowBlur() {
    releaseList();
    cancelReading();
    stopRowMotion();
  }

  function cueStatusChange(next) {
    stopRowMotion();
    if (document.visibilityState !== 'visible' || Date.now() - lastListScroll < 180
      || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return;
    let changedId;
    for (const item of next) {
      if (item.type !== 'row') continue;
      const prev = lastSidebarConvs.get(item.cascadeId);
      const current = state.convById.get(item.cascadeId);
      if (!prev || !current || getStatusGroup(prev) === getStatusGroup(current)) continue;
      if (changedId) return;
      changedId = item.cascadeId;
    }
    if (!changedId) return;

    motionFrame = requestAnimationFrame(() => {
      motionFrame = 0;
      if (holdingList) return;
      const row = document.querySelector(`[data-testid="conversation-list-sidebar"] [data-testid="conversation-row-sidebar"][data-cascade-id="${window.CSS.escape(changedId)}"]`);
      if (!row) return;
      rowMotion = row.animate([{ opacity: 0.86 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
      rowMotion.onfinish = () => { rowMotion = null; };
    });
  }

  function stableSidebarItems(next) {
    const changed = lastSidebarItems.length !== next.length || next.some((item, i) => item.id !== lastSidebarItems[i].id);
    if (changed && lastSidebarItems.length) {
      if (holdingList) {
        orderDeferred = true;
        return lastSidebarItems;
      }
      cueStatusChange(next);
    }
    lastSidebarConvs = state.convById;
    lastSidebarItems = next;
    return next;
  }

  function uMcWrapper(rawProps) {
    if (typeof rawProps?.onFocusGroupId === 'function') {
      state.triggerRefresh = rawProps.onFocusGroupId;
    }
    state.lastRawProps = rawProps;
    const nativeGroupBy = normalizeDimKey(rawProps?.subtitleContext?.groupBy);
    if (nativeGroupBy && (NATIVE_DIMS.includes(nativeGroupBy) || nativeGroupBy === 'none')) {
      state.detectedNativeDim = nativeGroupBy;
    }
    if (!origUMcFn) return null;

    if (!shouldRenderCustomGrouping() || !Array.isArray(rawProps?.items)) {
      state.attention = null;
      state.lastPrefixItems = [];
      state.topicHeldById = new Map();
      state.lastNativeItems = Array.isArray(rawProps?.items) ? rawProps.items : [];
      state.lastRenderedItems = state.lastNativeItems;
      lastSidebarItems = [];
      return origUMcFn(rawProps);
    }

    try {
      detectReactElementType(rawProps.items, rawProps.customHeaderRenderer);
      const isHistory = rawProps.surface === 'background' || rawProps.variant === 'history';
      const { prefixItems, mainHdr, postMainItems } = splitPrefixAndMainItems(rawProps.items, isHistory);
      state.lastPrefixItems = prefixItems;

      const excludedIds = new Set();
      for (const it of prefixItems) {
        if (it?.type === 'row' && (it.cascadeId || it.id)) excludedIds.add(it.cascadeId || it.id);
      }

      const nativeRowById = new Map();
      for (const it of postMainItems) {
        if (it?.type === 'row' && (it.cascadeId || it.id)) {
          nativeRowById.set(it.cascadeId || it.id, it);
        }
      }

      const nativeSettings = extractNativeSidebarSettings(rawProps, mainHdr);
      const archivedOnly = nativeSettings.archivedOnly || /\(Archived\)/i.test(mainHdr?.title || '') || Boolean(state.prefs.showArchived);
      const allConvs = buildLiveConversations(patchedFiber, rawProps.items, archivedOnly, nativeSettings);
      const liveConvs = excludedIds.size ? allConvs.filter(c => !excludedIds.has(c.id)) : allConvs;
      if (!isHistory) {
        if (!archivedOnly) {
          retainUnseenResults(allConvs, currentChatId());
          const enteredAt = Date.now();
          for (const c of allConvs) {
            if (!isActiveConv(c)) continue;
            const prev = state.convById.get(c.id);
            c.activeSinceMs = prev?.statusGroup === c.statusGroup
              ? prev.activeSinceMs : (prev ? enteredAt : c.updatedAtMs);
          }
        }
        state.convById = new Map(allConvs.map(c => [c.id, c]));
        state.lastLiveConvs = liveConvs;
      }

      const t = getI18n(state.prefs.language);
      const dims = getEffectiveDims();
      const expansion = sidebarExpansion(isHistory ? null : state.reveal);
      const outMetaById = new Map();
      const outScopedById = new Map();
      const outTopicHeldById = new Map();
      const outTopicGroups = [];
      const sidebarLayout = {
        sortBy: nativeSettings.sortBy,
        collapseHistory: !archivedOnly && !isHistory && !nativeSettings.activeFilters.length,
        useInbox: !archivedOnly && !isHistory && state.prefs.inboxEnabled !== false,
      };
      const virtualItems = buildVirtualItemsForDims(liveConvs, dims, {
        renamingToggleKey: state.topicRenaming?.toggleKey,
        ...expansion,
        activeChatId: currentChatId(),
        isHistory,
        ...sidebarLayout,
        topicOverrides: effectiveTopicOverrides(),
        pinnedTopics: state.prefs.pinnedTopics || [],
        topicPinnedIds: state.prefs.topicPinnedIds || [],
        outTopicHeldById,
        outTopicGroups,
        explicitTopicsOnly: state.prefs.explicitTopicsOnly !== false,
        inbox: sidebarLayout.useInbox ? getInboxPrefsFromState(state.prefs) : undefined,
        nowMs: Date.now(),
        outMetaById,
        outScopedById,
        t,
      });
      if (!isHistory) {
        for (const it of virtualItems) {
          if (it._agyPreview) outMetaById.get(it.cascadeId).preview = it._agyPreview;
        }
        state.sidebarLayout = sidebarLayout;
        state.attention = archivedOnly ? null : sidebarAttention(allConvs, outMetaById);
        state.inboxMetaById = outMetaById;
        state.scopedById = outScopedById;
        state.topicHeldById = outTopicHeldById;
        state.topicSummaries = new Map(outTopicGroups.map(({ topicKey, cluster }) => [topicKey, cluster]));
        if (outTopicGroups.length > 0) {
          requestAnimationFrame(() => {
            const nextAnchors = reconcileGroupIdleAtMs(outTopicGroups, state.prefs.groupIdleAtMs, Date.now());
            if (nextAnchors !== state.prefs.groupIdleAtMs) void updatePrefs({ groupIdleAtMs: nextAnchors });
          });
        }
      } else {
        state.topicHeldById = new Map();
      }

      if (mainHdr?.isCollapsed && (isHistory || !state.reveal)) {
        state.lastRenderedItems = prefixItems;
        if (!isHistory) lastSidebarItems = [];
        return origUMcFn({ ...rawProps, items: prefixItems });
      }

      const styledItems = virtualItems.map(it => {
        if (it.type === 'row' && it.cascadeId && nativeRowById.has(it.cascadeId)) {
          return {
            ...nativeRowById.get(it.cascadeId),
            ...it,
          };
        }
        if (it.type === 'show-more' && typeof it.groupId === 'string' && it.groupId.startsWith('agy-fold:')) {
          return {
            ...it,
            label: h(
              'span',
              {
                className: 'agy-fold-label truncate',
                style: it._agyIndentPx ? { paddingLeft: `${it._agyIndentPx}px` } : undefined,
              },
              it.label,
            ),
          };
        }
        if (it.type === 'show-more' && it._agyIndentPx) {
          return {
            ...it,
            label: h('span', { className: 'text-xs truncate', style: { paddingLeft: `${it._agyIndentPx}px` } }, it.label),
          };
        }
        return it;
      });

      const effectiveSurface = rawProps.surface || (isHistory ? 'background' : 'sidebar');
      const origHdrRenderer = rawProps.customHeaderRenderer;
      const wrappedHeaderRenderer = item => {
        if (item && item._agyKind) {
          return renderCustomHeaderElement(item, effectiveSurface);
        }
        return origHdrRenderer ? origHdrRenderer(item) : undefined;
      };

      const origTogglePagination = rawProps.onTogglePagination;
      const wrappedTogglePagination = groupId => {
        if (groupId === 'agy-inbox-compact:expand' || groupId === 'agy-inbox-compact:collapse') {
          toggleInboxCompactExpand(state, groupId === 'agy-inbox-compact:expand');
          requestReactRefresh();
          return;
        }
        if (typeof groupId === 'string' && groupId.startsWith('agy-fold:')) {
          toggleReadIdleFold(groupId.slice('agy-fold:'.length));
          return;
        }
        if (typeof groupId === 'string' && groupId.startsWith('agy-page:')) {
          const pathKey = groupId.slice('agy-page:'.length);
          state.expandedLimits[pathKey] = (expansion.expandedLimits[pathKey] || 40) + 60;
          if (state.reveal) delete state.reveal.limitPatches[pathKey];
          requestReactRefresh();
          return;
        }
        return origTogglePagination?.(groupId);
      };

      const combined = [...prefixItems, ...styledItems];
      const finalItems = isHistory ? combined : stableSidebarItems(combined);
      state.lastRenderedItems = finalItems;
      const effectiveSubtitleContext = !isHistory && state.prefs.compactSingleLine === true && rawProps?.subtitleContext
        ? { ...rawProps.subtitleContext, setting: 'off' }
        : rawProps?.subtitleContext;
      if (effectiveSubtitleContext !== rawProps?.subtitleContext) {
        state.lastRawProps = { ...rawProps, subtitleContext: effectiveSubtitleContext };
      }

      return origUMcFn({
        ...rawProps,
        subtitleContext: effectiveSubtitleContext,
        items: finalItems,
        customHeaderRenderer: wrappedHeaderRenderer,
        onTogglePagination: wrappedTogglePagination,
      });
    } catch (err) {
      state.attention = null;
      console.error('[agy-project-sidebar] uMcWrapper fallback:', err);
      return origUMcFn(rawProps);
    }
  }

  function ensureNativeListPatched() {
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return false;
    mo.observe(listEl, { characterData: true, subtree: true });
    const fk = Object.keys(listEl).find(k => k.startsWith('__reactFiber$'));
    if (!fk) return false;
    let f = listEl[fk];
    let uMc = null;
    while (f) {
      if (
        typeof f.type === 'function'
        && f.memoizedProps
        && Array.isArray(f.memoizedProps.items)
        && (f.memoizedProps.surface === 'sidebar' || f.memoizedProps.variant === 'sidebar')
      ) {
        uMc = f;
        break;
      }
      f = f.return;
    }
    if (!uMc) return false;

    const annCtx = findAnnotationsContext(uMc);
    if (annCtx) state.nativeAnnotationsCtx = annCtx;

    if (typeof uMc.memoizedProps?.onFocusGroupId === 'function') {
      state.triggerRefresh = uMc.memoizedProps.onFocusGroupId;
    }

    if (uMc.type !== uMcWrapper) {
      if (!origUMcFn || uMc.elementType !== origUMcFn) {
        origUMcFn = uMc.elementType || uMc.type;
      }
      patchedFiber = uMc;
      uMc.type = uMcWrapper;
      if (uMc.alternate) uMc.alternate.type = uMcWrapper;
      requestReactRefresh();
      return true;
    }
    patchedFiber = uMc;
    return false;
  }

  // Window capture-phase multi-select interceptor: keeps Base-UI Group By submenu open when toggling dimensions
  let bypassingMenuIntercept = false;
  const INTERCEPT_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'pointercancel', 'mouseup', 'click'];
  const onWindowMenuEvent = e => {
    if (bypassingMenuIntercept) return;
    const targetEl = e.target;
    if (e.type === 'pointerdown' && e.button === 0 && targetEl?.closest?.('[data-testid="conversation-list-sidebar"]')) {
      holdingList = true;
      stopRowMotion();
    }
    if (e.type === 'pointerup' || e.type === 'pointercancel') releaseList();
    if (e.type === 'pointerdown' && state.moveTopicsExpanded) {
      const pop = document.getElementById(MOVE_TOPIC_POPOVER_ID);
      if (pop && !pop.contains(targetEl) && !targetEl?.closest?.(`[data-testid="${CTX_MOVE_TOPIC_TESTID}"]`)) {
        closeMoveTopicPopover();
      }
    }

    if (e.type === 'pointerdown') {
      const topicPop = document.getElementById(TOPIC_HEADER_MENU_ID);
      if (topicPop && !topicPop.contains(targetEl) && !targetEl?.closest?.(`[data-testid="${TOPIC_HEADER_MENU_BTN_TESTID}"]`)) {
        closeTopicHeaderMenu();
      }
    }

    const inboxMenuEl = targetEl?.closest?.(`#${MENU_INBOX_TOGGLE_ID}, #${MENU_INBOX_RETIRE_ID}, #${MENU_COMPACT_SINGLE_LINE_ID}, #${MENU_SHORTCUT_ID}, #${MENU_MERMAID_RENDER_ID}`);
    if (inboxMenuEl) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.type !== 'click') return;
      if (inboxMenuEl.id === MENU_SHORTCUT_ID) {
        closeOpenOverlayMenus();
        requestAnimationFrame(() => requestAnimationFrame(openShortcutPicker));
      } else if (inboxMenuEl.id === MENU_INBOX_TOGGLE_ID) {
        void updatePrefs({ inboxEnabled: state.prefs.inboxEnabled === false });
      } else if (inboxMenuEl.id === MENU_COMPACT_SINGLE_LINE_ID) {
        void updatePrefs({ compactSingleLine: !(state.prefs.compactSingleLine === true) });
      } else if (inboxMenuEl.id === MENU_MERMAID_RENDER_ID) {
        void updatePrefs({ mermaidRenderEnabled: state.prefs.mermaidRenderEnabled === false });
      } else {
        const cur = Number(state.prefs.inboxAutoRetireHours || 24);
        const idx = RETIRE_CYCLE.indexOf(cur);
        const nextHours = RETIRE_CYCLE[(idx + 1) % RETIRE_CYCLE.length];
        void updatePrefs({ inboxAutoRetireHours: nextHours });
      }
      return;
    }

    const radio = targetEl?.closest?.('[role="menuitemradio"]');
    if (!radio) return;
    let groupBox = radio.parentElement;
    if (!queryGroupByOption(groupBox, 'project') && !queryGroupByOption(groupBox, 'topic')) {
      const fallbackBox = radio.closest?.('[role="group"]') || radio.closest?.('[role="menu"]');
      if (fallbackBox) groupBox = fallbackBox;
    }
    const optDim = getOptionDimFromRadio(radio);
    if (!optDim) return;
    if (!reportGroupByAnchor(
      Boolean(queryGroupByOption(groupBox, 'project') || queryGroupByOption(groupBox, 'topic') || radio.id === MENU_OPT_ID),
      'group-by interceptor',
    )) return;

    if (optDim === 'none') {
      if (e.type === 'click') {
        if (state.detectedNativeDim === 'none') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          void updatePrefs({ groupByDimensions: null });
          closeOpenOverlayMenus();
        } else {
          void updatePrefs({ groupByDimensions: null });
        }
      }
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (e.type !== 'click') return;

    const current = getEffectiveDims();
    const next = current.includes(optDim)
      ? current.filter(d => d !== optDim)
      : [...current, optDim];

    if (next.length === 1 && next[0] !== 'topic') {
      if (next[0] === state.detectedNativeDim) {
        void updatePrefs({ groupByDimensions: null });
        return;
      }
      const nativeRadio = queryGroupByOption(groupBox, next[0])?.closest?.('[role="menuitemradio"]');
      if (nativeRadio) {
        bypassingMenuIntercept = true;
        try {
          nativeRadio.click();
        } finally {
          bypassingMenuIntercept = false;
        }
        state.detectedNativeDim = next[0];
        void updatePrefs({ groupByDimensions: null });
        return;
      }
    }

    if (next.length === 0) {
      if (state.detectedNativeDim !== 'none') {
        const noneRadio = queryGroupByOption(groupBox, 'none')?.closest?.('[role="menuitemradio"]');
        if (noneRadio) {
          bypassingMenuIntercept = true;
          try {
            noneRadio.click();
          } finally {
            bypassingMenuIntercept = false;
          }
          state.detectedNativeDim = 'none';
        }
      }
      void updatePrefs({ groupByDimensions: null });
      return;
    }

    void updatePrefs({ groupByDimensions: next });
  };

  for (const ev of INTERCEPT_EVENTS) {
    window.addEventListener(ev, onWindowMenuEvent, true);
  }
  window.addEventListener('contextmenu', onRowMenuTrigger, true);
  window.addEventListener('pointerdown', onRowMenuTrigger, true);

  let polling = false;
  async function pollTree(force = false) {
    if (polling) return;
    polling = true;
    const seqAtStart = state.prefsSeq;
    try {
      const res = await window.__agyProjectSidebarHost?.getTree?.({ force });
      if (!disposed && res && !res.offline) {
        state.tree = res;
        if (state.prefsSeq === seqAtStart && res.preferences) {
          state.prefs = { ...state.prefs, ...res.preferences };
        }
        ensureNativeListPatched();
        syncOfficialMenus();
        requestReactRefresh();
        requestAnimationFrame(() => syncRowInboxControls());
      }
    } finally {
      polling = false;
    }
  }

  let syncScheduled = false;
  function clearRevealFlash() {
    if (state.flashTimer) {
      clearTimeout(state.flashTimer);
      state.flashTimer = null;
    }
    for (const node of document.querySelectorAll(`.${REVEAL_FLASH_CLASS}`)) {
      node.classList.remove(REVEAL_FLASH_CLASS);
    }
  }

  function findSidebarScroller(listEl) {
    let cur = listEl;
    while (cur && cur !== document.body) {
      const style = window.getComputedStyle(cur);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll' || cur.scrollHeight > cur.clientHeight + 20) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return listEl;
  }

  function waitNextFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
  }

  async function ensureSidebarVisible() {
    const isListVisible = () => {
      const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
      const rect = listEl?.getBoundingClientRect?.();
      return Boolean(listEl && rect && rect.width > 40);
    };
    if (isListVisible()) return true;
    const toggleBtn = document.querySelector('[aria-label="Toggle Sidebar"]');
    if (!toggleBtn) return false;
    toggleBtn.click();
    for (let i = 0; i < 36; i += 1) {
      await waitNextFrame();
      if (isListVisible()) return true;
    }
    return isListVisible();
  }

  async function scrollToListIndexAndFlash(targetIdx, itemsList, seq, { id: openId, kind } = {}) {
    await waitNextFrame();
    await waitNextFrame();
    if (state.revealSeq !== seq) return false;
    const listEl = document.querySelector('[data-testid="conversation-list-sidebar"]');
    if (!listEl) return false;
    const scroller = findSidebarScroller(listEl);
    if (!scroller) return false;

    const estY = estimateItemTopPx(itemsList || [], targetIdx, state.lastRawProps);
    const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    scroller.scrollTop = Math.min(maxTop, Math.max(0, estY - scroller.clientHeight * 0.42));

    let targetWrap = null;
    let targetLink = null;
    for (let attempt = 0; attempt < 18; attempt += 1) {
      await waitNextFrame();
      if (state.revealSeq !== seq) return false;
      if (openId) {
        const row = [...listEl.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]')]
          .find(node => node.getAttribute('data-cascade-id') === openId);
        targetLink = row?.querySelector('a[href]');
        targetWrap = targetLink?.closest('[data-index]');
      } else {
        targetWrap = listEl.querySelector(`[data-index="${targetIdx}"]`);
      }
      if (targetWrap) break;
      const mounted = [...listEl.querySelectorAll('[data-index]')];
      if (!mounted.length) continue;
      const indices = mounted.map(n => Number(n.getAttribute('data-index'))).filter(Number.isFinite);
      const minIdx = Math.min(...indices);
      const maxIdx = Math.max(...indices);
      if (targetIdx < minIdx) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - Math.max(80, (minIdx - targetIdx) * 44));
      } else if (targetIdx > maxIdx) {
        scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + Math.max(80, (targetIdx - maxIdx) * 44));
      }
    }

    if (!targetWrap) return false;
    if (openId) {
      const pending = kind === 'due' ? state.inboxMetaById.get(openId)?.reminderDue : state.attention?.[kind].includes(openId);
      if (!pending) return false;
    }
    if (openId && openId === currentChatId()) {
      const viewport = document.querySelector(CHAT_VIEWPORT);
      if (viewport) viewport.scrollTop = viewport.scrollHeight;
      syncReading();
    } else {
      targetLink?.click();
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    targetWrap.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    clearRevealFlash();
    const flashEl = targetWrap.firstElementChild || targetWrap;
    flashEl.classList.add(REVEAL_FLASH_CLASS);
    state.flashTimer = setTimeout(() => {
      flashEl.classList.remove(REVEAL_FLASH_CLASS);
      state.flashTimer = null;
    }, 700);
    return true;
  }

  function sidebarExpansion(plan) {
    const layout = {
      collapsedSet: new Set(state.prefs.collapsedGroupKeys),
      expandedReadIdleGroups: state.expandedReadIdleGroups,
      expandedLimits: state.expandedLimits,
      inboxCompactExpanded: state.expandedInboxCompact,
    };
    if (plan) {
      for (const op of plan.toggleOps) layout.collapsedSet[op.action](op.toggleKey);
      layout.expandedReadIdleGroups = new Set([...layout.expandedReadIdleGroups, ...plan.readIdleKeys]);
      layout.expandedLimits = { ...layout.expandedLimits, ...plan.limitPatches };
      layout.inboxCompactExpanded ||= plan.inboxCompactExpand;
    }
    return layout;
  }

  function beginReveal(id, plan = {}) {
    const list = document.querySelector('[data-testid="conversation-list-sidebar"]');
    state.reveal = {
      id, from: currentChatId(),
      top: state.reveal?.top ?? findSidebarScroller(list).scrollTop,
      toggleOps: plan.toggleOps || [],
      limitPatches: plan.limitPatches || {},
      readIdleKeys: new Set(plan.readIdleKeys?.map(topicFoldKey)),
      inboxCompactExpand: plan.inboxCompactExpand === true,
    };
    requestReactRefresh();
  }

  function endReveal() {
    const { top } = state.reveal;
    state.reveal = null;
    const seq = ++state.revealSeq;
    clearRevealFlash();
    requestReactRefresh();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (state.revealSeq !== seq) return;
      const list = document.querySelector('[data-testid="conversation-list-sidebar"]');
      if (list) findSidebarScroller(list).scrollTop = top;
    }));
  }

  function syncRevealRoute() {
    const reveal = state.reveal;
    if (!reveal) return;
    const id = currentChatId();
    if (id === reveal.id) reveal.from = id;
    else if (id !== reveal.from) endReveal();
  }

  function revealActiveConversation() {
    return revealConversation(currentChatId());
  }

  async function revealConversation(targetId, kind) {
    const target = kind ? { id: targetId, kind } : undefined;
    const seq = ++state.revealSeq;
    const t = getI18n(state.prefs.language);
    if (!targetId) {
      showSidebarToast(t.revealNoChat);
      return { ok: false, reason: 'no-chat' };
    }

    const sidebarReady = await ensureSidebarVisible();
    if (!sidebarReady || state.revealSeq !== seq) return { ok: false, reason: 'sidebar-unavailable' };

    if (!state.lastRenderedItems.length) {
      await pollTree(true);
      await waitNextFrame();
    }

    if (seq !== state.revealSeq) return { ok: false, reason: 'superseded' };
    const pinnedIdx = state.lastPrefixItems.findIndex(it => it?.type === 'row' && (it.cascadeId === targetId || it.id === targetId));
    if (pinnedIdx >= 0) {
      beginReveal(targetId);
      const scrolled = await scrollToListIndexAndFlash(pinnedIdx, state.lastRenderedItems, seq, target);
      if (!scrolled && seq === state.revealSeq) endReveal();
      if (scrolled && !kind) showSidebarToast(t.revealPinned);
      return { ok: scrolled, location: 'pinned', index: pinnedIdx };
    }

    if (shouldRenderCustomGrouping()) {
      const dims = getEffectiveDims();
      const buildOpts = () => ({
        ...sidebarExpansion(),
        ...state.sidebarLayout,
        activeChatId: currentChatId(),
        isHistory: false,
        topicOverrides: effectiveTopicOverrides(),
        explicitTopicsOnly: state.prefs.explicitTopicsOnly !== false,
        pinnedTopics: state.prefs.pinnedTopics || [],
        topicPinnedIds: state.prefs.topicPinnedIds || [],
        inbox: state.sidebarLayout.useInbox ? getInboxPrefsFromState(state.prefs) : undefined,
        nowMs: Date.now(),
        t,
      });

      let plan = resolveRevealPlan(state.lastLiveConvs, dims, targetId, buildOpts());
      if (!plan.found) {
        await pollTree(true);
        await waitNextFrame();
        if (seq !== state.revealSeq) return { ok: false, reason: 'superseded' };
        plan = resolveRevealPlan(state.lastLiveConvs, dims, targetId, buildOpts());
      }
      if (!plan.found) {
        showSidebarToast(t.revealNotFound);
        return { ok: false, reason: 'not-found' };
      }

      beginReveal(targetId, plan);
      const finalIdx = state.lastPrefixItems.length + plan.virtualIndex;
      const scrolled = await scrollToListIndexAndFlash(finalIdx, [...state.lastPrefixItems, ...plan.items], seq, target);
      const msg = plan.trail.length ? `${t.revealLocated}${plan.trail.join(' › ')}` : `${t.revealLocated}OK`;
      if (!scrolled && seq === state.revealSeq) endReveal();
      if (scrolled && !kind) showSidebarToast(msg);
      return { ok: scrolled, location: 'custom', index: finalIdx, trail: plan.trail };
    }

    const nativeItems = state.lastNativeItems || [];
    const nativeMain = nativeItems.find(it => it?.type === 'section-header' && (it.id === 'main-section-header' || it.collapseId === 'main-section-header'));
    if (nativeMain?.isCollapsed && state.lastRawProps?.onToggleSectionHeader) {
      state.lastRawProps.onToggleSectionHeader(nativeMain.collapseId || nativeMain.id);
      await waitNextFrame();
      await waitNextFrame();
    }
    const nativeIdx = (state.lastNativeItems || []).findIndex(it => it?.type === 'row' && (it.cascadeId === targetId || it.id === targetId));
    if (nativeIdx >= 0) {
      const scrolled = await scrollToListIndexAndFlash(nativeIdx, state.lastNativeItems, seq);
      showSidebarToast(`${t.revealLocated}${t.conversations}`);
      return { ok: scrolled, location: 'native', index: nativeIdx };
    }
    showSidebarToast(t.revealNotFound);
    return { ok: false, reason: 'not-found-native' };
  }

  const REVEAL_BTN_CLASS = 'agy-button inline-flex items-center justify-center font-medium transition-colors select-none outline-none cursor-pointer h-7 px-2 shrink-0 rounded-lg bg-transparent text-secondary-foreground hover:text-foreground hover:bg-secondary focus-visible:text-foreground focus-visible:bg-secondary text-xs';

  function openNextAttention(ids, kind) {
    if (!ids?.length) return;
    const next = (ids.indexOf(currentChatId()) + 1) % ids.length;
    void revealConversation(ids[next], kind);
  }

  function shortcutFor(event) {
    if (!/^Key[A-Z]$/.test(event.code)) return '';
    const modifiers = [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta'].filter(Boolean);
    return modifiers.length >= 2 ? [...modifiers, event.code.slice(-1)].join('+') : '';
  }

  function openShortcutPicker() {
    if (disposed) return;
    const t = getI18n(state.prefs.language);
    const dialog = el('dialog', 'agy-reminder');
    dialog.id = 'agy-shortcut-picker';
    dialog.setAttribute('aria-label', t.nextAttention);
    dialog.append(el('strong', '', t.nextAttention), el('p', '', t.shortcutHint));
    const close = el('button', '', t.reminderClose);
    close.onclick = () => dialog.close();
    dialog.append(close);
    dialog.addEventListener('keydown', event => {
      const shortcut = shortcutFor(event);
      if (!shortcut && event.key !== 'Backspace') return;
      event.preventDefault();
      event.stopPropagation();
      void updatePrefs({ attentionShortcut: shortcut });
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  let lastShortcutTarget;
  const visited = new Set();
  function onAttentionShortcut(event) {
    const attention = state.attention;
    if (!attention || !state.prefs.attentionShortcut || event.defaultPrevented || event.isComposing || event.repeat
      || shortcutFor(event) !== state.prefs.attentionShortcut
      || event.target?.isContentEditable || event.target?.closest?.('input,textarea,select,[role=textbox],dialog,[role=menu]')
      || document.querySelector('dialog[open], [role=dialog][aria-modal=true], [role=menu]')) return;
    const queue = new Map();
    for (const kind of ['waiting', 'due', 'unread']) {
      for (const id of attention[kind]) if (!queue.has(id)) queue.set(id, kind);
    }
    const current = currentChatId();
    if (current !== lastShortcutTarget) visited.clear();
    visited.add(current);
    let next = [...queue.keys()].find(id => !visited.has(id));
    if (!next) {
      visited.clear();
      next = [...queue.keys()].find(id => id !== current) || current;
    }
    event.preventDefault();
    event.stopPropagation();
    lastShortcutTarget = next;
    void revealConversation(next, queue.get(next));
  }

  function syncAttentionButton(list, t) {
    const host = list?.closest('.bg-sidebar')?.firstElementChild;
    const attention = state.attention;
    let group = document.getElementById(ATTENTION_BTN_ID);
    if (!host || !attention || (!attention.waiting.length && !attention.unread.length)) {
      group?.remove();
      return;
    }
    if (!group) {
      group = el('div');
      group.id = ATTENTION_BTN_ID;
      for (const kind of ['waiting', 'unread']) {
        const button = el('button');
        button.type = 'button';
        button.setAttribute('data-kind', kind);
        button.addEventListener('click', () => openNextAttention(state.attention?.[kind], kind));
        group.appendChild(button);
      }
    }
    for (const button of group.children) {
      const kind = button.getAttribute('data-kind');
      const count = attention[kind].length;
      button.hidden = !count;
      if (!count) continue;
      const label = (kind === 'waiting' ? t.attentionWaiting : t.attentionUnread).replace('{n}', count);
      button.title = kind === 'waiting'
        ? label + ' · ' + waitTooltip(state.convById.get(attention.waiting[0])?.wait, t)
        : label;
      if (button.textContent === label) continue;
      button.setAttribute('data-count', count);
      button.setAttribute('aria-label', label);
      button.textContent = label;
    }
    group.setAttribute('data-dual', String(Boolean(attention.waiting.length && attention.unread.length)));
    if (group.parentElement !== host) host.appendChild(group);
  }

  function syncViewToggleButton() {
    const host = document.querySelector('.agy-layout-vars');
    const existing = document.getElementById(VIEW_TOGGLE_BTN_ID);
    if (!host) {
      existing?.remove();
      return;
    }
    const t = getI18n(state.prefs.language);
    const dims = getEffectiveDims();
    const isTopicsView = dims.length === 1 && dims[0] === 'topic';
    const labelText = isTopicsView ? t.viewInbox : t.viewTopics;
    const tooltip = isTopicsView ? t.switchToInbox : t.switchToTopics;
    if (existing) {
      if (existing.className !== REVEAL_BTN_CLASS) existing.className = REVEAL_BTN_CLASS;
      existing.setAttribute('aria-label', tooltip);
      existing.setAttribute('title', tooltip);
      existing.setAttribute('data-agy-view-mode', isTopicsView ? 'topics' : 'inbox');
      const labelNode = existing.querySelector('[data-agy-view-label]');
      if (labelNode && labelNode.textContent !== labelText) labelNode.textContent = labelText;
      if (existing.parentElement !== host) host.appendChild(existing);
      return;
    }
    const btn = el('button', REVEAL_BTN_CLASS);
    btn.id = VIEW_TOGGLE_BTN_ID;
    btn.type = 'button';
    btn.style.webkitAppRegion = 'no-drag';
    btn.setAttribute('data-testid', 'agy-view-toggle-button');
    btn.setAttribute('data-agy-view-mode', isTopicsView ? 'topics' : 'inbox');
    btn.setAttribute('aria-label', tooltip);
    btn.setAttribute('title', tooltip);
    const labelSpan = el('span', '', labelText);
    labelSpan.setAttribute('data-agy-view-label', 'true');
    btn.appendChild(labelSpan);
    for (const evName of ['pointerdown', 'mousedown']) {
      btn.addEventListener(evName, ev => ev.stopPropagation());
    }
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      const curDims = getEffectiveDims();
      const curIsTopics = curDims.length === 1 && curDims[0] === 'topic';
      if (curIsTopics) {
        void updatePrefs({ groupByDimensions: ['status'], inboxEnabled: true });
      } else {
        void updatePrefs({ groupByDimensions: ['topic'] });
      }
    });
    host.appendChild(btn);
  }

  function syncRevealButton() {
    const activeId = currentChatId();
    const existing = document.getElementById(REVEAL_BTN_ID);
    const host = document.querySelector('.agy-layout-vars');
    if (!activeId || !host) {
      existing?.remove();
      return;
    }
    const t = getI18n(state.prefs.language);
    if (existing) {
      if (existing.className !== REVEAL_BTN_CLASS) existing.className = REVEAL_BTN_CLASS;
      existing.setAttribute('aria-label', t.revealTooltip);
      existing.setAttribute('title', t.revealTooltip);
      for (const svg of existing.querySelectorAll('svg')) svg.remove();
      let labelNode = existing.querySelector('[data-agy-reveal-label]');
      if (!labelNode) {
        labelNode = el('span', '', t.revealLabel);
        labelNode.setAttribute('data-agy-reveal-label', 'true');
        existing.appendChild(labelNode);
      } else if (labelNode.textContent !== t.revealLabel) {
        labelNode.textContent = t.revealLabel;
      }
      if (existing.parentElement !== host) host.appendChild(existing);
      return;
    }
    const btn = el('button', REVEAL_BTN_CLASS);
    btn.id = REVEAL_BTN_ID;
    btn.type = 'button';
    btn.style.webkitAppRegion = 'no-drag';
    btn.setAttribute('data-testid', 'agy-reveal-in-sidebar-button');
    btn.setAttribute('aria-label', t.revealTooltip);
    btn.setAttribute('title', t.revealTooltip);
    const labelSpan = el('span', '', t.revealLabel);
    labelSpan.setAttribute('data-agy-reveal-label', 'true');
    btn.appendChild(labelSpan);
    for (const evName of ['pointerdown', 'mousedown']) {
      btn.addEventListener(evName, ev => ev.stopPropagation());
    }
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      void revealActiveConversation();
    });
    host.appendChild(btn);
  }

  window.__agyProjectSidebarDiag = () => ({
    contextConvId: state.contextConvId,
    topicNamingPhase: state.topicNaming?.phase || null,
    pendingTopicConvId: state.pendingTopic?.convId || null,
    bridgeAvailable: typeof window.__agyProjectSidebarHost?.patchTopics === 'function',
    ...ctxDiag,
    ...nativeCtxDiag,
    injected: ctxDiag.nodes,
  });

  window.__agyProjectSidebarReveal = revealActiveConversation;

  const runSyncStep = (name, fn) => {
    try {
      fn();
    } catch (err) {
      ctxDiag.lastError = String(err?.message || err);
      if (ctxDiag.errorStep !== name) {
        ctxDiag.errorStep = name;
        console.error(`[agy-project-sidebar] sync step ${name} failed`, err);
      }
    }
  };

  let gallery;
  let mermaidRenderer;
  let disposed = false;
  function syncGallery() {
    if (disposed) return;
    const anchor = document.querySelector('[data-testid="titlebar-more-actions"]');
    if (!anchor) {
      gallery?.dispose();
      gallery = null;
      return;
    }
    gallery ??= createSessionGallery({ currentChatId, el, svgDomIcon });
    const t = getI18n(state.prefs.language);
    gallery.sync(anchor, t.gallery);
  }

  function syncMermaid() {
    if (disposed || typeof createMermaidRenderer !== 'function') return;
    mermaidRenderer ??= createMermaidRenderer({
      currentChatId,
      el,
      svgDomIcon,
      renderMermaid: source => window.__agyProjectSidebarHost?.renderMermaid?.({ source }),
    });
    const t = getI18n(state.prefs.language);
    mermaidRenderer.sync(t.mermaid, state.prefs.mermaidRenderEnabled !== false);
  }

  const scheduleSync = () => {
    if (syncScheduled) return;
    syncScheduled = true;
    requestAnimationFrame(() => {
      syncScheduled = false;
      runSyncStep('ensureNativeListPatched', ensureNativeListPatched);
      runSyncStep('syncOfficialMenus', syncOfficialMenus);
      runSyncStep('syncRowInboxControls', syncRowInboxControls);
      runSyncStep('syncRowTopicMenu', syncRowTopicMenu);
      runSyncStep('syncViewToggleButton', syncViewToggleButton);
      runSyncStep('syncRevealButton', syncRevealButton);
      runSyncStep('sessionGallery', syncGallery);
      runSyncStep('mermaidRenderer', syncMermaid);
    });
  };

  const onRouteChange = () => {
    syncRevealRoute();
    cancelReading();
    requestReactRefresh();
    requestAnimationFrame(() => {
      syncRowInboxControls();
      syncRowTopicMenu();
      syncViewToggleButton();
      syncRevealButton();
      syncGallery();
      syncMermaid();
    });
  };

  const mo = new MutationObserver(scheduleSync);
  mo.observe(document.body, { childList: true, subtree: true });

  window.addEventListener('pointerover', onTopicHover, true);
  window.addEventListener('pointerout', onTopicHover, true);
  window.addEventListener('popstate', onRouteChange);
  window.addEventListener('keydown', onAttentionShortcut, true);
  window.addEventListener('focus', syncReading);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('visibilitychange', syncReading);
  window.addEventListener('scroll', onChatScroll, true);

  const pollTimer = setInterval(() => void pollTree(false), 4000);
  if (sessionPrefixes) window.CSS.highlights.set(PREFIX_HIGHLIGHT, sessionPrefixes);
  ensureStyle();
  ensureNativeListPatched();
  syncOfficialMenus();
  syncRowInboxControls();
  syncRowTopicMenu();
  syncViewToggleButton();
  syncRevealButton();
  runSyncStep('sessionGallery', syncGallery);
  runSyncStep('mermaidRenderer', syncMermaid);
  void pollTree(true);

  window.__agyProjectSidebarDispose = () => {
    state.revealSeq += 1;
    clearInterval(pollTimer);
    clearTimeout(reminderTimer);
    clearUndoToast();
    clearRevealFlash();
    closeMoveTopicPopover();
    closeTopicHeaderMenu();
    mo.disconnect();
    gallery?.dispose();
    mermaidRenderer?.dispose();
    disposed = true;
    window.CSS?.highlights?.delete(PREFIX_HIGHLIGHT);
    syncSidebarLanguage(null);
    for (const ev of INTERCEPT_EVENTS) {
      window.removeEventListener(ev, onWindowMenuEvent, true);
    }
    window.removeEventListener('contextmenu', onRowMenuTrigger, true);
    window.removeEventListener('pointerdown', onRowMenuTrigger, true);
    closeMoveTopicPopover();
    for (const n of document.querySelectorAll('[data-agy-ctx="true"]')) n.remove();
    state.contextConvId = null;
    state.topicNaming = null;
    state.topicRenaming = null;
    disarmTopicNamingFocusGuard();
    state.pendingTopic = null;
    window.removeEventListener('pointerover', onTopicHover, true);
    window.removeEventListener('pointerout', onTopicHover, true);
    for (const row of document.querySelectorAll('[data-agy-tree-hover]')) row.removeAttribute('data-agy-tree-hover');
    window.removeEventListener('popstate', onRouteChange);
    window.removeEventListener('keydown', onAttentionShortcut, true);
    window.removeEventListener('focus', syncReading);
    window.removeEventListener('blur', onWindowBlur);
    stopRowMotion();
    window.removeEventListener('visibilitychange', syncReading);
    window.removeEventListener('scroll', onChatScroll, true);
    cancelReading();
    state.pendingViews.clear();
    delete window.__agyProjectSidebarReveal;
    delete window.__agyProjectSidebarDiag;
    document.getElementById(ATTENTION_BTN_ID)?.remove();
    document.getElementById('agy-task-list')?.remove();
    document.getElementById('agy-reminder-picker')?.remove();
    for (const status of document.querySelectorAll('[data-agy-state-label], [data-agy-unseen]')) {
      status.removeAttribute('data-agy-unseen');
      status.removeAttribute('data-agy-state-label');
      status.removeAttribute('data-agy-waiting');
    }
    document.getElementById(REVEAL_BTN_ID)?.remove();
    document.getElementById(VIEW_TOGGLE_BTN_ID)?.remove();
    document.getElementById(MENU_OPT_ID)?.remove();
    document.getElementById(MENU_INBOX_TOGGLE_ID)?.remove();
    document.getElementById(MENU_INBOX_RETIRE_ID)?.remove();
    document.getElementById(MENU_COMPACT_SINGLE_LINE_ID)?.remove();
    document.getElementById(MENU_SHORTCUT_ID)?.remove();
    document.getElementById('agy-shortcut-picker')?.remove();
    document.getElementById(MENU_MERMAID_RENDER_ID)?.remove();
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"]')) syncRowCaption(row, false);
    for (const n of document.querySelectorAll('.agy-inbox-controls, .agy-inbox-badge, .agy-topic-pill, .agy-topic-held, .agy-topic-row-pin, .agy-task-button')) n.remove();
    for (const n of document.querySelectorAll('[data-agy-req-groupby]')) n.removeAttribute('data-agy-req-groupby');
    for (const n of document.querySelectorAll('[data-agy-checked]')) n.removeAttribute('data-agy-checked');
    for (const n of document.querySelectorAll('[data-agy-order]')) n.removeAttribute('data-agy-order');
    for (const n of document.querySelectorAll(`.${MANAGED_GROUP_CLASS}`)) n.classList.remove(MANAGED_GROUP_CLASS);
    document.getElementById(STYLE_ID)?.remove();
    if (patchedFiber && origUMcFn) {
      patchedFiber.type = origUMcFn;
      if (patchedFiber.alternate) patchedFiber.alternate.type = origUMcFn;
      patchedFiber = null;
    }
    state.inboxMetaById.clear();
    state.topicHeldById.clear();
    state.convById.clear();
    state.nativeAnnotationsCtx = null;
    requestReactRefresh();
    delete window.__agyProjectSidebarInstalled;
  };
};
