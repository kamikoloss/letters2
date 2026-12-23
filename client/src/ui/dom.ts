type Props = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>

/**
 * 要素を作る. children の文字列はテキストとして入るので, エスケープは不要.
 * props の on～ はイベント, それ以外は属性になる
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue
    if (typeof value === 'function') el.addEventListener(key.slice(2), value)
    else el.setAttribute(key, value === true ? '' : String(value))
  }
  el.append(...children.filter((child) => child !== null && child !== false))
  return el
}

/** モーダルを開く. 閉じるまで待ち, 押されたボタンの番号を返す (Esc は -1) */
export function openDialog(title: string, body: Node[], buttons: string[]): Promise<number> {
  return new Promise((resolve) => {
    let result = -1
    const dialog = h(
      'dialog',
      {},
      h('h2', {}, title),
      ...body,
      h(
        'div',
        { class: 'buttons' },
        ...buttons.map((label, i) =>
          h(
            'button',
            {
              type: 'button',
              class: i === buttons.length - 1 ? 'primary' : null,
              onclick: () => {
                result = i
                dialog.close()
              },
            },
            label,
          ),
        ),
      ),
    )
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(result)
    })
    document.body.append(dialog)
    dialog.showModal()
    // 下のボタンにフォーカスが移って, 長い本文が途中から表示されるのを防ぐ
    dialog.scrollTop = 0
  })
}
