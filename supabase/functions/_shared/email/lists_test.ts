import { assertEquals } from '@std/assert'
import { cleanEmailListInput, extractPastedEmails, leadFilterFrom, parsePositiveInt, uniqueLowercase } from './lists.ts'

const PATTERN = /[A-Za-z0-9._%+'\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/g

Deno.test('extractPastedEmails matches the address pattern left to right', () => {
  const cases: [string, string[]][] = [
    [
      'light00@example.test, Light One <LIGHT01@example.test>\nnew.person@example.test; furn0001@example.test gone@example.test',
      ['light00@example.test', 'LIGHT01@example.test', 'new.person@example.test', 'furn0001@example.test', 'gone@example.test'],
    ],
    ['a@b.com@c.com', ['a@b.com']],
    ['a@b.com.x1 z@y.io', ['a@b.com', 'z@y.io']],
    ['x@@y.com', []],
    ['foo@bar', []],
    ['joe@x.co.uk.', ['joe@x.co.uk']],
    ['@a.com b@c.de', ['b@c.de']],
    ['me@host-1.example-2.org.uk,', ['me@host-1.example-2.org.uk']],
    ['a.b@c.d.e.f.g1 q@w.ee', ['q@w.ee']],
    ["weird'o%+@ex-ample.com", ["weird'o%+@ex-ample.com"]],
    ['a@b.c', []],
    ['aa@bb.cc@dd.ee', ['aa@bb.cc']],
    ['one@two.three@four.five six@seven.eight', ['one@two.three', 'six@seven.eight']],
  ]
  for (const [text, expected] of cases) {
    assertEquals(extractPastedEmails(text, 100), expected, text)
    assertEquals(extractPastedEmails(text, 100), text.match(PATTERN) ?? [], text)
  }
})

Deno.test('extractPastedEmails stops at the limit and stays fast on junk', () => {
  assertEquals(extractPastedEmails('a@x.io b@x.io c@x.io', 2), ['a@x.io', 'b@x.io'])
  const junk = 'a'.repeat(1_000_000) + '@' + 'b.'.repeat(200_000)
  const started = Date.now()
  assertEquals(extractPastedEmails(junk, 10), [])
  assertEquals(Date.now() - started < 1000, true)
})

Deno.test('uniqueLowercase keeps the first spelling order', () => {
  assertEquals(uniqueLowercase(['A@x.io', 'b@x.io', 'a@X.io']), ['a@x.io', 'b@x.io'])
})

Deno.test('parsePositiveInt accepts plain positive integers only', () => {
  assertEquals(parsePositiveInt('3'), 3)
  assertEquals(parsePositiveInt(''), null)
  assertEquals(parsePositiveInt('0'), null)
  assertEquals(parsePositiveInt('-1'), null)
  assertEquals(parsePositiveInt('1e3'), null)
  assertEquals(parsePositiveInt('99999999'), null)
})

Deno.test('cleanEmailListInput trims and validates', () => {
  assertEquals(cleanEmailListInput('  ', '').problem, 'List name is required.')
  assertEquals(cleanEmailListInput(' Furniture ', ' Warm leads '), { name: 'Furniture', description: 'Warm leads', problem: '' })
  assertEquals(cleanEmailListInput('x'.repeat(121), '').problem, 'List name is too long.')
  assertEquals(cleanEmailListInput('é'.repeat(61), '').problem, 'List name is too long.')
  assertEquals(cleanEmailListInput('ok', 'x'.repeat(501)).problem, 'List description is too long.')
})

Deno.test('leadFilterFrom reads every filter key', () => {
  const filter = leadFilterFrom((key) => (key === 'industry' ? 'Furniture' : ''))
  assertEquals(filter, { q: '', status: '', tag: '', industry: 'Furniture', country: '', category: '', source: '' })
})
