import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  appendRows,
  appendToRegister,
  cellWidth,
  escapeCell,
  hasHypothesis,
  markedRuns,
  nextRunId,
  parseRegister,
  recordRows,
  renderTable,
  runRowsFor,
  splitRow,
} from './register.js'
import { runRow } from './register-rows.js'
import { REGISTER_TEMPLATE } from './test-fixtures.js'

const run = (id: string, hyp: string, notes = '') =>
  runRow({
    date: '2026-12-08',
    hypothesis: hyp,
    stage: 'validate-is',
    data: 'binance majors 1h 2019-01-01 → 2024-01-01 data abc',
    trades: 10,
    expectancyR: -0.5,
    profitFactorR: 0.7,
    maxDd: '5.0% / 3.0R',
    verdict: 'FAIL',
    notes,
  })(id)

describe('REGISTER.md parsing', () => {
  it('splits rows, keeping escaped pipes in a cell', () => {
    expect(splitRow('| a | b \\| c |  |')).toStrictEqual(['a', 'b \\| c', ''])
    expect(escapeCell('x | y\nz')).toBe('x \\| y z')
    expect(escapeCell('already \\| escaped')).toBe('already \\| escaped')
  })

  it('finds both tables and ignores the placeholder rows as records', () => {
    const doc = parseRegister(REGISTER_TEMPLATE)
    expect(doc.hypotheses.header[0]).toBe('ID')
    expect(doc.runs.header).toHaveLength(11)
    expect(doc.runs.rows).toHaveLength(1)
    expect(recordRows(doc.runs)).toHaveLength(0)
    expect(nextRunId(doc)).toBe('R-0001')
  })

  it('measures display width like prettier', () => {
    expect(cellWidth('abc')).toBe(3)
    expect(cellWidth('→ − ≥')).toBe(5)
    expect(cellWidth('漢字')).toBe(4)
  })
})

describe('REGISTER.md append', () => {
  it('round-trips: existing rows keep their cell text and order, new rows come last', () => {
    const once = appendRows(REGISTER_TEMPLATE, 'runs', [
      run('R-0001', 'TEAM-01', 'first | with pipe'),
    ])
    const twice = appendRows(once, 'runs', [
      run('R-0002', 'BASE-3', 'a much longer note that widens the column a lot'),
    ])
    const before = parseRegister(once)
    const after = parseRegister(twice)
    expect(after.runs.rows.slice(0, before.runs.rows.length)).toStrictEqual(before.runs.rows)
    expect(after.runs.rows).toHaveLength(3)
    expect(after.runs.rows[0][0]).toBe('_none yet_')
    expect(after.runs.rows[1][10]).toBe('first \\| with pipe')
    expect(after.runs.rows[2][2]).toBe('BASE-3')
    // Everything outside the Runs table is byte-identical.
    const outside = (text: string) => {
      const lines = text.split('\n')
      const d = parseRegister(text)
      return [...lines.slice(0, d.runs.startLine), ...lines.slice(d.runs.endLine)].join('\n')
    }
    expect(outside(twice)).toBe(outside(REGISTER_TEMPLATE))
    // The hypotheses table is untouched.
    expect(after.hypotheses).toStrictEqual(parseRegister(REGISTER_TEMPLATE).hypotheses)
  })

  it('aligns columns the way prettier does (padded, min width 3, alignment colons kept)', () => {
    const lines = renderTable({
      header: ['A', 'Long header'],
      align: [null, 'right'],
      rows: [
        ['x', '1'],
        ['yy', '22'],
      ],
    })
    expect(lines).toStrictEqual([
      '| A   | Long header |',
      '| --- | ----------: |',
      '| x   |           1 |',
      '| yy  |          22 |',
    ])
    const text = appendRows(REGISTER_TEMPLATE, 'runs', [run('R-0001', 'TEAM-01')])
    const table = text
      .split('\n')
      .filter(
        (l) =>
          l.startsWith('| Run') ||
          l.startsWith('| R-0001') ||
          l.startsWith('| ---') ||
          l.startsWith('| _none'),
      )
    const widths = new Set(table.slice(2).map((l) => cellWidth(l)))
    expect(widths.size).toBe(1)
  })

  it('refuses rows with the wrong number of cells', () => {
    expect(() => appendRows(REGISTER_TEMPLATE, 'runs', [['R-0001', 'too few']])).toThrow(
      /needs 11 cells/,
    )
  })

  it('finds run rows by hypothesis and marker rows by paramHash', () => {
    let text = REGISTER_TEMPLATE
    text = appendRows(text, 'runs', [
      run('R-0001', 'TEAM-01', 'UNSEALED via run --unseal paramHash=aaaa1111'),
    ])
    text = appendRows(text, 'runs', [run('R-0002', 'TEAM-01', 'paramHash=bbbb2222')])
    text = appendRows(text, 'runs', [
      run('R-0003', 'PA-14', 'VIEWED-SEALED (pre-guard) paramHash=aaaa1111'),
    ])
    const doc = parseRegister(text)
    expect(runRowsFor(doc, 'TEAM-01')).toHaveLength(2)
    expect(runRowsFor(doc, 'PA-14')).toHaveLength(1)
    expect(markedRuns(doc, 'TEAM-01', 'UNSEALED', 'aaaa1111')).toHaveLength(1)
    expect(markedRuns(doc, 'TEAM-01', 'UNSEALED', 'bbbb2222')).toHaveLength(0)
    expect(markedRuns(doc, 'PA-14', 'UNSEALED', 'aaaa1111')).toHaveLength(0)
    expect(nextRunId(doc)).toBe('R-0004')
  })
})

describe('appendToRegister (file)', () => {
  let dir: string
  let file: string
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'alertrade-register-'))
    file = path.join(dir, 'REGISTER.md')
    await writeFile(file, REGISTER_TEMPLATE)
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('assigns sequential run ids, skips existing hypotheses and survives concurrent writers', async () => {
    const hyp = [
      'TEAM-01',
      '2026-12-08',
      'specs/TEAM-01.json',
      'F2',
      'trend pullbacks pay',
      'yes',
      'pre-registered',
    ]
    const first = await appendToRegister(file, {
      hypotheses: [hyp],
      runs: [(id) => run(id, 'TEAM-01')],
      skipExistingHypotheses: true,
    })
    expect(first).toStrictEqual({ runIds: ['R-0001'], hypothesesAdded: 1 })
    const again = await appendToRegister(file, { hypotheses: [hyp], skipExistingHypotheses: true })
    expect(again.hypothesesAdded).toBe(0)
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        appendToRegister(file, { runs: [(id) => run(id, `S-${i}`)] }),
      ),
    )
    const ids = results.flatMap((r) => r.runIds).sort()
    expect(ids).toStrictEqual(['R-0002', 'R-0003', 'R-0004', 'R-0005', 'R-0006', 'R-0007'])
    const doc = parseRegister(await readFile(file, 'utf8'))
    expect(recordRows(doc.runs)).toHaveLength(7)
    expect(hasHypothesis(doc, 'TEAM-01')).toBe(true)
    expect(recordRows(doc.hypotheses)).toHaveLength(1)
  })
})
