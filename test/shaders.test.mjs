// What GLSL leaves undefined, each card's driver answers in its own way: right on most, and rubbish on one nobody here has.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as shaders from '../src/shaders.js'
import * as volumes from '../src/volume/materials.js'

/** Every piece of GLSL a module gives out, by the way to it. @param {unknown} from @param {string} name @returns {[string, string][]} */
const glsl = (from, name) => typeof from === 'string' ? (from.includes('void main') ? [[name, from]] : []) :
  from && typeof from === 'object' ? Object.entries(from).flatMap(([key, value]) => glsl(value, `${name}.${key}`)) : []
const ALL = [...glsl({ ...shaders }, 'shaders'), ...glsl({ ...volumes }, 'volumes')]
/** What a call is given, one by one. @param {string} code @param {string} call @returns {string[][]} */
function given(code, call) {
  const found = []
  for (const { index } of code.matchAll(new RegExp(`\\b${call}\\(`, 'g'))) {
    const each = ['']
    for (let i = index + call.length + 1, deep = 0; deep || code[i] !== ')'; i++) {
      if (code[i] === '(') deep++
      if (code[i] === ')') deep--
      if (code[i] === ',' && !deep) each.push('')
      else each[each.length - 1] += code[i]
    }
    found.push(each.map((s) => s.trim()))
  }
  return found
}

test('the shaders are found', () => assert.ok(ALL.length > 12, String(ALL.map(([name]) => name))))

test('no smoothstep goes from more to less: that is undefined', () => {
  for (const [name, code] of ALL) for (const [from, to, at] of given(code, 'smoothstep')) {
    if (Number.isFinite(Number(from)) && Number.isFinite(Number(to))) assert.ok(Number(from) < Number(to), `${name}: smoothstep(${from}, ${to}, ${at})`)
  }
})

test('nothing that can be under zero is raised to a power: that is undefined', () => {
  for (const [name, code] of ALL) for (const [base] of given(code, 'pow')) {
    assert.doesNotMatch(base, /^\(\w+ - /, `${name}: pow(${base})`)
    if (base !== '1.0 - facing') continue
    // Two lengths of one can come out a hair over one, multiplied.
    const facing = [...code.matchAll(/float facing = ([^;]+);/g)].map(([, what]) => what)
    assert.ok(facing.length && facing.every((what) => what.startsWith('clamp(') || what.startsWith('min(')), `${name}: 1.0 - facing, where facing is ${facing}`)
  }
})
