// The icon of the Android app, whatever shape a launcher gives it: developer.android.com/develop/ui/views/launch/icon_design_adaptive
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (/** @type {string} */ path) => readFileSync(new URL(`../android/app/src/main/${path}`, import.meta.url), 'utf8')

test('the icon has its layers apart, and no shape cuts its logo', () => {
  assert.match(read('AndroidManifest.xml'), /android:icon="@mipmap\/ic_launcher"/)
  const icon = read('res/mipmap-anydpi/ic_launcher.xml')
  const layers = ['background', 'foreground', 'monochrome'].map((layer) => new RegExp(`<${layer} android:drawable="@(\\w+/\\w+)" />`).exec(icon)?.[1])
  assert.ok(layers.every(Boolean), `its layers: ${layers}`)
  for (const layer of new Set(layers.slice(1))) {
    const drawing = read(`res/${layer}.xml`)
    const said = (/** @type {string} */ name) => Number(new RegExp(`android:${name}="([\\d.]+)"`).exec(drawing)?.[1])
    assert.deepEqual([said('viewportWidth'), said('viewportHeight')], [108, 108])
    const points = [...drawing.matchAll(/pathData="([^"]+)"/g)].flatMap(([, path]) => {
      assert.doesNotMatch(path, /[^MLCZ\d\s.,]/, 'only these commands give each point by its place')
      const all = (path.match(/[\d.]+/g) ?? []).map(Number)
      return all.flatMap((x, i) => (i % 2 ? [] : [Math.hypot(x * said('scaleX') + said('translateX') - 54, all[i + 1] * said('scaleY') + said('translateY') - 54)]))
    })
    assert.ok(points.length > 50 && Math.max(...points) <= 33, `${layer} reaches ${Math.max(...points).toFixed(2)} of 33 from the middle`)
  }
})
