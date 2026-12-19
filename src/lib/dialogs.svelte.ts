// Questions the interface asks: confirmations, names, choices. One at a time.

export interface Choice<T extends string> {
  value: T
  label: string
  tone?: 'primary' | 'danger' | 'plain'
}

export type DialogRequest =
  | {
      type: 'choice'
      title: string
      message: string
      choices: Choice<string>[]
      resolve: (value: string | null) => void
    }
  | {
      type: 'prompt'
      title: string
      message?: string
      label: string
      initial: string
      confirmLabel: string
      validate: (value: string) => string | null
      resolve: (value: string | null) => void
    }

class Dialogs {
  current = $state<DialogRequest | null>(null)

  /** Shows a question. One still open is dismissed (its caller gets null),
   * so no caller is left waiting on a question nobody can see any more. */
  #show(request: DialogRequest) {
    this.current?.resolve(null)
    this.current = request
  }

  /** Asks to pick one of `choices`; null if dismissed. */
  choose<T extends string>(title: string, message: string, choices: Choice<T>[]): Promise<T | null> {
    return new Promise((resolve) => {
      this.#show({
        type: 'choice',
        title,
        message,
        choices,
        resolve: (v) => {
          this.current = null
          resolve(v as T | null)
        },
      })
    })
  }

  async confirm(title: string, message: string, confirmLabel: string, danger = false): Promise<boolean> {
    const answer = await this.choose(title, message, [
      { value: 'cancel', label: 'Cancel', tone: 'plain' },
      { value: 'ok', label: confirmLabel, tone: danger ? 'danger' : 'primary' },
    ])
    return answer === 'ok'
  }

  /** Asks for a line of text; null if dismissed. */
  prompt(options: {
    title: string
    message?: string
    label: string
    initial?: string
    confirmLabel: string
    validate?: (value: string) => string | null
  }): Promise<string | null> {
    return new Promise((resolve) => {
      this.#show({
        type: 'prompt',
        title: options.title,
        message: options.message,
        label: options.label,
        initial: options.initial ?? '',
        confirmLabel: options.confirmLabel,
        validate: options.validate ?? (() => null),
        resolve: (v) => {
          this.current = null
          resolve(v)
        },
      })
    })
  }
}

export const dialogs = new Dialogs()
