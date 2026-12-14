// Run from frontend/: node --experimental-strip-types lib/afterSignIn.test.mjs
//
// A link opened signed out keeps its page through sign-in (lib/afterSignIn.ts): only a page of this site, and never a
// sign-in or setup page, which would send people round again.
import assert from 'node:assert/strict'
import { register } from 'node:module'

register('data:text/javascript,' + encodeURIComponent(
  'export async function resolve(s, c, next) { try { return await next(s, c) } catch (e) { ' +
  'if (s.startsWith(".") && !/\\.[a-z]+$/.test(s)) return next(s + ".ts", c); throw e } }'))
const { afterSignInPath, loginHrefFor } = await import('./afterSignIn.ts')

// Pages of the app come back as they are, with their query and hash.
assert.equal(afterSignInPath('/milestones/m1'), '/milestones/m1')
assert.equal(afterSignInPath('/calendar?view=timeblock#today'), '/calendar?view=timeblock#today')

// Anything that leaves the site, or isn't a path, is refused.
for (const bad of ['//evil.example', '/\\evil.example', '/\t/evil.example', 'https://evil.example/path', 'javascript:alert(1)', '', null, undefined, 42]) {
  assert.equal(afterSignInPath(bad), null, String(bad))
}

// Sign-in, sign-up and setup pages are not somewhere to go back to.
for (const loop of ['/', '/login', '/login?next=/path', '/signup', '/onboarding', '/auth/age', '/reset-password', '/login/']) {
  assert.equal(afterSignInPath(loop), null, loop)
}

// The sign-in page's address keeps the page, encoded.
assert.equal(loginHrefFor('/milestones/m1?x=1'), '/login?next=%2Fmilestones%2Fm1%3Fx%3D1')
assert.equal(loginHrefFor('/path'), '/login?next=%2Fpath')
assert.equal(loginHrefFor('/login'), '/login')
assert.equal(loginHrefFor('//evil.example'), '/login')

// ── After signing in from ResourceHub (lib/serviceHub.ts, signInReturn): back to it, with email or Google ──
process.env.NEXT_PUBLIC_SERVICE_HUB_URL = 'https://hub.example'
const { signInReturn } = await import('./serviceHub.ts')
const hub = (path) => encodeURIComponent(`https://hub.example${path}`)
assert.equal(signInReturn(`?returnTo=${hub('/my-resources')}`), '/go/servicehub?next=%2Fmy-resources')
assert.equal(signInReturn(`?returnTo=${hub('/search?q=pool')}`), '/go/servicehub?next=%2Fsearch%3Fq%3Dpool')
assert.equal(signInReturn(`?returnTo=${hub('/x?access_token=a&refresh_token=b&k=1')}`), '/go/servicehub?next=%2Fx%3Fk%3D1', 'tokens never ride along')
assert.equal(signInReturn(`?returnTo=${encodeURIComponent('https://evil.example/my-resources')}`), null, 'only ResourceHub')
assert.equal(signInReturn('?next=%2Fcalendar'), '/calendar')
assert.equal(signInReturn('?next=%2Flogin'), null)
assert.equal(signInReturn(`?returnTo=${hub('/my-resources')}&next=%2Fcalendar`), '/go/servicehub?next=%2Fmy-resources')
// The address kept for the tab: used when the page's own address has none, never over it.
assert.equal(signInReturn('', 'https://hub.example/my-resources'), '/go/servicehub?next=%2Fmy-resources')
assert.equal(signInReturn('?next=%2Fcalendar', 'https://hub.example/my-resources'), '/calendar')
assert.equal(signInReturn('', 'https://evil.example/'), null)
assert.equal(signInReturn('', null), null)
assert.equal(signInReturn(''), null)
// Both sign-in buttons use it.
const fs = await import('node:fs')
const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
assert.ok(src('../app/components/GoogleSignIn.tsx').includes('signInReturn(window.location.search, kept)'), 'Google sign-in')
assert.ok(src('../app/login/page.tsx').includes('signInReturn(window.location.search, kept)'), 'email sign-in')
assert.ok(!src('../app/login/page.tsx').includes("setItem('returnTo_used'"), 'no mark that sticks to the tab')


// ── With nothing asked for: ResourceHub for an account that is set up, setup for one that isn't ──
const { homeAfterSignIn, homeAfterSignInFor } = await import('./serviceHub.ts')
assert.equal(homeAfterSignIn({ hasCompletedOnboarding: true }), '/go/servicehub?next=%2F')
assert.equal(homeAfterSignIn({ hasCompletedOnboarding: false, skippedSetup: true }), '/go/servicehub?next=%2F', 'skipped setup counts as set up')
assert.equal(homeAfterSignIn({ hasCompletedOnboarding: false }), '/onboarding')
assert.equal(homeAfterSignIn(null), '/onboarding')
assert.equal(homeAfterSignInFor({ has_completed_onboarding: true }), '/go/servicehub?next=%2F')
assert.equal(homeAfterSignInFor({ setup_skipped: true }), '/go/servicehub?next=%2F')
assert.equal(homeAfterSignInFor({ has_completed_onboarding: 'true' }), '/onboarding', 'only a real true')
assert.equal(homeAfterSignInFor(undefined), '/onboarding')
process.env.NEXT_PUBLIC_SIGN_IN_HOME = 'app'
assert.equal(homeAfterSignIn({ hasCompletedOnboarding: true }), '/path', 'the switch puts it back to the Path')
assert.equal(homeAfterSignIn({ hasCompletedOnboarding: false }), '/onboarding')
delete process.env.NEXT_PUBLIC_SIGN_IN_HOME
// Every place that decides it uses the rule; the front page while signed in still opens the plan.
const auth = src('../app/context/AuthContext.tsx')
assert.ok(auth.includes("const to = next || (pathname === '/' ? '/path' : homeAfterSignIn(user))"))
assert.ok(src('../app/login/page.tsx').includes('|| homeAfterSignIn(result.user)'))
assert.ok(src('../app/auth/callback/route.ts').includes('next || homeAfterSignInFor(u.user_metadata)'))
assert.ok(src('../app/reset-password/page.tsx').includes('href={homeAfterSignIn(user)}'))
assert.ok(src('../../servicehub-mvp/components/layout/Navbar.tsx').includes('data-plan-link'), 'ResourceHub keeps the plan one tap away on phones')

console.log('afterSignIn: ok')
