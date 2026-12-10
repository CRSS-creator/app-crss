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
