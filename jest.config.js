/** @type {import('ts-jest').JestConfigWithTsJest} */
// 仅测试 Assets/SolderSight/logic 下不依赖 Lens Studio 的纯逻辑模块
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }],
  },
  modulePathIgnorePatterns: ['<rootDir>/Cache', '<rootDir>/Packages', '<rootDir>/Support', '<rootDir>/node_modules'],
  passWithNoTests: true,
};