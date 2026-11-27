/**
 * AI reading — panel half, bundled for the Web UI.
 *
 * Loaded by the client module loader, so it may only `require` the shared
 * runtime (React) and must stay a single self-contained file. `API` below is
 * the same prefix the host half registers (`ROUTE_PREFIX` in ../host/index.js);
 * the two halves are separate bundles and cannot share a constant, so changing
 * the prefix means changing both.
 */
window.__ModuleLoader__.load({
  id: 'dsh-ai-reading',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'ai-reading'
    const API = '/ai-reading'

    /**
     * Last payload, kept across pane switches.
     *
     * The `main` slot unmounts the inactive key, so re-entering this panel
     * remounts the page. Painting from this cache avoids showing a false
     * "no subscriptions" state while the refetch is in flight.
     */
    let cached = null

    /** Sidebar glyph: the broadcast arcs of a feed, drawn in the label color. */
    function RssIcon(props) {
      const size = props.size ?? 20
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
        'aria-hidden': true, style: { display: 'block' },
      },
        h('circle', { cx: 6, cy: 18, r: 1.6, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M4 11.5a8.5 8.5 0 0 1 8.5 8.5' }),
        h('path', { d: 'M4 6a14 14 0 0 1 14 14' }),
        h('path', { d: 'M4 3.2a17 17 0 0 1 16.8 16.8' }),
      )
    }

    async function request(path, init) {
      const response = await fetch(API + path, { cache: 'no-store', ...init })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`)
      return payload
    }

    /** `MM-DD HH:mm` in the reader's own zone; empty for undated entries. */
    function formatTime(stamp) {
      if (!stamp) return ''
      const date = new Date(stamp)
      const pad = (value) => String(value).padStart(2, '0')
      return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    /**
     * Turn a host failure into something a person can act on.
     * @param message - the host's own message.
     * @param t - translator for this namespace.
     * @returns localized text.
     */
    function describeError(message, t) {
      if (message.includes('not an RSS or Atom feed')) return t('errNotFeed')
      if (message.includes('http(s) URL')) return t('errUrl')
      if (message.includes('at most')) return t('errTooMany')
      if (/abort|timeout|timed out/i.test(message)) return t('errTimeout')
      if (/cross-site/i.test(message)) return t('errOrigin')
      return message
    }

    const CSS = `
.air-root { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.air-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) 24px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.air-title { display: flex; align-items: baseline; gap: 10px; font-size: 20px; font-weight: 500; line-height: 28px; }
.air-count { font-size: 12px; font-weight: 400; color: var(--dsw-alias-label-secondary); }
.air-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.air-add { display: flex; align-items: center; gap: 6px; }
.air-input { width: 280px; padding: 6px 10px; font-size: 13px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); }
.air-input:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.air-button { padding: 6px 12px; font-size: 13px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); cursor: pointer; }
.air-button:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.air-button[disabled] { opacity: 0.5; cursor: default; }
.air-button-primary { color: #fff; background: var(--dsw-alias-brand-primary); border-color: transparent; }
.air-note { margin: 10px 24px 0; padding: 8px 12px; font-size: 12px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); }
.air-error { margin: 10px 24px 0; padding: 8px 12px; font-size: 12px; color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-state-error-primary); border-radius: var(--dsw-radius-md, 8px); }
.air-chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 24px 2px; }
.air-chip { display: inline-flex; align-items: stretch; font-size: 12px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; overflow: hidden; }
.air-chip[data-active="true"] { border-color: var(--dsw-alias-brand-primary); }
.air-chip-main { max-width: 260px; padding: 5px 4px 5px 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--dsw-alias-label-secondary); background: none; border: 0; cursor: pointer; }
.air-chip[data-active="true"] .air-chip-main { color: var(--dsw-alias-label-primary); }
.air-chip-x { padding: 5px 10px 5px 4px; font-size: 13px; line-height: 1; color: var(--dsw-alias-label-secondary); background: none; border: 0; cursor: pointer; }
.air-chip-x:hover { color: var(--dsw-alias-state-error-primary); }
.air-errors { display: flex; flex-direction: column; gap: 4px; padding: 8px 24px 0; }
.air-warn { font-size: 12px; color: var(--dsw-alias-state-warn-primary); overflow-wrap: anywhere; }
.air-list { flex: 1; min-height: 0; overflow: auto; padding: 8px 24px 24px; }
.air-empty { padding: 48px 0; text-align: center; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.air-item { display: block; padding: 12px 14px; margin-top: 8px; text-decoration: none; color: inherit; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg, 10px); }
.air-item:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); }
.air-item-head { display: flex; align-items: baseline; gap: 10px; }
.air-item-title { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.air-item-meta { flex: none; max-width: 45%; font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.air-item-summary { margin-top: 6px; max-width: 78ch; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
`

    function Page(props) {
      const t = props.t
      const [state, setState] = React.useState(() => cached ?? { feeds: [], items: [], errors: [], fetchedAt: 0 })
      const [loaded, setLoaded] = React.useState(cached !== null)
      const [loading, setLoading] = React.useState(false)
      const [adding, setAdding] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [failure, setFailure] = React.useState(null)
      const [draft, setDraft] = React.useState('')
      const [filter, setFilter] = React.useState(null)
      const busy = loading || adding

      const load = React.useCallback(async () => {
        setLoading(true)
        try {
          const payload = await request('/items')
          cached = payload
          setState(payload)
          setFailure(null)
        } catch (error) {
          setFailure(describeError(String(error.message ?? error), t))
        } finally {
          setLoaded(true)
          setLoading(false)
        }
      }, [t])

      React.useEffect(() => { void load() }, [load])

      const submit = React.useCallback(async (event) => {
        event.preventDefault()
        const raw = draft.trim()
        if (raw === '' || adding) return
        // A pasted "example.com/feed" is the common case; the host only accepts
        // absolute http(s), so assume https when no scheme came along.
        const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`
        setAdding(true)
        setNotice(null)
        setFailure(null)
        try {
          const result = await request('/feeds', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url }),
          })
          if (result.added === false) {
            setNotice(t('alreadyAdded'))
          } else {
            setDraft('')
            setNotice(t('addedNow'))
          }
          const payload = await request('/items')
          cached = payload
          setState(payload)
        } catch (error) {
          setFailure(describeError(String(error.message ?? error), t))
        } finally {
          setAdding(false)
          setLoaded(true)
        }
      }, [draft, adding, t])

      const remove = React.useCallback(async (feed) => {
        if (busy) return
        setAdding(true)
        setNotice(null)
        try {
          const result = await request(`/feeds/${feed.id}`, { method: 'DELETE' })
          // Drop the rows here instead of refetching every feed to lose one chip.
          const next = {
            ...state,
            feeds: result.feeds ?? [],
            items: state.items.filter((item) => item.feedId !== feed.id),
          }
          cached = next
          setState(next)
          if (filter === feed.id) setFilter(null)
        } catch (error) {
          setFailure(describeError(String(error.message ?? error), t))
        } finally {
          setAdding(false)
        }
      }, [busy, state, filter, t])

      const { feeds, items, errors, fetchedAt } = state
      const visible = filter === null ? items : items.filter((item) => item.feedId === filter)
      const countText = [
        `${t('subscribed')} ${feeds.length}`,
        `${t('entriesLabel')} ${visible.length}`,
        fetchedAt ? `${t('updatedAt')} ${formatTime(fetchedAt)}` : '',
      ].filter((part) => part !== '').join(' · ')

      let emptyText = t('emptyNoFeeds')
      if (!loaded) emptyText = t('loading')
      else if (errors.length > 0 && items.length === 0) emptyText = t('allFailed')
      else if (feeds.length > 0) emptyText = t('emptyNoItems')

      return h('div', { className: 'air-root' },
        h('style', null, CSS),
        h('header', { className: 'air-head' },
          h('div', { className: 'air-title' },
            t('title'),
            h('span', { className: 'air-count' }, loaded ? countText : ''),
          ),
          h('div', { className: 'air-actions' },
            h('form', { className: 'air-add', onSubmit: submit },
              h('input', {
                className: 'air-input', value: draft, placeholder: t('placeholder'),
                'aria-label': t('placeholder'), disabled: adding, spellCheck: false,
                onChange: (event) => setDraft(event.target.value),
              }),
              h('button', { className: 'air-button air-button-primary', type: 'submit', disabled: busy },
                adding ? t('adding') : t('add')),
            ),
            h('button', { className: 'air-button', type: 'button', onClick: load, disabled: busy },
              loading ? t('loading') : t('refresh')),
          ),
        ),
        notice !== null && h('div', { className: 'air-note', role: 'status' }, notice),
        failure !== null && h('div', { className: 'air-error', role: 'alert' }, failure),
        feeds.length > 0 && h('div', { className: 'air-chips' },
          h('span', { className: 'air-chip', 'data-active': filter === null },
            h('button', {
              className: 'air-chip-main', type: 'button', 'aria-pressed': filter === null,
              onClick: () => setFilter(null),
            }, t('allFeeds')),
            h('span', { style: { width: 8 } }),
          ),
          feeds.map((feed) => h('span', {
            key: feed.id, className: 'air-chip', 'data-active': filter === feed.id, title: feed.url,
          },
            h('button', {
              className: 'air-chip-main', type: 'button', 'aria-pressed': filter === feed.id,
              onClick: () => setFilter((current) => (current === feed.id ? null : feed.id)),
            }, feed.title ?? feed.url),
            h('button', {
              className: 'air-chip-x', type: 'button', 'aria-label': t('remove'),
              title: t('remove'), onClick: () => { void remove(feed) },
            }, '×'),
          )),
        ),
        errors.length > 0 && h('div', { className: 'air-errors', role: 'status' },
          errors.map((error) => h('div', { key: error.feedId, className: 'air-warn' },
            `${error.url} · ${describeError(String(error.message), t)}`)),
        ),
        h('div', { className: 'air-list' },
          visible.length === 0
            ? h('div', { className: 'air-empty' }, emptyText)
            : visible.map((item) => h('a', {
                key: `${item.feedId}-${item.guid || item.link || item.title}-${item.publishedAt}`,
                className: 'air-item', href: item.link || undefined,
                target: item.link ? '_blank' : undefined,
                rel: item.link ? 'noreferrer noopener' : undefined,
              },
                h('div', { className: 'air-item-head' },
                  h('span', { className: 'air-item-title' }, item.title),
                  h('span', { className: 'air-item-meta' },
                    `${item.feedTitle}${item.publishedAt ? ` · ${formatTime(item.publishedAt)}` : ''}`),
                ),
                item.summary !== '' && h('div', { className: 'air-item-summary' }, item.summary),
              )),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          zh: {
            panel: 'AI 阅读', title: 'AI 阅读', placeholder: '粘贴 RSS / Atom 链接',
            add: '添加', adding: '添加中…', refresh: '刷新', loading: '加载中…',
            remove: '取消订阅', allFeeds: '全部',
            alreadyAdded: '这个订阅已经在列表里了', addedNow: '已添加，正在抓取条目',
            subscribed: '订阅', entriesLabel: '条目', updatedAt: '更新于',
            emptyNoFeeds: '还没有订阅。粘贴一个 RSS 链接，点「添加」。',
            emptyNoItems: '这个订阅暂时没有条目。',
            allFailed: '所有订阅都没抓到内容，看看下面的失败原因。',
            errNotFeed: '这个地址不是 RSS/Atom 源，检查一下链接',
            errUrl: '需要 http(s) 链接',
            errTooMany: '订阅数量到上限了，先取消几个',
            errTimeout: '抓取超时，稍后再试',
            errOrigin: '请求被拒绝（非本站页面发起）',
          },
          en: {
            panel: 'AI reading', title: 'AI reading', placeholder: 'Paste an RSS / Atom URL',
            add: 'Add', adding: 'Adding…', refresh: 'Refresh', loading: 'Loading…',
            remove: 'Unsubscribe', allFeeds: 'All',
            alreadyAdded: 'That feed is already subscribed', addedNow: 'Added, fetching entries',
            subscribed: 'feeds', entriesLabel: 'entries', updatedAt: 'updated',
            emptyNoFeeds: 'No subscriptions yet. Paste an RSS URL and press Add.',
            emptyNoItems: 'This feed has no entries right now.',
            allFailed: 'Every feed failed to load; see the reasons below.',
            errNotFeed: 'That URL is not an RSS/Atom feed — check the link',
            errUrl: 'An http(s) URL is required',
            errTooMany: 'Feed limit reached — remove one first',
            errTimeout: 'Fetch timed out, try again later',
            errOrigin: 'Request refused: not from this page',
          },
        }), 'dsh-ai-reading: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'ai-reading', order: -10, locale: NS, label: () => t('panel'),
        }, RssIcon)), 'dsh-ai-reading: nav entry')
        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: 'ai-reading', locale: NS, inject: () => ({ t }),
        }, Page)), 'dsh-ai-reading: page')
      },
    }
  },
})
