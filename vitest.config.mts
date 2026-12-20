import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
    // 各テストの前に vi.unstubAllGlobals() を自動で呼ぶ。
    // vi.clearAllMocks() 相当の clearMocks は Vitest 5 から既定で true のため書かない
    unstubGlobals: true,
    // Stryker の sandbox (.stryker-tmp) は test/ を複製するため、残っていても拾わない
    exclude: [...configDefaults.exclude, '.stryker-tmp/**'],
    coverage: {
      enabled: true,
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/@types/**'],
    },
  },
});
