import { test, expect, BACKEND } from './fixtures';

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
  await page.getByLabel('Nowe hasło').fill('Test-only-example');
  await page.getByLabel('Powtórz hasło').fill('different');
  await page.getByText('Zapisz hasło').click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('nie są takie same');
  expect(submissions).toBe(0);
  await page.getByLabel('Powtórz hasło').fill('Test-only-example');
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

test('owner must change password before the dashboard and whitespace is rejected',async({page,request,login})=>{
  await request.post(BACKEND+'/__test/step',{data:{step:'password'}});
  await login();
  await expect(page).toHaveURL(/\/zmiana-hasla$/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/zmiana-hasla$/);
  await page.getByPlaceholder('Nowe hasło',{exact:true}).fill('not allowed here');
  await page.getByText('Zapisz nowe hasło').click();
  await expect(page.getByText(/nie może zawierać spacji/)).toBeVisible();
});
test('MFA gate shows an enrollment QR and verifies a six-digit code before access',async({page,request,login})=>{
  await request.post(BACKEND+'/__test/step',{data:{step:'mfa'}});
  await page.route(BACKEND+'/auth/v1/factors',route=>route.fulfill({json:{id:'fixture',type:'totp',totp:{
    qr_code:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"></svg>',secret:'fixture',uri:'fixture'}}}));
  await page.route(BACKEND+'/auth/v1/factors/fixture/challenge',route=>route.fulfill({json:{id:'challenge',type:'totp'}}));
  await page.route(BACKEND+'/auth/v1/factors/fixture/verify',async route=>{
    expect(route.request().postDataJSON().code).toBe('012345');
    const session=await request.post(BACKEND+'/auth/v1/token',{data:{email:'owner@example.test',password:'TestPassword123!'}});
    await route.fulfill({json:await session.json()});
  });
  await page.route('**/api/auth/mfa/confirm',async route=>{
    expect(route.request().headers()['x-crss-mfa']).toBe('confirm');
    await request.post(BACKEND+'/__test/step',{data:{step:'ok'}});
    await route.fulfill({json:{next:'/dashboard'}});
  });
  await login();
  await expect(page).toHaveURL(/\/mfa$/);
  await expect(page.getByAltText(/Kod QR/)).toBeVisible();
  await page.getByLabel('Kod z Google Authenticator').fill('012345');
  await page.getByText('Potwierdź kod').click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test('server issues an HttpOnly daily cookie only on confirmed MFA and denies protected APIs beforehand',async({request})=>{
  const session = await request.post(BACKEND+'/auth/v1/token',{data:{email:'owner@example.test',password:'TestPassword123!'}});
  const headers={Authorization:'Bearer '+(await session.json()).access_token,'x-crss-mfa':'confirm'};
  try {
    await request.post(BACKEND+'/__test/step',{data:{step:'mfa'}});
    expect((await request.post('/api/admin/users',{headers,data:{}})).status()).toBe(403);
    const denied=await request.post('/api/auth/mfa/confirm',{headers});
    expect(denied.status()).toBe(403);
    expect(denied.headers()['set-cookie']).toBeUndefined();
    await request.post(BACKEND+'/__test/step',{data:{step:'ok'}});
    const result=await request.post('/api/auth/mfa/confirm',{headers});
    expect(result.status()).toBe(200);
    const cookie=result.headers()['set-cookie'];
    expect(cookie).toMatch(/__Host-crss-day=[a-f0-9]{64}/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toMatch(/SameSite=lax/i);
    expect((await result.json()).next).toBe('/dashboard');
  } finally { await request.post(BACKEND+'/__test/reset'); }
});
