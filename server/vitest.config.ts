import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    testTimeout: process.env.CI ? 90_000 : 20_000,
    setupFiles: ['./src/frozen.setup.ts'],
    env: {
      PUBLIC_URL: 'https://mayorly.test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-123',
      CONNECTOR_GOOGLE_CLIENT_ID: 'web-client.apps.googleusercontent.com',
      CONNECTOR_GOOGLE_CLIENT_SECRET: 'not-a-real-secret',
      JIRA_SITE: 'jira.test',
      JIRA_EMAIL: 'bot@jira.test',
      JIRA_TOKEN: 'not-a-real-token',
      ADMIN_EMAILS: 'founder@example.com',
    },
  },
})
