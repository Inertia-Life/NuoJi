import { createContext, useContext, useState } from 'react'
const labels = {
  n: '新建卡片',
  '/': '搜索卡片',
  f: '翻转卡片',
  b: '双面并排',
  tab: '全部显示或遮盖',
  arrowleft: '遮盖上一处',
  arrowright: '显示下一处',
  arrowup: '上一张',
  arrowdown: '下一张',
  r: '快速背诵或退出',
  '1': '不确定',
  '2': '记住',
  'ctrl+s': '保存编辑',
  'ctrl+z': '撤销遮盖',
}
type Action = keyof typeof labels
const actions = Object.keys(labels) as Action[]
type Bindings = Record<Action, string>
const defaults = Object.fromEntries(actions.map((k) => [k, k])) as Bindings
const storage = 'nuoji.controls.v1'
type Options = { bindings: Bindings; quiet: boolean }
const initial = { bindings: defaults, quiet: false }
function load(): Options {
  try {
    const saved = JSON.parse(localStorage.getItem(storage) || 'null')
    if (
      saved &&
      actions.every((k) => typeof saved.bindings[k] === 'string') &&
      new Set(actions.map((k) => saved.bindings[k])).size === actions.length
    )
      return saved
  } catch {}
  return initial
}
function chord(e: KeyboardEvent) {
  return (
    (e.ctrlKey || e.metaKey ? 'ctrl+' : '') +
    (e.altKey ? 'alt+' : '') +
    (e.shiftKey ? 'shift+' : '') +
    e.key.toLowerCase()
  )
}
const symbols: Record<string, string> = {
  tab: 'Tab',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  ' ': '空格',
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  enter: 'Enter',
}
function display(key: string) {
  return key
    .split('+')
    .map((k) => symbols[k] || k.toUpperCase())
    .join('+')
}
export function usePreferences() {
  const [value, set] = useState(load)
  return {
    ...value,
    update: (next: Options) => {
      set(next)
      try {
        localStorage.setItem(storage, JSON.stringify(next))
        return true
      } catch {
        return false
      }
    },
    action: (e: KeyboardEvent) => {
      const key = chord(e)
      return actions.find((a) => value.bindings[a] === key)
    },
    hint: (a: Action) => display(value.bindings[a]),
  }
}
export const Controls = createContext<ReturnType<typeof usePreferences>>(null!)
export function KeySettings() {
  const { bindings, quiet, update, hint } = useContext(Controls)
  const [capture, listen] = useState<Action>()
  const [message, say] = useState('')
  function save(next: Options) {
    say(update(next) ? '已保存到本机' : '本地存储不可用，仅本次生效')
    listen(undefined)
  }
  return (
    <section className="key-settings">
      <label>
        <input type="checkbox" checked={quiet} onChange={() => save({ quiet: !quiet, bindings })} />
        隐藏浏览器划词工具
      </label>
      <p>
        触屏长按选词，拖动两端手柄调整范围。开启后遮盖按钮会避开选区，部分系统菜单和浏览器扩展仍可能出现。
      </p>
      <div>
        <b>快捷键</b>
        <button className="ghost" type="button" onClick={() => save({ quiet, bindings: defaults })}>
          恢复默认
        </button>
      </div>
      <p>点按键位后输入新快捷键，Esc 取消。Ctrl 也可用 ⌘ 代替。部分组合键由系统保留。</p>
      <div className="key-list">
        {actions.map((a) => (
          <div key={a}>
            {labels[a]}
            <button
              type="button"
              aria-label={'更改快捷键「' + labels[a] + '」'}
              aria-pressed={capture === a}
              onClick={() => {
                listen(capture === a ? undefined : a)
                say('')
              }}
              onBlur={() => listen(undefined)}
              onKeyDown={(e) => {
                if (capture !== a) return
                e.preventDefault()
                if (e.key === 'Escape') {
                  listen(undefined)
                  say('')
                  return
                }
                if (
                  e.repeat ||
                  ['Control', 'Meta', 'Alt', 'Shift', 'Process', 'Dead', 'Unidentified'].includes(e.key)
                )
                  return
                const key = chord(e.nativeEvent)
                const taken = actions.find((k) => k !== a && bindings[k] === key)
                if (taken) return say('已用于「' + labels[taken] + '」，请换一个键')
                if (a === 'ctrl+s' && !(e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)))
                  return say('保存编辑请使用 Ctrl、Alt 组合键或功能键')
                save({ bindings: { ...bindings, [a]: key }, quiet })
              }}
            >
              {capture === a ? '按下新键' : hint(a)}
            </button>
          </div>
        ))}
      </div>
      <small role="status">{message}</small>
    </section>
  )
}
