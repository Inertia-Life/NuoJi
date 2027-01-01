import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ImagePlus, LoaderCircle } from 'lucide-react'
import { normalizeImageSrc } from './markdown'

const types = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const maxBytes = 400 * 1024

function asDataURL(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败，请重新选择文件。'))
    reader.readAsDataURL(file)
  })
}

// Backslash-escaped square brackets would start a display equation in this
// editor. Numeric entities work in both normal paragraphs and table cells.
function escapeLabel(label: string) {
  return label.replace(/[\r\n]/g, ' ').replace(/[\\[\]|$"]/g, (c) => '&#' + c.charCodeAt(0) + ';')
}

export function imageMarkdown(url: string, alt: string, title?: string) {
  const name = escapeLabel(alt)
  const normalized = normalizeImageSrc(url)
  const src = /[()]/.test(normalized) ? '<' + normalized + '>' : normalized
  const caption = title ? ' "' + escapeLabel(title) + '"' : ''
  return '![' + name + '](' + src + caption + ')'
}

export async function prepareImage(file: File): Promise<{ url: string; alt: string }> {
  if (!types.includes(file.type)) throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。')
  if (file.size > 25 * 1024 * 1024) throw new Error('图片超过 25 MB，请压缩后再插入。')
  const alt =
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[\r\n]/g, ' ')
      .trim()
      .slice(0, 100) || '图片'
  const objectURL = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = objectURL
    await image.decode().catch(() => {
      throw new Error('图片无法打开，请检查文件。')
    })
    let { naturalWidth: w, naturalHeight: h } = image
    if (!w || !h) throw new Error('图片尺寸无效，请重新选择。')
    // Retain animation for small GIF files. Other images pass through the
    // canvas so imported photos do not keep camera location metadata.
    if (
      file.type === 'image/gif' &&
      file.size <= maxBytes &&
      Math.max(w, h) <= 2400 &&
      /^GIF8[79]a$/.test(await file.slice(0, 6).text())
    )
      return { url: await asDataURL(file), alt }

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器无法处理图片。')
    const scale = Math.min(1, 2400 / Math.max(w, h))
    w *= scale
    h *= scale
    for (let i = 0; i < 5; i++) {
      canvas.width = Math.max(1, Math.round(w))
      canvas.height = Math.max(1, Math.round(h))
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const quality = i === 0 ? 0.9 : 0.82
      let url = canvas.toDataURL('image/webp', quality)
      if (url.length > (maxBytes * 4) / 3 && url.startsWith('data:image/png')) {
        // Safari may encode PNG when WebP export is unavailable.
        ctx.globalCompositeOperation = 'destination-over'
        ctx.fillStyle = 'white'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        url = canvas.toDataURL('image/jpeg', quality)
      }
      if (url.startsWith('data:image/') && url.length <= (maxBytes * 4) / 3) return { url, alt }
      w *= 0.78
      h *= 0.78
    }
    throw new Error('图片过大，请裁剪后再插入。')
  } finally {
    URL.revokeObjectURL(objectURL)
  }
}

type Props = { insert: (url: string, alt: string) => void; disabled?: boolean }
export function ImageInput({ insert, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function choose(file: File) {
    setBusy(true)
    setError('')
    try {
      const { url, alt } = await prepareImage(file)
      if (input.current) insert(url, alt)
    } catch (e) {
      setError(e instanceof Error ? e.message : '插入图片失败。')
      window.setTimeout(() => setError(''), 3200)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label="插入图片"
        title="插入图片"
        disabled={busy || disabled}
        onClick={() => input.current?.click()}
      >
        {busy ? <LoaderCircle /> : <ImagePlus />}
      </button>
      <input
        type="file"
        hidden
        ref={input}
        accept={types.join(',')}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void choose(file)
        }}
      />
      {error &&
        createPortal(
          <div className="toast" role="alert">
            {error}
          </div>,
          document.body,
        )}
    </>
  )
}
