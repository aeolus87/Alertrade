/**
 * Fixtures shared by the validate tests (not exported from the package barrel).
 */
/** Same shape as docs/research/REGISTER.md before the first row. */
export const REGISTER_TEMPLATE = `# Research register

Every hypothesis and every test run, **including failures**, in order. Never edit or delete a row; add a new one.

## Hypotheses

| ID         | Registered | Spec file | Family | Hypothesis (one line) | Pass bars set? | Status |
| ---------- | ---------- | --------- | ------ | --------------------- | -------------- | ------ |
| _none yet_ |            |           |        |                       |                |        |

## Runs

| Run        | Date | Hypothesis | Stage | Data (exchange, basket, dates, data hash) | Trades | Expectancy (R, net) | PF (R) | Max DD | Verdict | Notes |
| ---------- | ---- | ---------- | ----- | ----------------------------------------- | ------ | ------------------- | ------ | ------ | ------- | ----- |
| _none yet_ |      |            |       |                                           |        |                     |        |        |         |       |
`
