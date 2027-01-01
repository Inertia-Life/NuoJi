import assert from 'node:assert/strict'
import test from 'node:test'
import { renderMarkdown } from '../src/markdown.ts'

test('Formatting and line breaks do not insert incidental text between blocks', () => {
  const html = renderMarkdown('# 标题\n\n**总结**\n下一行\n\n> 提示\n\n- A\n- B')
  assert.equal(
    html,
    '<h1>标题</h1><p><strong>总结</strong><br>下一行</p>' +
      '<blockquote><p>提示</p></blockquote><ul><li>A</li><li>B</li></ul>',
  )
})

test('Inline math, display math and standalone multiline blocks use one selectable HTML tree', () => {
  const html = renderMarkdown(String.raw`先验 $P(A)$$P(B)$，再看 \(P(B|A)\)
$$
P(A|B) = \frac{P(B|A)P(A)}{P(B)}
$$
后验
\[x^2\]`)
  assert.equal(html.match(/class="math-inline"/g)?.length, 3)
  assert.equal(html.match(/<div class="math-block"/g)?.length, 2)
  assert.equal(html.match(/class="katex-html"/g)?.length, 5)
  assert.match(html, /data-tex="P\(A\|B\) = \\frac\{P\(B\|A\)P\(A\)\}\{P\(B\)\}"/)
  assert.doesNotMatch(html, /<math|<annotation|math-error/)
})

test('Table cells keep unescaped conditional probabilities and Markdown formatting', () => {
  const html = renderMarkdown('| 名称 | 内容 |\n|---|---|\n| **贝叶斯** | $P(A|B)$ |')
  assert.equal(html.match(/<td>/g)?.length, 2)
  assert.match(html, /<td><strong>贝叶斯<\/strong><\/td><td><span class="math-inline" data-tex="P\(A\|B\)">/)
})

test('Dollar escapes, code fences and inline code are literal', () => {
  const html = renderMarkdown('\\$x\\$，`$y$`\n\n~~~text\n| A |\n|---|\n| $P(A|B)$ |\n~~~')
  assert.equal(
    html,
    '<p>$x$，<code>$y$</code></p><pre><code class="language-text">| A |\n|---|\n| $P(A|B)$ |\n</code></pre>',
  )
})

test('Image placeholders support embedded and HTTPS images and reject non-raster data URLs', () => {
  const html = renderMarkdown(
    '![题&#91;1&#93;](data:image/png;base64,AAAA) ![图](https://example.com/图.png)',
  )
  assert.match(html, /data-image-src="data:image\/png;base64,AAAA" data-alt="题\[1\]"/)
  assert.match(html, /data-image-src="https:\/\/example.com\/%E5%9B%BE.png"/i)
  assert.doesNotMatch(
    renderMarkdown('![x](data:image/svg+xml;base64,AAAA) ![y](javascript:foo)'),
    /card-image|<img/,
  )
})

test('Untrusted Markdown and TeX cannot inject HTML, set dangerous links or fetch images during indexing', () => {
  const html = renderMarkdown(String.raw`<script>alert(1)</script>
[有效](https://example.com/) [无效](javascript:foo) ![图片](https://example.com/image.jpg)
$\includegraphics{https://example.com/image.gif}$ $\href{javascript:foo}{bad}$
$\badcommand{"><img src=x>}$`)
  assert.doesNotMatch(html, /<script|<img|<image|href="javascript:|<iframe/i)
  assert.match(html, /<a href="https:\/\/example\.com\/" target="_blank" rel="noopener noreferrer">有效<\/a>/)
  assert.match(html, /class="math-error"/)
})
