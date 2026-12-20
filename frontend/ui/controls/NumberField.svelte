<script lang="ts">
  // A whole number, committed as one step of history when it is changed.

  let {
    value,
    min,
    max,
    unit,
    label,
    onchange,
  }: { value: number; min: number; max: number; unit: string; label: string; onchange: (v: number) => void } = $props()

  let draft = $derived(String(value))

  function commit() {
    const parsed = Math.round(Number(draft))
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      draft = String(value)
      return
    }
    const clamped = Math.min(max, Math.max(min, parsed))
    draft = String(clamped)
    if (clamped !== value) onchange(clamped)
  }
</script>

<label class="number">
  <input
    class="field"
    type="number"
    inputmode="numeric"
    {min}
    {max}
    step="1"
    aria-label={label}
    bind:value={draft}
    onchange={commit}
    onkeydown={(e) => e.key === 'Enter' && commit()}
  />
  <span class="unit">{unit}</span>
</label>

<style>
  .number {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  input {
    width: 54px;
    text-align: right;
  }
  .unit {
    color: var(--muted);
    font-size: 12.5px;
    min-width: 16px;
  }
</style>
