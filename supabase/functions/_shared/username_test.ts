import { assertEquals } from '@std/assert'
import { freeUsername, usernameBase } from './username.ts'

Deno.test('usernameBase takes the cleaned, lowercased local part of the email', () => {
  assertEquals(usernameBase('Ada.Lovelace@Example.com'), 'ada.lovelace')
  assertEquals(usernameBase('  john+news@example.com '), 'john-news')
  assertEquals(usernameBase('"odd name"@example.com'), 'odd-name')
  assertEquals(usernameBase('__@example.com'), 'user')
  assertEquals(usernameBase('a'.repeat(60) + '@example.com'), 'a'.repeat(40))
})

Deno.test('freeUsername adds -2, -3, ... until the name is free', () => {
  assertEquals(freeUsername('ada', []), 'ada')
  assertEquals(freeUsername('ada', ['ada']), 'ada-2')
  assertEquals(freeUsername('ada', ['ada', 'ada-2', 'ada-3']), 'ada-4')
  assertEquals(freeUsername('ada', ['ada-2']), 'ada')
})
