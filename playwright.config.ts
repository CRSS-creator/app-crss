import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir:'./e2e',
  testMatch:'**/*.spec.ts',
  fullyParallel:false,
  workers:1,
  retries:0,
  forbidOnly:!!process.env.CI,
  timeout:45000,
  expect:{timeout:12000},
  outputDir:'test-results/browser',
  reporter:[['list'],['html',{outputFolder:'playwright-report',open:'never'}],['junit',{outputFile:'test-results/browser.xml'}]],
  use:{baseURL:'http://127.0.0.1:3210',serviceWorkers:'block',trace:'retain-on-failure',screenshot:'only-on-failure',video:'retain-on-failure',timezoneId:'Europe/Warsaw',locale:'pl-PL'},
  projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}],
  webServer:[
    {command:'node e2e/mock-backend.mjs',url:'http://127.0.0.1:54329/__test/health',reuseExistingServer:false,timeout:30000},
    {command:'node scripts/start-browser-test-server.mjs',url:'http://127.0.0.1:3210/login',reuseExistingServer:false,timeout:90000},
  ],
});
