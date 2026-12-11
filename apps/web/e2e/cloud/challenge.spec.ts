import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * A new person's whole path, with Cor925's real rules in the emulators: sign in, start a challenge
 * from a template, and a friend joins it from the invite link.
 */
const FIRESTORE = 'http://127.0.0.1:8180/v1/projects/demo-cor925/databases/(default)/documents';

async function person(browser: Browser, sub: string, name: string): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(
    ([s, n]) => {
      localStorage.setItem(
        'gauntlet.e2e.user',
        JSON.stringify({ sub: s, name: n, email: `${s}@example.com` }),
      );
      localStorage.setItem('gauntlet.display', JSON.stringify({ units: 'metric' }));
    },
    [sub, name],
  );
  return context.newPage();
}

async function signIn(page: Page, path = '/login') {
  await page.goto(path);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
}

/** Reads a document as an admin (the emulator lets `Bearer owner` past the rules). */
async function adminGet(path: string): Promise<Record<string, { stringValue?: string }>> {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  expect(res.ok).toBe(true);
  return ((await res.json()) as { fields: Record<string, { stringValue?: string }> }).fields;
}

test('start a challenge from a template, and a friend joins from the link', async ({ browser }) => {
  const alice = await person(browser, 'alice', 'Alice Tester');
  await signIn(alice);
  await expect(alice.getByRole('heading', { name: 'Today' })).toBeVisible();

  await alice.goto('/c/new');
  await alice.getByRole('button', { name: /Step Week/ }).click();
  if (process.env.SCREENSHOT_DIR)
    await alice.screenshot({ path: `${process.env.SCREENSHOT_DIR}/templates.png`, fullPage: true });
  await alice.getByRole('button', { name: 'Start challenge' }).click();
  await expect(alice).toHaveURL(/\/c\/(?!new)[\w-]+$/);
  await expect(alice.getByText('Step Week').first()).toBeVisible();
  await expect(alice.getByLabel('Get the app')).toBeVisible();
  const id = new URL(alice.url()).pathname.split('/').pop()!;

  const code = (await adminGet(`challenges/${id}`)).inviteCode?.stringValue;
  expect(code).toMatch(/^[A-Za-z0-9]{8}$/);

  const bob = await person(browser, 'bob', 'Bob Tester');
  await bob.goto(`/j/${code}`);
  await expect(bob.getByText("You've been challenged.")).toBeVisible();
  await bob.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(bob.getByText(/Alice challenged you/)).toBeVisible();
  if (process.env.SCREENSHOT_DIR)
    await bob.screenshot({ path: `${process.env.SCREENSHOT_DIR}/invite.png` });
  await bob.getByRole('button', { name: 'Accept challenge' }).click();
  await expect(bob).toHaveURL(new RegExp(`/c/${id}$`));
  await expect(bob.getByText('Step Week').first()).toBeVisible();

  // Both are members now, and Alice sees Bob in the standings.
  const members = await fetch(`${FIRESTORE}/challenges/${id}`, {
    headers: { Authorization: 'Bearer owner' },
  }).then(
    (r) =>
      r.json() as Promise<{
        fields: { members: { arrayValue: { values: { stringValue: string }[] } } };
      }>,
  );
  expect(members.fields.members.arrayValue.values).toHaveLength(2);
  await alice.reload();
  await expect(alice.getByText(/Bob/).first()).toBeVisible();
});
