// Short messages that come and go on their own.

export interface Toast {
  id: number
  tone: 'info' | 'success' | 'error'
  message: string
  action?: { label: string; run: () => void }
}

const SHOWN_MS = 4500
const SHOWN_WITH_ACTION_MS = 8000
const ERROR_SHOWN_MS = 9000

class Toasts {
  list = $state<Toast[]>([])
  #lastId = 0

  show(tone: Toast['tone'], message: string, action?: Toast['action']) {
    const id = ++this.#lastId
    this.list = [...this.list, { id, tone, message, action }]
    setTimeout(() => this.dismiss(id), tone === 'error' ? ERROR_SHOWN_MS : action ? SHOWN_WITH_ACTION_MS : SHOWN_MS)
  }

  dismiss(id: number) {
    this.list = this.list.filter((toast) => toast.id !== id)
  }
}

export const toasts = new Toasts()
