import type { IChartApi } from 'lightweight-charts'

type ViewportTracker = {
  runProgrammatic: (fn: () => void) => void
  dispose: () => void
}

export function trackChartViewport(
  chart: IChartApi,
  userAdjustedRef: { current: boolean },
): ViewportTracker {
  let programmatic = false

  const onRangeChange = () => {
    if (!programmatic) userAdjustedRef.current = true
  }

  chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange)

  return {
    runProgrammatic(fn) {
      programmatic = true
      fn()
      requestAnimationFrame(() => {
        programmatic = false
      })
    },
    dispose() {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange)
    },
  }
}
