import { test, expect, type Request } from '@playwright/test'
import { installE2eApiMocks } from './helpers'

const HEARING_ID = 'e2e-presentation-coach'

/**
 * Replace the camera with a canvas showing a judge portrait, so the on-device
 * face model has a face to find. The portrait bobs a little to look alive.
 */
async function installFakeCamera(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      if (!constraints?.video) return original(constraints)
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const ctx = canvas.getContext('2d')!
      const portrait = new Image()
      portrait.src = '/models/judges/judge-1.jpg'
      await portrait.decode()
      const draw = () => {
        const t = performance.now() / 1000
        ctx.fillStyle = '#333'
        ctx.fillRect(0, 0, 640, 480)
        const hidden = (window as { __hideFace?: boolean }).__hideFace
        if (!hidden) ctx.drawImage(portrait, 170, 70 + Math.sin(t * 2) * 6, 300, 300)
        requestAnimationFrame(draw)
      }
      draw()
      const stream = canvas.captureStream(15)
      if (constraints.audio) {
        const audio = new AudioContext()
        const destination = audio.createMediaStreamDestination()
        const tone = audio.createOscillator()
        tone.connect(destination)
        tone.start()
        destination.stream.getAudioTracks().forEach((track) => stream.addTrack(track))
      }
      return stream
    }
  })
}

test.beforeEach(async ({ page }) => {
  await installE2eApiMocks(page)
  await installFakeCamera(page)
})

test('records, analyses on the device, and replays without uploading video', async ({ page }) => {
  test.setTimeout(90_000)

  // Opt in on the setup page.
  await page.goto(`/hearing/${HEARING_ID}`)
  const optIn = page.getByRole('checkbox', { name: /Presentation coach/ }).first()
  await expect(optIn).toBeVisible({ timeout: 15_000 })
  await expect(optIn).not.toBeChecked()
  await optIn.check()

  await page.waitForFunction(() => window.__benchTest !== undefined)
  await page.evaluate((id) => window.__benchTest!.seedActiveHearing(id), HEARING_ID)

  const coach = page.getByRole('region', { name: 'Presentation coach' })
  await expect(coach).toBeVisible({ timeout: 15_000 })

  // From here on, nothing may carry a body anywhere, and nothing may go to
  // another origin, while the camera is live.
  const offending: string[] = []
  const watch = (request: Request) => {
    const url = new URL(request.url())
    const body = request.postDataBuffer()
    if (url.hostname !== 'localhost' || (body && body.length > 4096)) {
      offending.push(`${request.method()} ${request.url()} ${body?.length ?? 0}B`)
    }
  }
  page.on('request', watch)

  await coach.getByRole('button', { name: 'Start camera now' }).click()
  await expect(coach.getByText('Camera on · stays on this device')).toBeVisible()
  await expect(coach.getByText(/^Analysing on this device/)).toBeVisible({ timeout: 30_000 })

  // Enough analysed video for the review to report shares, with the face
  // gone for a few seconds in the middle.
  await page.waitForTimeout(6_000)
  await page.evaluate(() => ((window as { __hideFace?: boolean }).__hideFace = true))
  await page.waitForTimeout(4_500)
  await page.evaluate(() => ((window as { __hideFace?: boolean }).__hideFace = false))
  await page.waitForTimeout(6_000)
  await coach.getByRole('button', { name: 'Finish and review' }).click()

  const replay = coach.getByLabel('Your recorded presentation')
  await expect(replay).toBeVisible({ timeout: 15_000 })
  await expect(replay).toHaveAttribute('src', /^blob:/)
  await expect(coach.getByRole('link', { name: 'Download recording' })).toHaveAttribute(
    'download',
    /the-bench-presentation-.*\.webm$/,
  )

  // The model found the portrait's face whenever it was on screen.
  const faceTile = coach.locator('dl > div').filter({ hasText: 'Face in frame' })
  await expect(faceTile.locator('dd')).toHaveText(/^[6-8]\d%$/)

  // The gap is a moment, and choosing it seeks the replay to just before it.
  const moment = coach.getByRole('button', { name: /Your face left the frame/ })
  await expect(moment).toBeVisible()
  await moment.click()
  await expect
    .poll(() => replay.evaluate((video: HTMLVideoElement) => video.currentTime))
    .toBeGreaterThan(3)
  await expect
    .poll(() => replay.evaluate((video: HTMLVideoElement) => Number.isFinite(video.duration)))
    .toBe(true)

  page.off('request', watch)
  expect(offending).toEqual([])

  // Discarding clears it and offers the camera again.
  await coach.getByRole('button', { name: 'Discard recording' }).click()
  await coach.getByRole('button', { name: 'Delete it now' }).click()
  await expect(replay).toHaveCount(0)
  await expect(coach.getByRole('button', { name: 'Start camera now' })).toBeVisible()
})

test('stays out of the hearing when the student did not opt in', async ({ page }) => {
  await page.goto(`/hearing/${HEARING_ID}-off`)
  await page.waitForFunction(() => window.__benchTest !== undefined)
  await page.evaluate((id) => window.__benchTest!.seedActiveHearing(id), `${HEARING_ID}-off`)
  await expect(page.getByLabel('Time until the bench may ask questions')).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByRole('region', { name: 'Presentation coach' })).toHaveCount(0)
})
