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
      if (message.includes('not an HTML page')) return t('errNotHtml')
      if (/cross-site/i.test(message)) return t('errOrigin')
      return message
    }

    /** Pointer/keyboard silence that stops counting as reading. */
    const IDLE_MS = 60_000

    /** Portal into document.body when react-dom is in the module table. */
    let createPortal = null
    try {
      const reactDom = require('react-dom')
      createPortal = typeof reactDom?.createPortal === 'function' ? reactDom.createPortal : null
    } catch {
      createPortal = null
    }

    /**
     * Report one attention slice. A metric line is best effort: failing to send
     * it must never interrupt reading, so nothing is thrown to the caller.
     * @param payload - the slice summary.
     * @param beacon - use sendBeacon, for a page that is going away.
     */
    function reportAttention(payload, beacon) {
      const body = JSON.stringify(payload)
      try {
        if (beacon && typeof navigator?.sendBeacon === 'function') {
          navigator.sendBeacon(`${API}/attention`, new Blob([body], { type: 'application/json' }))
          return
        }
        void fetch(`${API}/attention`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => {})
      } catch {
        // ignore: the reader keeps working without telemetry
      }
    }

    /**
     * Render a count the way Chinese UI does: plain below ten thousand, then
     * 「万」 with one decimal. Keeps a wide metric from pushing a row out.
     * @param value - the count.
     * @returns compact text.
     */
    function formatCount(value) {
      const number = Math.max(0, Math.round(Number(value) || 0))
      if (number < 10_000) return String(number)
      return `${(number / 10_000).toFixed(number >= 100_000 ? 0 : 1)}万`
    }

    /**
     * Render a duration as `3m05s`, or `45s` below a minute.
     * @param ms - milliseconds.
     * @returns compact text.
     */
    function formatDuration(ms) {
      const total = Math.max(0, Math.round(ms / 1000))
      const minutes = Math.floor(total / 60)
      const seconds = total % 60
      return minutes === 0 ? `${seconds}s` : `${minutes}m${String(seconds).padStart(2, '0')}s`
    }


    /** Whether figures are shown; the footer toggle keeps this across opens. */
    let showImages = true

    /**
     * One figure, proxied through the host cache.
     *
     * A failed load (too large, blocked by the publisher, gone) degrades to the
     * original link instead of an invisible hole.
     * @param props - display URL, original URL, alt text, labels.
     * @returns the element.
     */
    function ArticleImage(props) {
      const [failed, setFailed] = React.useState(false)
      if (failed) {
        return h('div', { className: 'air-figure-off' },
          h('span', null, props.label), ' ',
          h('a', { className: 'air-link', href: props.src, target: '_blank', rel: 'noreferrer noopener' },
            props.openLabel))
      }
      return h('img', {
        className: 'air-figure-img', src: props.display, alt: props.alt,
        loading: 'lazy', decoding: 'async', onError: () => setFailed(true),
      })
    }

    /** Inline Markdown the host emits: emphasis, inline code, links. */
    const INLINE_TOKEN = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g

    /**
     * Render one line of Markdown inline.
     * @param text - a line without block markers.
     * @param prefix - key prefix for stable React keys.
     * @returns React children.
     */
    function renderInline(text, prefix) {
      const nodes = []
      const pattern = new RegExp(INLINE_TOKEN.source, 'g')
      let last = 0
      let index = 0
      let match
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) nodes.push(text.slice(last, match.index))
        const token = match[0]
        const key = `${prefix}-${index += 1}`
        if (token.startsWith('**')) {
          nodes.push(h('strong', { key }, token.slice(2, -2)))
        } else if (token.startsWith('`')) {
          nodes.push(h('code', { key, className: 'air-inline-code' }, token.slice(1, -1)))
        } else if (token.startsWith('[')) {
          const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
          const href = link === null ? '' : link[2]
          // Only http(s) links are rendered as links; anything else stays text.
          nodes.push(/^https?:\/\//i.test(href)
            ? h('a', { key, className: 'air-link', href, target: '_blank', rel: 'noreferrer noopener' }, link[1])
            : (link === null ? token : link[1]))
        } else {
          nodes.push(h('em', { key }, token.slice(1, -1)))
        }
        last = match.index + token.length
      }
      if (last < text.length) nodes.push(text.slice(last))
      return nodes
    }

    /**
     * Render the Markdown subset `core/article.js` produces.
     *
     * Deliberately limited to what the converter emits — headings, paragraphs,
     * bullet and ordered lists, quotes, fenced code, rules, inline emphasis —
     * so a third-party page cannot smuggle in anything this renderer mishandles.
     * @param markdown - the article body.
     * @returns React children in document order.
     */
    function renderMarkdown(markdown, options) {
      const lines = String(markdown).split('\n')
      const settings = { articleUrl: '', images: true, labels: {}, ...(options ?? {}) }
      const blocks = []
      let index = 0
      const push = (element) => { blocks.push(element) }
      while (index < lines.length) {
        const line = lines[index]
        if (line.startsWith('```')) {
          const code = []
          index += 1
          while (index < lines.length && !lines[index].startsWith('```')) {
            code.push(lines[index])
            index += 1
          }
          index += 1
          push(h('pre', { key: `pre-${blocks.length}`, className: 'air-pre' }, h('code', null, code.join('\n'))))
          continue
        }
        if (/^#{1,6}\s/.test(line)) {
          const level = /^#+/.exec(line)[0].length
          push(h(`h${level}`, { key: `h-${blocks.length}`, className: 'air-md-heading' },
            renderInline(line.slice(level + 1), `h${blocks.length}`)))
          index += 1
          continue
        }
        if (line.trim() === '---') {
          push(h('hr', { key: `hr-${blocks.length}` }))
          index += 1
          continue
        }
        if (/^>\s?/.test(line)) {
          const quoted = []
          while (index < lines.length && /^>\s?/.test(lines[index])) {
            quoted.push(lines[index].replace(/^>\s?/, ''))
            index += 1
          }
          push(h('blockquote', { key: `bq-${blocks.length}`, className: 'air-quote' },
            renderInline(quoted.join(' '), `bq${blocks.length}`)))
          continue
        }
        if (/^[-*]\s+/.test(line)) {
          const items = []
          while (index < lines.length && /^[-*]\s+/.test(lines[index])) {
            items.push(lines[index].replace(/^[-*]\s+/, ''))
            index += 1
          }
          push(h('ul', { key: `ul-${blocks.length}`, className: 'air-md-list' },
            items.map((item, at) => h('li', { key: at }, renderInline(item, `ul${blocks.length}-${at}`)))))
          continue
        }
        if (/^\d+\.\s+/.test(line)) {
          const items = []
          while (index < lines.length && /^\d+\.\s+/.test(lines[index])) {
            items.push(lines[index].replace(/^\d+\.\s+/, ''))
            index += 1
          }
          push(h('ol', { key: `ol-${blocks.length}`, className: 'air-md-list' },
            items.map((item, at) => h('li', { key: at }, renderInline(item, `ol${blocks.length}-${at}`)))))
          continue
        }
        const figure = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line)
        if (figure !== null) {
          const key = `fig-${blocks.length}`
          if (!settings.images) {
            push(h('div', { key, className: 'air-figure-off' }, settings.labels.hidden ?? '[image]'))
          } else {
            const original = figure[2]
            const display = `${API}/image?url=${encodeURIComponent(original)}&referer=${encodeURIComponent(settings.articleUrl)}`
            push(h('figure', { key, className: 'air-figure' },
              h(ArticleImage, {
                display, src: original, alt: figure[1],
                label: settings.labels.failed ?? 'image', openLabel: settings.labels.open ?? 'open',
              })))
          }
          index += 1
          continue
        }
        if (line.trim() === '') {
          index += 1
          continue
        }
        const paragraph = []
        while (index < lines.length
          && lines[index].trim() !== ''
          && !/^(#{1,6}\s|>|[-*]\s|\d+\.\s|```|---$)/.test(lines[index])) {
          paragraph.push(lines[index])
          index += 1
        }
        if (paragraph.length > 0) {
          push(h('p', { key: `p-${blocks.length}` }, renderInline(paragraph.join(' '), `p${blocks.length}`)))
        } else {
          index += 1
        }
      }
      return blocks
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
.air-item-stats { margin-top: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.air-item-summary { margin-top: 6px; max-width: 78ch; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.air-layer { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgb(0 0 0 / 45%); }
.air-modal { display: flex; flex-direction: column; width: min(780px, 100%); max-height: 86vh; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-xl, 14px); box-shadow: 0 24px 60px rgb(0 0 0 / 28%); }
.air-modal-head { display: flex; align-items: flex-start; gap: 12px; padding: 16px 18px 10px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.air-modal-title { flex: 1; min-width: 0; font-size: 16px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.air-modal-meta { margin-top: 4px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.air-modal-close { flex: none; width: 28px; height: 28px; font-size: 16px; line-height: 1; color: var(--dsw-alias-label-secondary); background: none; border: 0; border-radius: var(--dsw-radius-sm, 6px); cursor: pointer; }
.air-modal-close:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-2)); color: var(--dsw-alias-label-primary); }
.air-modal-body { flex: 1; min-height: 0; overflow: auto; padding: 16px 20px 20px; }
.air-prose { max-width: 72ch; font-size: 15px; line-height: 1.75; }
.air-prose p { margin: 0 0 0.9em; overflow-wrap: anywhere; }
.air-prose .air-md-heading { margin: 1.3em 0 0.6em; font-size: 16px; font-weight: 600; line-height: 1.5; }
.air-prose h1.air-md-heading { font-size: 18px; }
.air-prose .air-md-list { margin: 0 0 0.9em; padding-left: 1.4em; }
.air-prose .air-md-list li { margin-bottom: 0.35em; overflow-wrap: anywhere; }
.air-prose .air-quote { margin: 0 0 0.9em; padding: 4px 0 4px 12px; border-left: 3px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1)); color: var(--dsw-alias-label-secondary); }
.air-prose .air-pre { margin: 0 0 0.9em; padding: 12px 14px; overflow: auto; font-size: 13px; line-height: 1.6; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); }
.air-prose .air-pre code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; }
.air-prose .air-inline-code { padding: 1px 5px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1)); border-radius: var(--dsw-radius-sm, 6px); }
.air-prose hr { margin: 1.2em 0; border: 0; border-top: 1px solid var(--dsw-alias-border-l1); }
.air-figure { margin: 0 0 1em; }
.air-figure-img { display: block; max-width: 100%; height: auto; border-radius: var(--dsw-radius-md, 8px); background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1)); }
.air-figure-off { margin: 0 0 1em; padding: 10px 12px; font-size: 12px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1)); border: 1px dashed var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 8px); }
.air-modal-foot { display: flex; align-items: center; gap: 12px; padding: 10px 18px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 12px; color: var(--dsw-alias-label-secondary); }
.air-foot-spacer { flex: 1; }
.air-link { color: var(--dsw-alias-brand-primary); text-decoration: none; }
.air-link:hover { text-decoration: underline; }
`

    /**
     * Reading overlay: article text, a live reading clock, and the way out.
     * @param props - view state, live counters, close handler, translator.
     * @returns the dialog element.
     */
    function ArticleView(props) {
      const { view, live, onClose, t } = props
      const [images, setImages] = React.useState(showImages)
      React.useEffect(() => {
        const onKey = (event) => { if (event.key === 'Escape') onClose() }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [onClose])
      const item = view.item
      const meta = [item.feedTitle, item.publishedAt ? formatTime(item.publishedAt) : '']
        .filter((part) => part !== '').join(' · ')
      const size = view.data?.chars ? `${t('chars')} ${view.data.chars}` : ''
      return h('div', { className: 'air-layer', role: 'presentation', onClick: onClose },
        h('div', {
          className: 'air-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': item.title,
          onClick: (event) => event.stopPropagation(),
        },
          h('div', { className: 'air-modal-head' },
            h('div', { style: { flex: 1, minWidth: 0 } },
              h('div', { className: 'air-modal-title' }, view.data?.title || item.title),
              h('div', { className: 'air-modal-meta' }, [meta, size].filter((part) => part !== '').join(' · ')),
            ),
            h('button', { className: 'air-modal-close', type: 'button', 'aria-label': t('close'), onClick: onClose }, '×'),
          ),
          h('div', { className: 'air-modal-body', role: 'document' },
            view.status === 'loading' && h('div', { className: 'air-empty' }, t('loadingArticle')),
            view.status === 'error' && h('div', { className: 'air-error', role: 'alert' },
              `${t('articleFailed')}: ${view.failure ?? ''}`),
            view.status === 'ready' && (view.data.paragraphs.length === 0
              ? h('div', { className: 'air-empty' }, t('articleEmpty'))
              : h('div', { className: 'air-prose' },
                  typeof view.data.markdown === 'string' && view.data.markdown !== ''
                    ? renderMarkdown(view.data.markdown, {
                        articleUrl: item.link,
                        images,
                        labels: { hidden: t('imageHidden'), failed: t('imageFailed'), open: t('imageOpen') },
                      })
                    : view.data.paragraphs.map((line, index) => h('p', { key: index }, line)))),
          ),
          h('div', { className: 'air-modal-foot' },
            h('span', null,
              [
                live.idle
                  ? `${t('activeRead')} ${formatDuration(live.activeMs)} · ${t('idleNow')}`
                  : `${t('activeRead')} ${formatDuration(live.activeMs)}`,
                view.data?.chars > 0 ? `${formatCount(view.data.chars)} ${t('charsUnit')}` : '',
                live.charsPerMinute > 0 ? `${formatCount(live.charsPerMinute)} ${t('speedUnit')}` : '',
              ].filter((part) => part !== '').join(' · ')),
            h('span', { className: 'air-foot-spacer' }),
            h('button', {
              className: 'air-button', type: 'button',
              onClick: () => {
                const next = !images
                showImages = next
                setImages(next)
              },
            }, images ? t('hideImages') : t('showImages')),
            item.link !== '' && h('a', {
              className: 'air-link', href: item.link, target: '_blank', rel: 'noreferrer noopener',
            }, t('openOriginal')),
          ),
        ),
      )
    }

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
      const [view, setView] = React.useState(null)
      const [live, setLive] = React.useState({ activeMs: 0, idleMs: 0, idle: false })
      const viewRef = React.useRef(null)
      viewRef.current = view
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

      const open = React.useCallback(async (item) => {
        if (!item.link) {
          setFailure(t('noLink'))
          return
        }
        setView({ item, status: 'loading', data: null, failure: null })
        try {
          const data = await request(`/article?url=${encodeURIComponent(item.link)}`)
          setView((current) => (current === null ? current : { ...current, status: 'ready', data }))
        } catch (error) {
          setView((current) => (current === null ? current : {
            ...current, status: 'error', failure: describeError(String(error.message ?? error), t),
          }))
        }
      }, [t])

      const close = React.useCallback(() => setView(null), [])

      /**
       * Add this session's attention to the list row without refetching feeds.
       * @param link - the article URL just closed.
       * @param activeMs - active reading time from that session.
       */
      const bumpRead = React.useCallback((link, activeMs, chars) => {
        if (!link || activeMs <= 0) return
        const apply = (payload) => ({
          ...payload,
          items: payload.items.map((entry) => (entry.link === link
            ? {
                ...entry,
                readMs: (entry.readMs ?? 0) + Math.round(activeMs),
                readSessions: (entry.readSessions ?? 0) + 1,
                readChars: Math.max(entry.readChars ?? 0, Math.round(chars || 0)),
                readCharsPerMinute: chars > 0
                  ? Math.round(chars / (((entry.readMs ?? 0) + activeMs) / 60_000))
                  : 0,
              }
            : entry)),
        })
        setState((current) => {
          const next = apply(current)
          cached = next
          return next
        })
      }, [])

      // Reading clock: one slice per visible-and-active second, flushed in
      // pieces so closing, hiding or leaving the page never loses the tail.
      const openKey = view?.item.link ?? null
      React.useEffect(() => {
        if (openKey === null) return undefined
        const item = viewRef.current?.item
        if (item === undefined) return undefined
        const session = {
          openedAt: Date.now(), lastActivityAt: Date.now(), lastTickAt: Date.now(),
          activeMs: 0, idleMs: 0, sentActive: 0, sentIdle: 0, lastFlushAt: Date.now(),
        }
        const note = () => { session.lastActivityAt = Date.now() }
        const events = ['mousemove', 'mousedown', 'wheel', 'keydown', 'touchstart', 'scroll']
        for (const name of events) document.addEventListener(name, note, { passive: true, capture: true })

        const slice = (reason, beacon) => {
          const now = Date.now()
          const activeMs = session.activeMs - session.sentActive
          const idleMs = session.idleMs - session.sentIdle
          if (activeMs <= 0 && idleMs <= 0) return
          session.sentActive = session.activeMs
          session.sentIdle = session.idleMs
          const wallMs = now - session.lastFlushAt
          session.lastFlushAt = now
          reportAttention({
            at: new Date(now).toISOString(),
            openedAt: new Date(session.openedAt).toISOString(),
            url: item.link, title: item.title, feedId: item.feedId,
            activeMs, idleMs, wallMs, idleThresholdMs: IDLE_MS,
            chars: viewRef.current?.data?.chars ?? 0, reason,
          }, beacon)
        }

        const tick = () => {
          const now = Date.now()
          const delta = Math.min(now - session.lastTickAt, 5000)
          session.lastTickAt = now
          const idle = document.visibilityState !== 'visible' || now - session.lastActivityAt >= IDLE_MS
          if (idle) session.idleMs += delta
          else session.activeMs += delta
          const chars = viewRef.current?.data?.chars ?? 0
          setLive({
            activeMs: session.activeMs,
            idleMs: session.idleMs,
            idle,
            charsPerMinute: chars > 0 && session.activeMs >= 3000
              ? Math.round(chars / (session.activeMs / 60_000))
              : 0,
          })
        }
        const timer = setInterval(tick, 1000)
        const onVisibility = () => { if (document.visibilityState === 'hidden') slice('hidden', false) }
        const onLeave = () => slice('unload', true)
        document.addEventListener('visibilitychange', onVisibility)
        window.addEventListener('beforeunload', onLeave)
        return () => {
          clearInterval(timer)
          for (const name of events) document.removeEventListener(name, note, true)
          document.removeEventListener('visibilitychange', onVisibility)
          window.removeEventListener('beforeunload', onLeave)
          slice('close', false)
          bumpRead(item.link, session.activeMs, viewRef.current?.data?.chars ?? 0)
          setLive({ activeMs: 0, idleMs: 0, idle: false })
        }
      }, [openKey, bumpRead])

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

      const body = h('div', { className: 'air-root' },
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
            : visible.map((item) => h('div', {
                key: `${item.feedId}-${item.guid || item.link || item.title}-${item.publishedAt}`,
                className: 'air-item', role: 'button', tabIndex: 0,
                onClick: () => { void open(item) },
                onKeyDown: (event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    void open(item)
                  }
                },
              },
                h('div', { className: 'air-item-head' },
                  h('span', { className: 'air-item-title' }, item.title),
                  h('span', { className: 'air-item-meta' },
                    [
                      item.feedTitle,
                      item.publishedAt ? formatTime(item.publishedAt) : '',
                      item.readMs > 0 ? `${t('readFor')} ${formatDuration(item.readMs)}` : '',
                    ].filter((part) => part !== '').join(' · ')),
                ),
                item.summary !== '' && h('div', { className: 'air-item-summary' }, item.summary),
                (item.readMs > 0 || item.readChars > 0) && h('div', { className: 'air-item-stats' },
                  [
                    item.readMs > 0 ? `${t('readFor')} ${formatDuration(item.readMs)}` : '',
                    item.readChars > 0 ? `${formatCount(item.readChars)} ${t('charsUnit')}` : '',
                    item.readCharsPerMinute > 0
                      ? `${formatCount(item.readCharsPerMinute)} ${t('speedUnit')}`
                      : '',
                  ].filter((part) => part !== '').join(' · ')),
              )),
        ),
      )
      if (view === null) return body
      const modal = h(ArticleView, { view, live, onClose: close, t })
      return h(React.Fragment, null, body, createPortal === null ? modal : createPortal(modal, document.body))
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
            errNotHtml: '这个链接不是网页',
            loadingArticle: '正在取文章…', articleFailed: '文章没取到',
            articleEmpty: '没解析出正文，点右下角在原页打开',
            noLink: '这条没有链接',
            chars: '字', close: '关闭',
            activeRead: '已读', idleNow: '（闲置中）', openOriginal: '在原页打开',
            readFor: '已读', charsUnit: '字', speedUnit: '字/分',
            showImages: '显示图片', hideImages: '只看文字', imageHidden: '[图片已隐藏]',
            imageOpen: '打开原图', imageFailed: '图片加载失败，',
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
            errNotHtml: 'That link is not a web page',
            loadingArticle: 'Fetching the article…', articleFailed: 'Could not fetch the article',
            articleEmpty: 'No body text parsed; open the original page instead',
            noLink: 'This entry has no link',
            chars: 'chars', close: 'Close',
            activeRead: 'read', idleNow: '(idle)', openOriginal: 'Open original',
            readFor: 'read', charsUnit: 'chars', speedUnit: 'cpm',
            showImages: 'Show images', hideImages: 'Text only', imageHidden: '[image hidden]',
            imageOpen: 'Open image', imageFailed: 'Image failed, ',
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
