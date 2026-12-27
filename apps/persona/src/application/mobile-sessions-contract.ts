import assert from "node:assert/strict"
import { mock } from "node:test"
import { queryOne, run } from "../infra/db/pool.js"
import {
  authenticateMobileDevice, createMobilePairingCode, pairMobileDevice, rotateMobileTokens,
} from "./mobile-sessions.js"

export function verifyMobileSessions(first: string, second: string) {
  const changes = () => queryOne("SELECT total_changes() AS n").n
  let now = Date.now() + 60_000
  const clock = mock.method(Date, "now", () => now)
  try {
    const before = changes()
    assert(authenticateMobileDevice(first, false, "ignored"))
    assert.equal(changes(), before)
    assert(authenticateMobileDevice(first))
    assert(authenticateMobileDevice(second))
    assert.equal(changes(), before + 2)
    now += 59_999
    assert(authenticateMobileDevice(first, true, "1.7.1+todos"))
    assert.equal(changes(), before + 2)
    now++
    assert(authenticateMobileDevice(first))
    assert.equal(changes(), before + 3)
    assert(authenticateMobileDevice(first, true, "new"))
    assert(authenticateMobileDevice(first, true, "new"))
    assert.equal(changes(), before + 4)
  } finally {
    clock.mock.restore()
  }

  const session = pairMobileDevice(createMobilePairingCode())
  assert(session)
  run(`CREATE TEMP TRIGGER fail_metadata BEFORE UPDATE ON mobile_devices
       BEGIN SELECT RAISE(ROLLBACK, 'sensitive fixture'); END`)
  const warning = mock.method(console, "warn", () => {})
  let rotated
  try {
    assert(authenticateMobileDevice(session.accessToken, true, "upgrade"))
    rotated = rotateMobileTokens(session.refreshToken, "upgrade")
    assert(rotated)
    assert.equal(authenticateMobileDevice(session.accessToken), null)
    assert.equal(rotateMobileTokens(session.refreshToken), null)
    assert.deepEqual(warning.mock.calls.map(call => call.arguments), [
      ["Mobile device metadata update failed"], ["Mobile device metadata update failed"],
    ])
  } finally {
    warning.mock.restore()
    run("DROP TRIGGER fail_metadata")
  }
  const before = changes()
  assert(authenticateMobileDevice(rotated.accessToken))
  assert.equal(changes(), before + 1)
  run(`CREATE TEMP TRIGGER fail_rotation BEFORE INSERT ON mobile_access_tokens
       BEGIN SELECT RAISE(ABORT, 'issuance failed'); END`)
  try {
    assert.throws(() => rotateMobileTokens(rotated.refreshToken, "upgrade"), /issuance failed/)
  } finally {
    run("DROP TRIGGER fail_rotation")
  }
  assert(authenticateMobileDevice(rotated.accessToken))
  assert(rotateMobileTokens(rotated.refreshToken))
}
