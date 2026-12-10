/**
 * ATLAS Quantum Observatory — browser acceptance suite (directive Tests A, D, E, H).
 *
 * Drives the REAL rendered Observatory against the LIVE stack (vite :5173 → GLACIAL backend :8080 →
 * atlas-serve :8099). Every assertion is against genuine behaviour / genuine ATLAS values — nothing
 * is mocked and no value is fabricated. See e2e/README.md for how Tests B, C, F, and G are covered
 * (backend pytest + frontend vitest) and why they are not browser-driven.
 */
import { test, expect, type Page, type Locator } from '@playwright/test'

const ROUTE = '/quantum-observatory'

/** A GLACIAL card located by its visible title (substring match on the card header). */
function card(page: Page, title: string): Locator {
  return page.locator('.cengine-card', {
    has: page.locator('.cengine-card__title', { hasText: title }),
  })
}

/** Wait until the Observatory has hydrated: status strip + the centre Q-sphere are present. */
async function waitForObservatory(page: Page): Promise<void> {
  await page.goto(ROUTE)
  await expect(page.locator('.obs-strip')).toBeVisible()
  // The auto-loaded GHZ fixture renders a genuine R3F canvas (2 populated nodes).
  await expect(page.locator('.obs-qsphere canvas')).toBeVisible({ timeout: 30_000 })
}

/**
 * Submit a live experiment and wait for the terminal RECORDED PLAYBACK state. Returns once the UI
 * has fetched the completed RunRecord back from ATLAS (live_execution → recorded_playback).
 */
async function submitLive(page: Page, algorithm: string, qubits: number): Promise<void> {
  await page.locator('#obs-algo').selectOption(algorithm)
  await page.locator('#obs-qubits').fill(String(qubits))
  await page.getByRole('button', { name: 'Submit to ATLAS' }).click()
  // Terminal: the mode badge flips from LIVE EXECUTION to RECORDED PLAYBACK once ATLAS finishes and
  // the full record is fetched. Experiments are ms-fast, but the UI resolves over a few stream/poll
  // ticks — allow generous headroom.
  await expect(page.getByText('RECORDED PLAYBACK').first()).toBeVisible({ timeout: 60_000 })
}

/** Switch the left column into the mathematical-optimization editor (CP6). */
async function openOptimization(page: Page): Promise<void> {
  await waitForObservatory(page)
  await page.getByRole('tab', { name: 'Optimization' }).click()
  await expect(page.locator('.cengine-card__title', { hasText: 'Formulate Optimization' })).toBeVisible()
  // Capability discovery populates the algorithm list; wait until qaoa_gradient is offered.
  await expect(page.locator('#opt-algo option', { hasText: 'qaoa_gradient' })).toHaveCount(1, { timeout: 30_000 })
}

test.describe('ATLAS Quantum Observatory', () => {
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test H — browser render / qualification
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test H — renders the Observatory workstation in a real browser', async ({ page }) => {
    await waitForObservatory(page)

    // Nav surfaces "Quantum Observatory" (the directive's heading is the nav/topbar identity).
    await expect(page.getByRole('link', { name: 'Quantum Observatory' })).toBeVisible()

    // A <canvas> inside the Q-sphere region = the R3F 3D render.
    await expect(page.locator('.obs-qsphere canvas')).toBeVisible()

    // Status strip shows Algorithm / Backend / Qubits (scoped to the strip to avoid form-label clash).
    const strip = page.locator('.obs-strip')
    await expect(strip.getByText('Algorithm', { exact: true })).toBeVisible()
    await expect(strip.getByText('Backend', { exact: true })).toBeVisible()
    await expect(strip.getByText('Qubits', { exact: true })).toBeVisible()

    // The core cards are present.
    for (const title of ['Circuit Explorer', 'Measurement', 'Verification', 'Telemetry', 'Experiment History']) {
      await expect(page.locator('.cengine-card__title', { hasText: title })).toBeVisible()
    }

    await page.screenshot({ path: 'e2e/__screenshots__/observatory.png', fullPage: true })
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test A — quantum-state accuracy (auto-loaded genuine GHZ fixture, 3 qubits)
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test A — genuine GHZ state: Verified, entropy 1.0000, Σp 1.000000, |000>/|111> ≈ 0.50, 3 gates', async ({ page }) => {
    await waitForObservatory(page)

    // Verification verdict is the genuine ATLAS verdict for the GHZ capture.
    await expect(card(page, 'Verification').getByText('Verified', { exact: true })).toBeVisible()

    // State Inspector: genuine GHZ entanglement entropy S(q0) = 1.0000 bits and norm Σp = 1.000000.
    const inspector = card(page, 'State Inspector')
    await expect(inspector.getByText('1.0000 bits')).toBeVisible()
    await expect(inspector.getByText('1.000000', { exact: true })).toBeVisible()

    // Circuit Explorer shows the genuine 3-gate GHZ circuit (H, Cx, Cx).
    await expect(card(page, 'Circuit Explorer').getByText('3 gates')).toBeVisible()

    // Measurement: exactly the two basis states |000> and |111> are populated, each ≈ 0.50.
    const meas = card(page, 'Measurement')
    await expect(meas.getByText('|000⟩')).toBeVisible()
    await expect(meas.getByText('|111⟩')).toBeVisible()

    // Exactly two basis states carry probability mass (the other six are 0). recharts draws a bar
    // rectangle only for a populated state, so the genuine "exactly two" is the rendered bar count.
    const bars = meas.locator('.recharts-bar-rectangle')
    await expect(bars).toHaveCount(2)

    // Select each populated basis via its measurement bar and read the genuine 0.500000 probability
    // from the State Inspector (first populated bar = |000>, last = |111>).
    await bars.first().click()
    await expect(inspector.getByText('|000⟩')).toBeVisible()
    await expect(inspector.getByText('0.500000')).toBeVisible()

    await bars.last().click()
    await expect(inspector.getByText('|111⟩')).toBeVisible()
    await expect(inspector.getByText('0.500000')).toBeVisible()
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test D — playback independence (pause/step never affect the completed computation)
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test D — playback is independent of computation (live qft, pause + step)', async ({ page }) => {
    await waitForObservatory(page)
    await submitLive(page, 'qft', 3)

    const strip = page.locator('.obs-strip')
    // The run reached a terminal/completed state BEFORE we touch playback.
    await expect(strip.getByText('completed', { exact: true })).toBeVisible({ timeout: 30_000 })

    // Slow playback so the Pause control is reliably observable, then Play → Pause.
    // (exact: true — otherwise "Play" substring-matches the saved-row "Replay" buttons.)
    await page.getByRole('button', { name: '0.5×' }).click()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await page.getByRole('button', { name: 'Pause', exact: true }).click()

    // Pausing changed nothing about the computation: the run is still completed/terminal.
    await expect(strip.getByText('completed', { exact: true })).toBeVisible()

    // Stepping changes the displayed layer label (the Q-sphere caption mirrors the active layer).
    const caption = page.locator('.obs-qsphere__caption')
    await page.getByRole('button', { name: 'Restart' }).click()
    const labelAtStart = (await caption.textContent())?.trim() ?? ''
    await page.getByRole('button', { name: 'Step forward' }).click()
    await expect
      .poll(async () => (await caption.textContent())?.trim() ?? '')
      .not.toBe(labelAtStart)

    // And the run is STILL completed after scrubbing/stepping — compute was never re-run.
    await expect(strip.getByText('completed', { exact: true })).toBeVisible()
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test E — persistence + replay (saved to GLACIAL, survives a reload, replays independently)
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test E — persist a live run and replay it after reload (HISTORICAL REPLAY)', async ({ page }) => {
    await waitForObservatory(page)
    await submitLive(page, 'qft', 3)

    const history = card(page, 'Experiment History')

    // Save the completed live run to GLACIAL persistence.
    await history.getByRole('button', { name: /Save current run/ }).click()

    // Capture the saved run id from the confirmation notice (best-effort; used to isolate the row).
    const notice = history.locator('.obs-saved__notice')
    await expect(notice).toBeVisible({ timeout: 30_000 })
    const noticeText = (await notice.textContent()) ?? ''
    const savedId = /\b(run-[\w-]+)\b/.exec(noticeText)?.[1] ?? null

    // Reload: the store resets to the GHZ fixture, but the saved run is served from GLACIAL storage.
    await page.reload()
    await expect(page.locator('.obs-strip')).toBeVisible()

    const history2 = card(page, 'Experiment History')
    await expect(history2.getByText('Saved experiments (yours · persisted)')).toBeVisible()

    // Isolate the saved run (by id when known) so Replay targets exactly it.
    if (savedId) {
      await history2.getByLabel('Filter saved experiments').fill(savedId)
    }
    const savedRow = history2.locator('.obs-saved__row').first()
    await expect(savedRow).toBeVisible({ timeout: 30_000 })
    await expect(savedRow).toContainText('qft')

    // Replay the stored record (comes from GLACIAL persistence, independent of ATLAS).
    await savedRow.getByRole('button', { name: 'Replay' }).click()

    // Historical replay badge + a populated Q-sphere/State Inspector.
    await expect(page.getByText('HISTORICAL REPLAY').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.obs-qsphere canvas')).toBeVisible({ timeout: 30_000 })
    await expect(card(page, 'State Inspector').getByText('norm Σp')).toBeVisible()

    await page.screenshot({ path: 'e2e/__screenshots__/replay.png', fullPage: true })
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test A (phase) — relative-phase rendering on a known phase-sensitive state
  // Loads the bundled genuine capture custom H·S on 1 qubit → (|0⟩ + i|1⟩)/√2, whose independently
  // known complex amplitudes [0.7071, 0.7071 i] carry relative phases [0, π/2]. Verifies the State
  // Inspector renders the genuine π/2 phase for |1⟩ (and 0 for |0⟩) — not just probabilities.
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test A (phase) — renders the genuine relative phase π/2 of (|0>+i|1>)/√2', async ({ page }) => {
    await waitForObservatory(page)
    // Load the phase-sensitive capture from the Experiment History fixtures.
    await card(page, 'Experiment History').getByRole('button', { name: /\|0⟩\+i\|1⟩/ }).click()

    const meas = card(page, 'Measurement')
    const bars = meas.locator('.recharts-bar-rectangle')
    await expect(bars).toHaveCount(2) // both |0> and |1> carry 0.5 probability

    const inspector = card(page, 'State Inspector')
    // |1> (second bar) → genuine phase π/2 ≈ 1.5708 rad.
    await bars.last().click()
    await expect(inspector.getByText('|1⟩')).toBeVisible()
    await expect(inspector.getByText('1.5708 rad')).toBeVisible()
    // |0> (first bar) → genuine phase 0.0000 rad (distinct from |1>, proving RELATIVE phase).
    await bars.first().click()
    await expect(inspector.getByText('|0⟩')).toBeVisible()
    await expect(inspector.getByText('0.0000 rad')).toBeVisible()
    await page.screenshot({ path: 'e2e/__screenshots__/phase.png', fullPage: true })
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test B — actual quantum optimization workload submitted through the UI (QUBO via qaoa_gradient)
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test B — submit a QUBO through the UI (qaoa_gradient): genuine execution + convergence', async ({ page }) => {
    await openOptimization(page)
    // Default QUBO (3 binary vars, minimize) solved by the QAOA parameter-shift gradient path.
    await page.locator('#opt-algo').selectOption('qaoa_gradient')
    await page.getByRole('button', { name: 'Submit to ATLAS' }).click()

    const ws = card(page, 'Optimization Workspace')
    await expect(ws).toBeVisible({ timeout: 60_000 })
    // Genuine ATLAS result: objective -2.000000, optimality gap 0.0000, a convergence trajectory,
    // and the selected algorithm is the gradient path.
    await expect(ws.getByText('qaoa_gradient').first()).toBeVisible({ timeout: 60_000 })
    await expect(ws.getByText('-2.000000')).toBeVisible()
    await expect(ws.locator('[data-testid="opt-convergence"]')).toBeVisible()
    // Convergence curve has genuine points (recharts draws a path for the objective line).
    await expect(ws.locator('.recharts-line').first()).toBeVisible()
    await page.screenshot({ path: 'e2e/__screenshots__/optimize_quantum.png', fullPage: true })
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test C — classical optimization through the UI shows NO fabricated quantum state
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test C — classical optimization (exact) renders the workspace, never a Q-sphere', async ({ page }) => {
    await openOptimization(page)
    await page.locator('#opt-algo').selectOption('exact')
    await page.getByRole('button', { name: 'Submit to ATLAS' }).click()

    const ws = card(page, 'Optimization Workspace')
    await expect(ws).toBeVisible({ timeout: 60_000 })
    // Honest "no quantum state" badge, and the genuine exact result.
    await expect(ws.getByText('CLASSICAL · NO QUANTUM STATE')).toBeVisible()
    await expect(ws.getByText('-2.000000')).toBeVisible({ timeout: 60_000 })
    // The center column renders the optimization workspace — NOT a fabricated Q-sphere canvas.
    await expect(page.locator('.obs-col--center .obs-qsphere canvas')).toHaveCount(0)
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test D (strengthened) — active-computation independence with a genuinely long-running workload.
  // A paced qaoa_gradient run streams its genuine trajectory over ~10s. While ATLAS is STILL running,
  // we pause the VISUALIZATION and prove the BACKEND event counter keeps advancing (computation is
  // independent of the view); the displayed trajectory stays frozen; resuming recovers.
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test D — backend keeps computing while the live view is paused (paced qaoa_gradient)', async ({ page }) => {
    await openOptimization(page)
    await page.locator('#opt-algo').selectOption('qaoa_gradient')
    await page.locator('summary', { hasText: 'Hyperparameters' }).click()
    await page.getByRole('checkbox', { name: /Stream iterations live/ }).check()
    await page.getByRole('button', { name: 'Submit to ATLAS' }).click()

    // The live workspace appears with a Pause control while the run streams.
    const ws = card(page, 'Optimization Workspace')
    await expect(ws).toBeVisible({ timeout: 30_000 })
    await ws.getByRole('button', { name: 'Pause viz' }).click({ timeout: 15_000 })

    // The paused indicator reports the backend state. Parse the genuine backend event counter and
    // the frozen displayed-point count.
    const paused = ws.locator('[data-testid="opt-viz-paused"]')
    await expect(paused).toBeVisible()
    const readEvents = async (): Promise<number> => {
      const t = (await paused.textContent()) ?? ''
      return Number(/received\s+(\d+)\s+events/.exec(t)?.[1] ?? '-1')
    }
    const readFrozen = async (): Promise<number> => {
      const t = (await paused.textContent()) ?? ''
      return Number(/frozen at\s+(\d+)\s+points/.exec(t)?.[1] ?? '-1')
    }
    const events0 = await readEvents()
    const frozen0 = await readFrozen()
    expect(events0).toBeGreaterThanOrEqual(0)

    // While the view stays paused, the backend event counter MUST advance (ATLAS still computing).
    await expect.poll(readEvents, { timeout: 12_000, intervals: [250] }).toBeGreaterThan(events0)
    // ...and the DISPLAYED trajectory stays frozen at its snapshot length (view is independent).
    expect(await readFrozen()).toBe(frozen0)

    // Resume and let the run finish: it reaches a terminal recorded state with the full result.
    await ws.getByRole('button', { name: 'Resume viz' }).click()
    await expect(page.getByText('RECORDED PLAYBACK').first()).toBeVisible({ timeout: 30_000 })
    await expect(card(page, 'Optimization Workspace').getByText(/converged|optimal/).first()).toBeVisible()
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test H (optimization) — the optimization controls + comparative benchmark render + work
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test H (optimization) — editor, formulation preview, and comparative benchmark controls', async ({ page }) => {
    await openOptimization(page)
    const editor = card(page, 'Formulate Optimization')
    // Live-discovered capabilities + a genuine formulation preview for the default QUBO.
    await expect(editor.getByText('LIVE CAPABILITIES')).toBeVisible()
    await expect(editor.getByText(/QUBO on 3 binary variables/)).toBeVisible()
    await expect(editor.getByText(/external spend: \$0\.00/)).toBeVisible()

    // Comparative benchmarking: exact vs qaoa_gradient on the SAME problem.
    await editor.getByText('Compare algorithms (same problem)').click()
    await editor.getByRole('button', { name: /Benchmark \d+ algorithms/ }).click()
    const bench = card(page, 'Comparative Benchmark')
    await expect(bench).toBeVisible({ timeout: 60_000 })
    // Both algorithms appear as rows with genuine objective values; exact is the reference.
    await expect(bench.getByText('exact', { exact: true }).first()).toBeVisible({ timeout: 60_000 })
    await expect(bench.getByText('qaoa_gradient').first()).toBeVisible({ timeout: 60_000 })
    await expect(bench.getByText(/exact reference -/)).toBeVisible({ timeout: 60_000 })
    await page.screenshot({ path: 'e2e/__screenshots__/benchmark.png', fullPage: true })
  })

  // ─────────────────────────────────────────────────────────────────────────────────────────────
  // Test G (browser boundary) — the browser NEVER talks to ATLAS directly (token/URL stay server-side)
  // Full tenant-isolation/auth is backend-pytest + Supabase-gated (see README); this asserts the one
  // security property observable in the browser: no request ever reaches the ATLAS origin (:8099).
  // ─────────────────────────────────────────────────────────────────────────────────────────────
  test('Test G (boundary) — no browser request ever reaches the ATLAS origin', async ({ page }) => {
    const atlasHits: string[] = []
    page.on('request', (r) => { if (/127\.0\.0\.1:8099|localhost:8099/.test(r.url())) atlasHits.push(r.url()) })
    await openOptimization(page)
    await page.locator('#opt-algo').selectOption('exact')
    await page.getByRole('button', { name: 'Submit to ATLAS' }).click()
    await expect(card(page, 'Optimization Workspace')).toBeVisible({ timeout: 60_000 })
    expect(atlasHits, `browser must never reach ATLAS directly: ${atlasHits.join(', ')}`).toHaveLength(0)
  })
})
