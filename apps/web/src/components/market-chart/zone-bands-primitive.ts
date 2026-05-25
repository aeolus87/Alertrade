import type {
  AutoscaleInfo,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  SeriesAttachedParameter,
} from 'lightweight-charts'
import type { ChartZoneBand } from './zone-styles'

type DrawTarget = Parameters<IPrimitivePaneRenderer['draw']>[0]

const MIN_BAND_PX = 6

class BandsRenderer implements IPrimitivePaneRenderer {
  constructor(
    private bands: ChartZoneBand[],
    private seriesParam: SeriesAttachedParameter,
  ) {}

  draw(target: DrawTarget): void {
    const { series } = this.seriesParam

    target.useBitmapCoordinateSpace((scope) => {
      const { context, bitmapSize, horizontalPixelRatio, verticalPixelRatio } = scope
      if (bitmapSize.width <= 0) return

      for (const band of this.bands) {
        const yHigh = series.priceToCoordinate(band.high)
        const yLow = series.priceToCoordinate(band.low)
        if (yHigh === null && yLow === null) continue

        const y1 = yHigh ?? yLow!
        const y2 = yLow ?? yHigh!

        let top = Math.round(Math.min(y1, y2) * verticalPixelRatio)
        let bottom = Math.round(Math.max(y1, y2) * verticalPixelRatio)
        let height = bottom - top

        const minHeight = Math.round(MIN_BAND_PX * verticalPixelRatio)
        if (height < minHeight) {
          const mid = Math.round(((y1 + y2) / 2) * verticalPixelRatio)
          top = mid - Math.floor(minHeight / 2)
          bottom = top + minHeight
          height = minHeight
        }

        let left = 0
        let width = bitmapSize.width

        if (band.timeFrom !== undefined) {
          const chart = this.seriesParam.chart
          const xFrom = chart.timeScale().timeToCoordinate(band.timeFrom as never)
          const xTo =
            band.timeTo !== undefined
              ? chart.timeScale().timeToCoordinate(band.timeTo as never)
              : null

          if (xFrom !== null) {
            left = Math.round(Math.min(xFrom, xTo ?? xFrom) * horizontalPixelRatio)
            if (xTo !== null) {
              width = Math.round(Math.abs(xTo - xFrom) * horizontalPixelRatio)
            } else {
              width = Math.round((bitmapSize.width / horizontalPixelRatio - xFrom) * horizontalPixelRatio)
            }
            if (width < minHeight) width = minHeight
          } else if (xTo !== null) {
            width = Math.round(xTo * horizontalPixelRatio)
            if (width < minHeight) width = minHeight
          }
        } else if (band.timeTo !== undefined) {
          const chart = this.seriesParam.chart
          const xTo = chart.timeScale().timeToCoordinate(band.timeTo as never)
          if (xTo !== null) {
            left = 0
            width = Math.round(xTo * horizontalPixelRatio)
            if (width < minHeight) width = minHeight
          }
        }

        context.fillStyle = band.fill
        context.fillRect(left, top, width, height)
        context.strokeStyle = band.border
        context.lineWidth = Math.max(1, Math.floor(horizontalPixelRatio))
        if (band.dashed) {
          context.setLineDash([
            4 * horizontalPixelRatio,
            4 * horizontalPixelRatio,
          ])
        } else {
          context.setLineDash([])
        }
        context.strokeRect(left, top, width, height)
        context.setLineDash([])
      }
    })
  }
}

class BandsPaneView implements IPrimitivePaneView {
  constructor(private source: ZoneBandsPrimitive) {}

  zOrder() {
    return 'bottom' as const
  }

  renderer(): IPrimitivePaneRenderer | null {
    const bands = this.source.getBands()
    const seriesParam = this.source.getSeriesParam()
    if (!seriesParam || bands.length === 0) return null
    return new BandsRenderer(bands, seriesParam)
  }
}

export class ZoneBandsPrimitive implements ISeriesPrimitive {
  private seriesParam: SeriesAttachedParameter | null = null
  private readonly views: BandsPaneView[]
  private bands: ChartZoneBand[] = []

  constructor() {
    this.views = [new BandsPaneView(this)]
  }

  attached(param: SeriesAttachedParameter): void {
    this.seriesParam = param
  }

  detached(): void {
    this.seriesParam = null
  }

  paneViews() {
    return this.views
  }

  updateAllViews(): void {}

  autoscaleInfo(): AutoscaleInfo | null {
    if (this.bands.length === 0) return null

    let min = Infinity
    let max = -Infinity
    for (const band of this.bands) {
      min = Math.min(min, band.low)
      max = Math.max(max, band.high)
    }

    return {
      priceRange: { minValue: min, maxValue: max },
    }
  }

  setBands(bands: ChartZoneBand[]): void {
    this.bands = bands
    this.seriesParam?.requestUpdate()
  }

  getBands() {
    return this.bands
  }

  getSeriesParam() {
    return this.seriesParam
  }
}
