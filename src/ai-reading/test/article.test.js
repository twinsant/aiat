import assert from 'node:assert/strict'
import test from 'node:test'

import { extractArticle, metaContent, toMarkdown, toParagraphs } from '../core/article.js'

const PAGE = `<!doctype html><html><head>
<title>一个标题 - 某公众号</title>
<meta property="og:title" content="投资是驱动经济增长的重要引擎">
<meta property="og:site_name" content="微信公众平台">
<meta name="author" content="张三">
</head><body>
<nav>首页 关于 联系我们</nav>
<div id="js_content"><p>第一段正文，含 &amp; 实体。</p><p>第二段有 <b>粗体</b> 和 <a href="#">链接</a>。</p><script>alert(1)</script></div>
<footer>版权所有</footer>
</body></html>`

test('extractArticle 取正文、标题与来源，剥掉导航与脚本', () => {
  const article = extractArticle(PAGE, 'https://example.com/a')
  assert.equal(article.title, '投资是驱动经济增长的重要引擎')
  assert.equal(article.site, '微信公众平台')
  assert.equal(article.byline, '张三')
  assert.equal(article.url, 'https://example.com/a')
  assert.deepEqual(article.paragraphs, ['第一段正文，含 & 实体。', '第二段有粗体和链接。'])
  assert.ok(article.chars > 0)
  assert.ok(!article.paragraphs.join('').includes('alert'))
  assert.ok(!article.paragraphs.join('').includes('版权所有'))
})

test('extractArticle 没有正文容器时退回 body', () => {
  const html = '<html><body><div><p>只有一段</p></div></body></html>'
  const article = extractArticle(html, 'https://example.com/b')
  assert.deepEqual(article.paragraphs, ['只有一段'])
  // 没有 title 也没有 og:title 时回落到 URL，而不是空串
  assert.equal(article.title, 'https://example.com/b')
})

test('toParagraphs 按块级标签断段并压缩空白', () => {
  assert.deepEqual(
    toParagraphs('<div>第一行<br>第二行</div><p>  第三段  </p>'),
    ['第一行', '第二行', '第三段'],
  )
})

test('metaContent 读不出时返回空串', () => {
  assert.equal(metaContent('<head></head>', 'og:title'), '')
})

test('toMarkdown 转换标题、列表、引用、代码块与分隔线', () => {
  const html = '<div id="js_content"><h2>一、标题</h2>'
    + '<p>正文有 <strong>加粗</strong> 和 <a href="https://x.com/a">链接</a>。</p>'
    + '<ul><li>甲</li><li>乙</li></ul><ol><li>一</li><li>二</li></ol>'
    + '<blockquote>引用</blockquote><hr><p>结尾</p></div>'
  const markdown = toMarkdown(html)
  assert.match(markdown, /^## 一、标题$/m)
  assert.match(markdown, /正文有 \*\*加粗\*\* 和 \[链接\]\(https:\/\/x\.com\/a\)。/)
  assert.match(markdown, /^- 甲$/m)
  assert.match(markdown, /^1\. 一$/m)
  assert.match(markdown, /^> 引用$/m)
  assert.match(markdown, /^---$/m)
  // 行内标签不该在中文标点前留下空格
  assert.ok(!/\s。/.test(markdown))
})

test('toMarkdown 的代码块不会被行内反引号污染', () => {
  const markdown = toMarkdown('<div><pre><code>const a = 1</code></pre></div>')
  assert.equal(markdown, '```\nconst a = 1\n```')
  // 行内 code 仍保留单反引号
  assert.match(toMarkdown('<div><p>见 <code>x=1</code></p></div>'), /见 `x=1`/)
})

test('extractArticle 同时给出 markdown 与纯文本', () => {
  const article = extractArticle('<title>t</title>' + PAGE, 'https://example.com/a')
  assert.equal(typeof article.markdown, 'string')
  assert.ok(article.markdown.length > 0)
  // 字数字段仍按纯文本段落统计，口径不变
  assert.equal(article.chars, article.paragraphs.reduce((total, line) => total + line.length, 0))
})

test('整行加粗当作小标题，代码块里的星号不动', () => {
  const markdown = toMarkdown('<div><p><strong>一、小节</strong></p><p>正文。</p>'
    + '<p><strong>二、小节</strong></p><pre><code>**原样保留**</code></pre></div>')
  assert.match(markdown, /^## 一、小节$/m)
  assert.match(markdown, /^## 二、小节$/m)
  assert.match(markdown, /\*\*原样保留\*\*/)
  assert.ok(!/^## \*\*/m.test(markdown))
})
