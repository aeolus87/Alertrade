/**
 * docs/research/REGISTER.md: parse its two markdown tables (Hypotheses, Runs) and append rows.
 *
 * The register is append-only: existing rows are never edited, reordered or deleted (the
 * `_none yet_` placeholder rows included). Appending re-pads the table's columns the way prettier
 * formats markdown tables (column width = widest cell, minimum 3), so the file stays prettier-clean;
 * only padding whitespace of existing rows can change, never their cell text. Everything outside
 * the two tables is kept byte for byte.
 *
 * Writes are atomic (temp file + rename) under a lock directory (`REGISTER.md.lock`), so two
 * validations finishing together can't lose a row.
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rmdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findRepoRoot } from '../data/store.js'

export type Align = 'left' | 'right' | 'center' | null

export interface MarkdownTable {
  header: string[]
  align: Align[]
  rows: string[][]
  /** Line range of the table in the document: [startLine, endLine). */
  startLine: number
  endLine: number
}

export type RegisterSection = 'hypotheses' | 'runs'

export interface RegisterDoc {
  lines: string[]
  eol: string
  hypotheses: MarkdownTable
  runs: MarkdownTable
}

const HEADINGS: Record<RegisterSection, RegExp> = {
  hypotheses: /^##\s+Hypotheses\s*$/i,
  runs: /^##\s+Runs\s*$/i,
}

/** First cell of a placeholder row ("_none yet_"): not a record. */
export function isPlaceholderRow(row: readonly string[]): boolean {
  return /^_?none yet_?$/i.test((row[0] ?? '').trim())
}

/** Split one table line into trimmed cells; `\|` stays escaped inside a cell. */
export function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '\\|'
      i++
    } else if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  cells.push(cur.trim())
  return cells
}

function parseAlign(cell: string): Align {
  const c = cell.trim()
  const left = c.startsWith(':')
  const right = c.endsWith(':')
  if (left && right) return 'center'
  if (left) return 'left'
  if (right) return 'right'
  return null
}

function isDelimiterRow(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-+:?$/.test(c.trim()))
}

function findTable(lines: readonly string[], section: RegisterSection): MarkdownTable {
  const headingIdx = lines.findIndex((l) => HEADINGS[section].test(l))
  if (headingIdx < 0)
    throw new Error(`REGISTER.md: no '## ${section === 'runs' ? 'Runs' : 'Hypotheses'}' heading`)
  let start = headingIdx + 1
  while (start < lines.length && !lines[start].trim().startsWith('|')) {
    if (/^#{1,2}\s/.test(lines[start])) break
    start++
  }
  if (start >= lines.length || !lines[start].trim().startsWith('|')) {
    throw new Error(`REGISTER.md: no table under the ${section} heading`)
  }
  let end = start
  while (end < lines.length && lines[end].trim().startsWith('|')) end++
  const header = splitRow(lines[start])
  const delim = start + 1 < end ? splitRow(lines[start + 1]) : []
  if (!isDelimiterRow(delim))
    throw new Error(`REGISTER.md: the ${section} table has no delimiter row`)
  const rows = lines.slice(start + 2, end).map(splitRow)
  return {
    header,
    align: header.map((_, i) => parseAlign(delim[i] ?? '')),
    rows,
    startLine: start,
    endLine: end,
  }
}

export function parseRegister(text: string): RegisterDoc {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  return { lines, eol, hypotheses: findTable(lines, 'hypotheses'), runs: findTable(lines, 'runs') }
}

/**
 * Display width as prettier measures it: code points, East Asian wide/fullwidth and emoji count 2,
 * control and combining characters 0.
 */
export function cellWidth(text: string): number {
  let width = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number
    if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)) continue
    if (cp >= 0x300 && cp <= 0x36f) continue
    const wide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe4f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f300 && cp <= 0x1faff) ||
      (cp >= 0x20000 && cp <= 0x3fffd)
    width += wide ? 2 : 1
  }
  return width
}

/** Make arbitrary text safe for one table cell: one line, pipes escaped. */
export function escapeCell(text: string): string {
  return text
    .replace(/\r?\n/g, ' ')
    .replace(/\\\|/g, '|')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Render a table exactly as prettier aligns markdown tables. */
export function renderTable(table: Pick<MarkdownTable, 'header' | 'align' | 'rows'>): string[] {
  const cols = table.header.length
  const all = [table.header, ...table.rows].map((r) =>
    Array.from({ length: cols }, (_, i) => r[i] ?? ''),
  )
  const widths = Array.from({ length: cols }, (_, i) =>
    Math.max(3, ...all.map((r) => cellWidth(r[i]))),
  )
  const renderRow = (row: string[]) =>
    `| ${row
      .map((text, i) => {
        const spaces = widths[i] - cellWidth(text)
        const align = table.align[i] ?? null
        const before = align === 'right' ? spaces : align === 'center' ? Math.floor(spaces / 2) : 0
        return `${' '.repeat(before)}${text}${' '.repeat(spaces - before)}`
      })
      .join(' | ')} |`
  const delimiter = `| ${widths
    .map((w, i) => {
      const align = table.align[i] ?? null
      const first = align === 'center' || align === 'left' ? ':' : '-'
      const last = align === 'center' || align === 'right' ? ':' : '-'
      return `${first}${'-'.repeat(w - 2)}${last}`
    })
    .join(' | ')} |`
  return [renderRow(all[0]), delimiter, ...all.slice(1).map(renderRow)]
}

/** Append rows (cells are escaped) to one table and return the new document text. */
export function appendRows(
  text: string,
  section: RegisterSection,
  rows: ReadonlyArray<readonly string[]>,
): string {
  const doc = parseRegister(text)
  const table = doc[section]
  const cols = table.header.length
  const malformed = table.rows.findIndex((r) => r.length > cols)
  if (malformed >= 0) {
    throw new Error(
      `REGISTER.md ${section}: existing row ${malformed + 1} has more cells than the header; fix it by hand before appending`,
    )
  }
  const added = rows.map((r) => {
    if (r.length !== cols) {
      throw new Error(`REGISTER.md ${section}: a row needs ${cols} cells, got ${r.length}`)
    }
    return r.map(escapeCell)
  })
  const rendered = renderTable({
    header: table.header,
    align: table.align,
    rows: [...table.rows, ...added],
  })
  const lines = [
    ...doc.lines.slice(0, table.startLine),
    ...rendered,
    ...doc.lines.slice(table.endLine),
  ]
  return lines.join(doc.eol)
}

/** Data rows that are records (placeholders excluded). */
export function recordRows(table: MarkdownTable): string[][] {
  return table.rows.filter((r) => !isPlaceholderRow(r))
}

function column(table: MarkdownTable, name: RegExp): number {
  const i = table.header.findIndex((h) => name.test(h))
  if (i < 0) throw new Error(`REGISTER.md: no column matching ${String(name)}`)
  return i
}

/** Run rows whose Hypothesis column is `strategyId`. */
export function runRowsFor(doc: RegisterDoc, strategyId: string): string[][] {
  const col = column(doc.runs, /^hypothesis$/i)
  return recordRows(doc.runs).filter((r) => (r[col] ?? '').replace(/`/g, '').trim() === strategyId)
}

export function hasHypothesis(doc: RegisterDoc, strategyId: string): boolean {
  const col = column(doc.hypotheses, /^id$/i)
  return recordRows(doc.hypotheses).some(
    (r) => (r[col] ?? '').replace(/`/g, '').trim() === strategyId,
  )
}

/** Next run id: R-0001, R-0002, … (max existing + 1). */
export function nextRunId(doc: RegisterDoc): string {
  const col = column(doc.runs, /^run$/i)
  let max = 0
  for (const r of recordRows(doc.runs)) {
    const m = /^R-(\d+)$/.exec((r[col] ?? '').trim())
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `R-${String(max + 1).padStart(4, '0')}`
}

/** Notes of the run rows for `strategyId` that contain `marker` and `paramHash=<hash>`. */
export function markedRuns(
  doc: RegisterDoc,
  strategyId: string,
  marker: string,
  paramHash: string,
): string[][] {
  const notes = column(doc.runs, /^notes$/i)
  return runRowsFor(doc, strategyId).filter((r) => {
    const n = r[notes] ?? ''
    return n.includes(marker) && n.includes(`paramHash=${paramHash}`)
  })
}

// ---------------------------------------------------------------------------
// File I/O
// ---------------------------------------------------------------------------

/** Explicit path > $ALERTRADE_REGISTER > <repo root>/docs/research/REGISTER.md. */
export function resolveRegisterPath(explicit?: string): string {
  if (explicit) return path.resolve(explicit)
  const fromEnv = process.env.ALERTRADE_REGISTER?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  const root =
    findRepoRoot(process.cwd()) ?? findRepoRoot(path.dirname(fileURLToPath(import.meta.url)))
  if (!root)
    throw new Error('Cannot locate the repo root (pnpm-workspace.yaml); pass --register <path>')
  return path.join(root, 'docs', 'research', 'REGISTER.md')
}

export async function readRegister(file: string): Promise<RegisterDoc> {
  return parseRegister(await readFile(file, 'utf8'))
}

async function withLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const lock = `${file}.lock`
  const deadline = Date.now() + 30_000
  for (;;) {
    try {
      await mkdir(lock)
      break
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
      // A lock older than a minute is left over from a crashed process.
      const age = await stat(lock).then(
        (s) => Date.now() - s.mtimeMs,
        () => 0,
      )
      if (age > 60_000) await rmdir(lock).catch(() => {})
      else if (Date.now() > deadline)
        throw new Error(`REGISTER.md is locked (${lock}); remove it if no run is active`)
      else await new Promise((r) => setTimeout(r, 50))
    }
  }
  try {
    return await fn()
  } finally {
    await rmdir(lock).catch(() => {})
  }
}

export interface AppendRequest {
  hypotheses?: ReadonlyArray<readonly string[]>
  /** Run rows built from the run id the register assigns (one id per row, in order). */
  runs?: ReadonlyArray<(runId: string) => readonly string[]>
  /** Skip a hypothesis row whose id already has one. */
  skipExistingHypotheses?: boolean
}

export interface AppendResult {
  runIds: string[]
  hypothesesAdded: number
}

/** Read, append and atomically rewrite the register under its lock. */
export async function appendToRegister(
  file: string,
  request: AppendRequest,
): Promise<AppendResult> {
  return withLock(file, async () => {
    let text = await readFile(file, 'utf8')
    let hypothesesAdded = 0
    if (request.hypotheses?.length) {
      const doc = parseRegister(text)
      const idCol = column(doc.hypotheses, /^id$/i)
      const rows = request.skipExistingHypotheses
        ? request.hypotheses.filter((r) => !hasHypothesis(doc, (r[idCol] ?? '').trim()))
        : request.hypotheses
      if (rows.length) text = appendRows(text, 'hypotheses', rows)
      hypothesesAdded = rows.length
    }
    const runIds: string[] = []
    for (const build of request.runs ?? []) {
      const runId = nextRunId(parseRegister(text))
      text = appendRows(text, 'runs', [build(runId)])
      runIds.push(runId)
    }
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`
    await writeFile(tmp, text)
    await rename(tmp, file)
    return { runIds, hypothesesAdded }
  })
}
