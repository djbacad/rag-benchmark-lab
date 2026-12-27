import { test, expect } from '@playwright/test'

test('combine FinanceBench splits without mixing old and new vector indexes', async ({ page }) => {
  const config = { mode: 'live', model: 'gpt-5.4-mini', top_k: 6, chunk: 600, budget: 4800, grade: true }
  const answer = { done: true, grade: { correct: true } }
  const miss = { done: true, grade: { correct: false } }
  const rows = ['Practice', 'Test', 'Test'].map((split, i) => ({
    id: String(i),
    batch: 'all',
    created: '2026-01-01T00:00:00Z',
    answerable: true,
    case_id: 'sample-' + i,
    doc: i === 0 ? '3M_2018_10K' : 'BOEING_2022_10K',
    dataset: 'FinanceBench',
    split,
    done: true,
    question: 'Sample',
    category: 'Lookup',
    config: i === 2 ? config : { ...config, vector_store: 'chroma' },
    results: { pageindex: answer, vector: i === 0 ? miss : answer },
  }))
  await page.route('**/api/runs', (route) => route.fulfill({ json: rows }))
  await page.goto('/#analytics/all')
  await expect(page.getByLabel('Dataset and split')).toHaveValue('FinanceBench · Practice + Test')
  await expect(page.getByLabel('Chart metric')).toHaveValue('correct')
  const configSelect = page.getByLabel('Configuration')
  await expect(configSelect).toHaveValue(/ChromaDB/)
  await expect(page.locator('.bar-row').first()).toContainText('n = 2')
  await configSelect.selectOption({ index: 1 })
  await expect(configSelect).toHaveValue(/NumPy/)
  await expect(page.locator('.bar-row').first()).toContainText('n = 1')
})

test('select a live vector index and remember it independently of preview', async ({ page }) => {
  await page.route('**/api/catalog', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ json: { ...(await response.json()), configured: true } })
  })
  await page.goto('/')
  const settings = page.getByLabel('Comparison settings')
  const search = page.getByLabel('Vector search')
  await settings.click()
  await expect(search).toHaveValue('chroma')
  await search.selectOption('numpy')
  await page.getByText('Save settings').click()
  await page.reload()
  await settings.click()
  await expect(search).toHaveValue('numpy')
  await page.getByRole('combobox', { name: 'Mode', exact: true }).selectOption('preview')
  await expect(search).toHaveCount(0)
  await page.getByText('Reset defaults').click()
  await expect(search).toHaveValue('chroma')
})

test('review PDF evidence, vote, replay, and run a batch without an API key', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByText('What would you like to compare?').waitFor()
  await page.locator('.examples button').first().click()
  await page.getByRole('button', { name: 'Compare answers' }).click()
  await expect(page.locator('.answers .answer')).toHaveCount(2)
  await expect(page.locator('.vote')).toBeVisible()
  await expect(page.locator('.error')).toHaveCount(0)
  await page.locator('.answers .cite').first().click()
  await expect(page.locator('.highlight').first()).toBeVisible()
  await page.getByLabel('Next page').click()
  await expect(page.getByText('Return to evidence')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.review-toggle').click()
  await expect(page.locator('.reference-body')).toContainText('1577')
  await page.getByText('Retry with reference pages').click()
  await expect(page.locator('article.reference .cite').first()).toBeVisible()
  await page.getByRole('button', { name: 'Tie', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Tie', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.reload()
  await expect(page.getByRole('button', { name: 'Tie', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.locator('.answer.vector .evidence-link').click()
  await expect(page.locator('.vector .quotes')).toBeVisible()
  await page.locator('.answer.vector summary').first().click()
  await expect(page.locator('.answer.vector .hit').first()).toBeVisible()
  await page.locator('nav').getByText('Documents').click()
  await page.locator('.doc-row .item').first().click()
  await page.getByPlaceholder('Find text in index').fill('Cash')
  await expect(page.locator('.index-rows button').first()).toBeVisible()
  await page.getByText('Passages ·', { exact: false }).click()
  await page.locator('.index-rows button').first().click()
  await expect(page.locator('.highlight').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('nav').getByText('Benchmarks').click()
  await page.getByLabel('Question set').selectOption('FinanceBench')
  await page.getByRole('button', { name: /^All · / }).click()
  await expect(
    page.getByLabel('Filter by report').locator('option[value="BOEING_2022_10K"]'),
  ).toHaveCount(1)
  await page.getByLabel('Filter by report').selectOption('3M_2018_10K')
  await page.getByText('Select all 2 visible questions').click()
  await page.getByRole('button', { name: 'Run 2 questions' }).click()
  await expect(page.locator('.batch').first()).toContainText('Complete · 2/2')
  await page.getByRole('button', { name: 'Results' }).first().click()
  await expect(page.locator('.bar-row').first()).toContainText('n = 2')
  await page.getByLabel('Chart metric').selectOption('seconds')
  await expect(page.locator('.run-link')).toHaveCount(2)
  await page.locator('.run-link').first().click()
  await expect(page.locator('.map')).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.mobile-toggle')).toBeVisible()
  await page.getByLabel('Comparison settings').click()
  await page.getByLabel('Maximum results').selectOption('4')
  await page.getByText('Save settings').click()
  await page.getByLabel('Comparison settings').click()
  await expect(page.getByLabel('Maximum results')).toHaveValue('4')
  await page.keyboard.press('Escape')
  expect(await page.locator('.scroller').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(errors).toEqual([])
})

test('filter Lab 60, inspect reference lines and keep unanswerable questions separate', async ({
  page,
}) => {
  await page.goto('/#benchmarks')
  await expect(page.getByLabel('Question set')).toHaveValue('Lab 60')
  await expect(page.locator('.question-row')).toHaveCount(50)
  await page.getByRole('button', { name: 'Test · 10' }).click()
  await expect(page.locator('.question-row')).toHaveCount(10)
  await expect(page.locator('.question-row').first()).toContainText('Boeing')
  await page.getByRole('button', { name: 'Practice · 50' }).click()
  await page.getByLabel('Filter by report').selectOption('3M_2018_10K')
  await page.getByLabel('Filter category').selectOption('Lookup')
  await page.getByText('Select all 2 visible questions').click()
  await page.getByRole('button', { name: 'Run 2 questions' }).click()
  const labBatch = page.locator('.batch').filter({ hasText: 'Lab 60 · Practice' }).first()
  await expect(labBatch).toContainText('Complete · 2/2')
  await labBatch.getByRole('button', { name: 'Results' }).click()
  await expect(page.getByLabel('Dataset and split')).toHaveValue('Lab 60 · Practice')
  await expect(page.getByLabel('Chart metric')).toHaveValue('evidence_recall')
  await expect(page.locator('.bar-row').first()).toContainText('n = 2')
  await page.locator('.run-link').filter({ hasText: 'manufacturing facilities' }).click()
  await page.locator('.review-toggle').click()
  await expect(page.locator('.reference-body')).toContainText('75 facilities across 29 states')
  await page.getByRole('button', { name: 'Page 12 · L17', exact: true }).click()
  await expect(page.locator('.highlight').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('nav').getByText('Benchmarks').click()
  await page.getByLabel('Filter category').selectOption('Unanswerable')
  await expect(page.locator('.question-row')).toHaveCount(10)
  await page.getByLabel('Load in Compare').first().click()
  await page.getByRole('button', { name: 'Compare answers' }).click()
  await page.locator('.review-toggle').click()
  await expect(page.locator('.reference-body')).toContainText('The report does not disclose')
  await expect(page.getByText('Retry with reference pages')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#benchmarks')
  await expect(page.getByLabel('Question set')).toBeVisible()
  expect(await page.locator('.scroller').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('paired metrics separate missing grades, refusals, evidence and test cases', async ({ page }) => {
  const record = {
    created: '2026-01-01T00:00:00Z',
    doc: '3M_2018_10K',
    dataset: 'Lab 60',
    split: 'Practice',
    category: 'Lookup',
    question: 'Sample',
    done: true,
    answerable: true,
    config: { mode: 'live', model: 'gpt-5.4-mini', top_k: 6, chunk: 600, budget: 4800, grade: true },
  }
  const correct = {
    done: true,
    evidence_recall: 1,
    grade: { correct: true, supported_correct: true, grounded: true, abstained: false },
  }
  const refusal = {
    done: true,
    evidence_recall: 0,
    grade: { correct: false, supported_correct: false, grounded: true, abstained: true },
  }
  const noAnswer = { done: true, grade: { correct: true, abstained: true, supported_correct: null } }
  const guess = { done: true, grade: { correct: false, abstained: false, supported_correct: null } }
  const rows = [
    { ...record, results: { pageindex: correct, vector: refusal } },
    {
      ...record,
      results: {
        pageindex: { ...correct, grade: { ...correct.grade, supported_correct: false } },
        vector: correct,
      },
    },
    {
      ...record,
      results: {
        pageindex: correct,
        vector: { done: true, evidence_recall: 0.5, grade_error: 'missing' },
      },
    },
    {
      ...record,
      answerable: false,
      category: 'Unanswerable',
      results: { pageindex: guess, vector: noAnswer },
    },
    {
      ...record,
      split: 'Test',
      doc: 'BOEING_2022_10K',
      results: { pageindex: correct, vector: correct },
    },
  ].map((r, i) => ({ ...r, id: String(i), case_id: 'fixture-' + i }))
  await page.route('**/api/runs', (route) => route.fulfill({ json: rows }))
  await page.goto('/#analytics')
  const values = (name: string) =>
    page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name, exact: true }) })
      .locator('td')
  await expect(page.getByLabel('Chart metric')).toHaveValue('supported_correct')
  await expect(values('Supported accuracy')).toHaveText(['Supported accuracy', '2', '50%', '50%'])
  await expect(values('Answer accuracy')).toHaveText(['Answer accuracy', '2', '100%', '50%'])
  await expect(values('False refusal')).toHaveText(['False refusal', '2', '0%', '50%'])
  await expect(values('Correct abstention')).toHaveText(['Correct abstention', '1', '0%', '100%'])
  await expect(values('Evidence coverage')).toHaveText(['Evidence coverage', '3', '100%', '50%'])
  await page.getByLabel('Dataset and split').selectOption('Lab 60 · Test')
  await expect(values('Answer accuracy')).toHaveText(['Answer accuracy', '1', '100%', '100%'])
})
