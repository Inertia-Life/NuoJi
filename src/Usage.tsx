import { useEffect, useRef, useState } from 'react'
import { ChartNoAxesColumn, RefreshCw, X } from 'lucide-react'
import './usage.css'

const live = location.origin === 'https://inertia-life.github.io' && location.pathname === '/NuoJi/'
const viewer = new URLSearchParams(location.search).getAll('stats').includes('1')
const preference = 'nuoji.usage.consent'
const counters = [
  ['visits', '累计访问次数'],
  ['browsers', '访问过的浏览器'],
  ['study', '开始过背诵的浏览器'],
] as const
type Metric = (typeof counters)[number][0]
type Consent = 'yes' | 'no' | 'ask' | 'blocked' | 'offline' | 'unavailable'

function consent(): Consent {
  if (!live) return 'offline'
  if (
    (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl ||
    ['1', 'yes'].includes(navigator.doNotTrack ?? '') ||
    (window as Window & { doNotTrack?: string }).doNotTrack === '1'
  )
    return 'blocked'
  try {
    const value = localStorage.getItem(preference)
    return value === 'yes' || value === 'no' ? value : 'ask'
  } catch {
    return 'unavailable'
  }
}

async function request(action: 'get' | 'hit', metric: Metric) {
  const response = await fetch(
    'https://countapi.mileshilliard.com/api/v1/' + action + '/nuoji_30c7de8_' + metric,
    {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    },
  )
  if (action === 'get' && response.status === 404) return 0
  if (!response.ok) throw new Error('统计服务不可用')
  const { value } = await response.json()
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('统计结果无效')
  return value as number
}

// No user or device IDs. A local flag prevents another hit on the next visit,
// including when the same browser opens the site in multiple tabs.
async function record(metric: Metric) {
  const hit = async () => {
    if (viewer || consent() !== 'yes') return
    const flag = 'nuoji.usage.' + metric
    if (metric !== 'visits') {
      if (localStorage.getItem(flag)) return
      localStorage.setItem(flag, '1')
    }
    await request('hit', metric)
  }
  try {
    if (navigator.locks && metric !== 'visits') await navigator.locks.request('nuoji-' + metric, hit)
    else await hit()
  } catch {
    // A missing response doesn't mean the counter was not incremented. Don't retry hits.
  }
}

type Props = { open: boolean; close: () => void; practice: boolean }
export function Usage({ open, close, practice }: Props) {
  const [status, setStatus] = useState(consent)
  const counted = useRef(new Set<Metric>())
  useEffect(() => {
    const update = () => setStatus(consent())
    window.addEventListener('storage', update)
    window.addEventListener('pageshow', update)
    return () => {
      window.removeEventListener('storage', update)
      window.removeEventListener('pageshow', update)
    }
  }, [])

  useEffect(() => {
    if (status !== 'yes' || viewer) return
    for (const [metric] of counters) {
      if ((metric === 'study' && !practice) || counted.current.has(metric)) continue
      counted.current.add(metric)
      void record(metric)
    }
  }, [status, practice])

  function choose(value: 'yes' | 'no') {
    try {
      localStorage.setItem(preference, value)
      setStatus(consent())
    } catch {
      setStatus('unavailable')
    }
  }
  if (open) return <Statistics status={status} choose={choose} close={close} />
  if (status !== 'ask' || practice || viewer) return null
  return (
    <section className="usage-consent" aria-label="参与网站统计">
      <button className="icon" onClick={() => choose('no')} aria-label="关闭并拒绝统计">
        <X />
      </button>
      <strong>愿意帮忙统计糯记的使用情况吗？</strong>
      <p>
        统计访问次数及访问、背诵的浏览器数量。第三方 CountAPI 可见你的 IP 地址，不会收到卡片内容或设备编号。
      </p>
      <div>
        <button className="ghost" onClick={() => choose('no')}>
          不参与
        </button>
        <button className="secondary" onClick={() => choose('yes')}>
          同意统计
        </button>
      </div>
    </section>
  )
}

function Statistics({
  status,
  choose,
  close,
}: {
  status: Consent
  choose: (value: 'yes' | 'no') => void
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [result, setResult] = useState<(number | null)[]>()
  const [version, refresh] = useState(0)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (!live) return
    let active = true
    setResult(undefined)
    Promise.all(counters.map(([metric]) => request('get', metric).catch(() => null))).then((values) => {
      if (active) setResult(values)
    })
    return () => {
      active = false
    }
  }, [version])
  const canChange = ['ask', 'yes', 'no'].includes(status)
  return (
    <dialog
      ref={ref}
      className="modal usage-dialog"
      aria-labelledby="usage-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
      }}
    >
      <header>
        <h2 id="usage-title">
          <ChartNoAxesColumn />
          网站统计
        </h2>
        <button className="icon" aria-label="关闭网站统计" onClick={close}>
          <X />
        </button>
      </header>
      {live ? (
        <>
          <dl aria-live="polite" aria-busy={!result}>
            {counters.map(([metric, label], i) => (
              <div key={metric} data-metric={metric}>
                <dt>{label}</dt>
                <dd>{!result ? '…' : (result[i]?.toLocaleString('zh-CN') ?? '—')}</dd>
              </div>
            ))}
          </dl>
          <div className="usage-refresh">
            <span role="status">
              {!result ? '读取中…' : result.includes(null) ? '部分统计暂不可用' : '只包含同意统计的访问'}
            </span>
            <button className="ghost" disabled={!result} onClick={() => refresh((v) => v + 1)}>
              <RefreshCw />
              刷新
            </button>
          </div>
          <p>
            每次打开或刷新页面算一次访问。访问和开始背诵的浏览器分别在本机去重。换设备、换浏览器或清理网站数据会重新计数。
          </p>
          <p>计数公开且可被修改，仅供估算，不能代表实际人数。{viewer && '此统计查看页不计入访问量。'}</p>
          {canChange ? (
            <label className="usage-choice">
              允许此浏览器参与统计
              <input
                type="checkbox"
                role="switch"
                checked={status === 'yes'}
                onChange={(e) => choose(e.target.checked ? 'yes' : 'no')}
              />
            </label>
          ) : (
            <p className="usage-choice">
              {status === 'blocked'
                ? '浏览器已开启请勿跟踪或全球隐私控制，统计已停用。'
                : '本地存储不可用，统计已停用。'}
            </p>
          )}
          <p>第三方 CountAPI 可见请求的 IP 地址。糯记不发送卡片、令牌或设备编号。关闭后停止新增计数。</p>
        </>
      ) : (
        <>
          <p>此版本不参与网站统计。</p>
          <p>
            <a href="https://inertia-life.github.io/NuoJi/?stats=1" target="_blank" rel="noopener noreferrer">
              在线查看公开统计
            </a>
          </p>
        </>
      )}
    </dialog>
  )
}
