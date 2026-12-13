// Drag-and-drop ordering for a list of rows, with pointer events so it works with touch as well as a mouse.
// A row is dragged by its handle; the other rows slide aside to show where it will land.
// onMove(from, to) is called on release when the position changed. Rows before minIndex() cannot be
// passed (for example the home place, which stays first).
export function sortable(list, { rowSelector, handleSelector = '.drag-handle', minIndex = () => 0, onMove }) {
  for (const handle of list.querySelectorAll(handleSelector)) {
    handle.addEventListener('pointerdown', (event) => start(event, handle))
  }

  function start(event, handle) {
    if (event.button !== 0) return
    const rows = [...list.querySelectorAll(rowSelector)]
    const dragged = handle.closest(rowSelector)
    const from = rows.indexOf(dragged)
    if (from < 0) return
    event.preventDefault()
    const rects = rows.map((row) => row.getBoundingClientRect())
    const middles = rects.map((rect) => rect.top + rect.height / 2)
    // The panel is drawn scaled (#app-root is 80 %); screen pixels are turned into the rows' own pixels.
    const listHeight = list.getBoundingClientRect().height
    const scale = list.offsetHeight && listHeight ? listHeight / list.offsetHeight : 1
    const lowest = Math.max(0, Math.min(minIndex(), from))
    const startY = event.clientY
    const minDy = rects[lowest].top - rects[from].top
    const maxDy = rects.at(-1).bottom - rects[from].bottom
    let to = from

    handle.setPointerCapture?.(event.pointerId)
    list.classList.add('sorting')
    dragged.classList.add('dragging')

    function move(moveEvent) {
      const dy = Math.max(minDy, Math.min(maxDy, moveEvent.clientY - startY))
      const center = middles[from] + dy
      // The new position is the number of other rows whose middle the dragged row's middle has reached.
      // Reaching counts from either side, so a row dragged to the very end lands there.
      to = middles.filter((middle, index) => index !== from && (index < from ? middle < center : middle <= center)).length
      to = Math.max(lowest, Math.min(rows.length - 1, to))
      const shift = rects[from].height / scale
      rows.forEach((row, index) => {
        if (index === from) {
          row.style.transform = `translateY(${dy / scale}px)`
        } else if (index > from && index <= to) {
          row.style.transform = `translateY(${-shift}px)`
        } else if (index < from && index >= to) {
          row.style.transform = `translateY(${shift}px)`
        } else {
          row.style.transform = ''
        }
      })
    }

    function end(endEvent) {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', end)
      handle.removeEventListener('pointercancel', end)
      for (const row of rows) row.style.transform = ''
      list.classList.remove('sorting')
      dragged.classList.remove('dragging')
      if (endEvent.type === 'pointerup' && to !== from) onMove(from, to)
    }

    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
  }
}
