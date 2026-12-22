import { test, expect } from './fixtures';

test('anonymous access redirects to login',async({page})=>{
  await page.goto('/crm');await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading',{name:'Logowanie',exact:true})).toBeVisible();
});
test('test API client refuses non-local destinations without sending a request',async({request})=>{
  expect(()=>request.get('https://production.invalid/')).toThrow('Test API request blocked');
});
test('invalid credentials preserve login screen and show an error',async({page})=>{
  await page.goto('/login');await page.getByPlaceholder('Adres email').fill('owner@example.test');
  await page.getByPlaceholder('Hasło',{exact:true}).fill('WrongPassword');
  await page.getByRole('button',{name:'Zaloguj się',exact:true}).click();
  await expect(page.getByText('Nieprawidłowy email lub hasło')).toBeVisible();await expect(page).toHaveURL(/\/login$/);
});
for(const role of ['accountant','handlowiec'])test(`${role} cannot open owner CFO page by direct URL`,async({page,login})=>{
  await login(role);await page.goto('/cfo');await expect(page.getByRole('heading',{name:'Brak dostępu',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'CFO',exact:true})).toHaveCount(0);
});
test('owner session survives reload',async({page,login})=>{
  await login();await page.goto('/crm');await expect(page.getByRole('heading',{name:'CRM',exact:true})).toBeVisible();
  await page.reload();await expect(page.getByRole('heading',{name:'CRM',exact:true})).toBeVisible();
});

test('forgot password requests a link and does not sign in', async ({page}) => {
  await page.route('**/api/auth/forgot-password', route => route.fulfill({ json: { ok: true } }));
  await page.goto('/login');
  await page.getByText('Zapomniałem hasła').click();
  await page.getByPlaceholder('Adres email').fill('user@example.test');
  await page.getByRole('button', {name:'Wyślij link'}).click();
  await expect(page.getByText(/otrzymasz link/)).toBeVisible();
});

test('password link is scrubbed and submitted only after matching passwords', async ({page}) => {
  let submissions = 0;
  const token = 'a'.repeat(64);
  await page.route('**/api/auth/set-password', route => {
    submissions++;
    expect(route.request().postDataJSON().token).toBe(token);
    return route.fulfill({json:{ok:true}});
  });
  await page.goto('/ustaw-haslo#token=' + token);
  await expect(page).toHaveURL(/\/ustaw-haslo$/);
  await page.getByLabel('Nowe hasło').fill('Test-only example');
  await page.getByLabel('Powtórz hasło').fill('different');
  await page.getByText('Zapisz hasło').click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('nie są takie same');
  expect(submissions).toBe(0);
  await page.getByLabel('Powtórz hasło').fill('Test-only example');
  await page.getByText('Zapisz hasło').click();
  await expect(page.getByText('Hasło zapisane')).toBeVisible();
  expect(submissions).toBe(1);
  await page.reload();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Brakuje');
  await page.getByText('Przejdź do logowania').click();
  await expect(page).toHaveURL(/\/login$/);
});

test('public password endpoints do not redirect to login', async ({request}) => {
  for (const route of ['set-password', 'forgot-password']) {
    const response = await request.post('/api/auth/' + route, { data: {}, maxRedirects: 0 });
    expect([400,503]).toContain(response.status());
  }
});
