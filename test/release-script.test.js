import test from 'node:test'
import assert from 'node:assert/strict'
import { nextVersion } from '../scripts/release.mjs'

test('the release version is raised by patch, minor or major', () => {
  assert.equal(nextVersion('1.0.2', 'patch'), '1.0.3')
  assert.equal(nextVersion('1.0.2', ''), '1.0.3', 'patch is the default')
  assert.equal(nextVersion('1.0.2', undefined), '1.0.3')
  assert.equal(nextVersion('1.0.2', 'minor'), '1.1.0')
  assert.equal(nextVersion('1.4.2', 'major'), '2.0.0')
})

test('an explicit release version must be x.y.z and higher than the current one', () => {
  assert.equal(nextVersion('1.0.2', '1.2.0'), '1.2.0')
  assert.equal(nextVersion('1.0.2', ' v1.0.10 '), '1.0.10', 'a leading v and spaces are allowed')
  assert.equal(nextVersion('1.9.9', '2.0.0'), '2.0.0')
  assert.throws(() => nextVersion('1.0.2', '1.0.2'), /not higher/)
  assert.throws(() => nextVersion('1.2.0', '1.1.9'), /not higher/)
  assert.throws(() => nextVersion('1.0.2', '1.0'), /patch, minor, major/)
  assert.throws(() => nextVersion('1.0.2', '1.0.3; rm -rf /'), /patch, minor, major/, 'nothing but a version gets through')
  assert.throws(() => nextVersion('1.0.2-beta', 'patch'), /not x\.y\.z/)
})
