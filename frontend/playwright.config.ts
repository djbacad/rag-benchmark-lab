import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 120000,
  expect: { timeout: 30000 },
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:8051', viewport: { width: 1366, height: 900 } },
  webServer: {
    command:
      process.platform === 'win32'
        ? '.venv\\Scripts\\python.exe -m tests.browser_server'
        : '.venv/bin/python -m tests.browser_server',
    cwd: '../backend',
    url: 'http://127.0.0.1:8051/api/catalog',
    timeout: 60000,
  },
})
