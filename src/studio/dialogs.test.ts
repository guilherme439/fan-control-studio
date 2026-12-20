import { describe, expect, it } from 'vitest'
import { dialogs } from './dialogs.svelte'

describe('dialogs', () => {
  it('resolves a choice with the value picked, and closes', async () => {
    const answer = dialogs.choose('Unsaved changes', 'Save?', [
      { value: 'cancel', label: 'Cancel' },
      { value: 'save', label: 'Save', tone: 'primary' },
    ])
    expect(dialogs.current).toMatchObject({ type: 'choice', title: 'Unsaved changes' })
    dialogs.current!.resolve('save')
    expect(await answer).toBe('save')
    expect(dialogs.current).toBeNull()
  })

  it('confirms only on the confirming button, not on Cancel or on dismissing', async () => {
    const yes = dialogs.confirm('Delete', 'Sure?', 'Delete', true)
    const current = dialogs.current
    expect(current?.type === 'choice' && current.choices.map((c) => [c.value, c.tone])).toEqual([
      ['cancel', 'plain'],
      ['ok', 'danger'],
    ])
    dialogs.current!.resolve('ok')
    expect(await yes).toBe(true)

    const cancelled = dialogs.confirm('Delete', 'Sure?', 'Delete')
    dialogs.current!.resolve('cancel')
    expect(await cancelled).toBe(false)

    const dismissed = dialogs.confirm('Delete', 'Sure?', 'Delete')
    dialogs.current!.resolve(null)
    expect(await dismissed).toBe(false)
  })

  it('asks for text with an empty start and a validator that accepts anything, unless given', async () => {
    const name = dialogs.prompt({ title: 'New configuration', label: 'Name', confirmLabel: 'Create' })
    const current = dialogs.current
    if (current?.type !== 'prompt') throw new Error('expected a prompt')
    expect(current.initial).toBe('')
    expect(current.validate('anything')).toBeNull()
    current.resolve('Quiet')
    expect(await name).toBe('Quiet')

    const checked = dialogs.prompt({
      title: 'Rename',
      label: 'Name',
      initial: 'Quiet',
      confirmLabel: 'Rename',
      validate: (v) => (v === 'Quiet' ? 'Same name' : null),
    })
    const again = dialogs.current
    if (again?.type !== 'prompt') throw new Error('expected a prompt')
    expect(again.initial).toBe('Quiet')
    expect(again.validate('Quiet')).toBe('Same name')
    again.resolve(null)
    expect(await checked).toBeNull()
  })

  it('dismisses a question still open when another is asked, so its caller is not left waiting', async () => {
    // Closing the window while a save asks about a conflict, for example.
    const first = dialogs.choose('The file changed', '…', [{ value: 'overwrite', label: 'Replace' }])
    const second = dialogs.confirm('Close', 'Close anyway?', 'Close')
    expect(await first).toBeNull()
    expect(dialogs.current).toMatchObject({ title: 'Close' })
    dialogs.current!.resolve('ok')
    expect(await second).toBe(true)
  })
})
