/** ロジック層のみを Node でテストする（React Native の画面はテスト対象外） */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: { strict: true, esModuleInterop: true, target: 'es2022', module: 'commonjs', isolatedModules: true }, diagnostics: false }] },
  testRegex: '\\.test\\.ts$',
};
