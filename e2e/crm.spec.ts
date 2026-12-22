import { test, expect } from './fixtures';

test('legacy offer links no longer serve a public offer', async ({ request }) => {
  const response = await request.get('/oferta/old-offer', { maxRedirects: 0 });
  if (response.status() === 404) return;
  expect(response.status()).toBe(307);
  expect(new URL(response.headers().location, response.url()).pathname).toBe('/login');
});
const mrr=(page:import('@playwright/test').Page)=>page.getByText('Szacowany MRR',{exact:true}).locator('..').locator('strong');

test('old MRR remains visible; creating and editing an opportunity persists after reload',async({page,login})=>{
  await login();await page.goto('/crm');await expect(mrr(page)).toHaveText(/850\s*zł/);
  await page.getByRole('button',{name:'Dodaj szansę',exact:true}).click();
  await page.getByLabel('Nazwa firmy',{exact:true}).fill('Test New Opportunity');
  await page.getByLabel('Szacowany MRR',{exact:true}).fill('150');
  await page.getByRole('button',{name:'Zapisz',exact:true}).click();
  await expect(mrr(page)).toHaveText(/1\s?000\s*zł/);
  await page.reload();await expect(mrr(page)).toHaveText(/1\s?000\s*zł/);
  await page.getByRole('row').filter({hasText:'Test New Opportunity'}).getByRole('button',{name:'Szczegóły',exact:true}).click();
  await page.getByLabel('Szacowany MRR',{exact:true}).fill('250');
  await page.getByRole('button',{name:'Zapisz',exact:true}).click();
  await expect(mrr(page)).toHaveText(/1\s?100\s*zł/);
  await page.reload();await expect(mrr(page)).toHaveText(/1\s?100\s*zł/);
});
test('moving the mouse outside CRM details does not close them; explicit Close works',async({page,login})=>{
  await login();await page.goto('/crm');
  await page.getByRole('row').filter({hasText:'Test Existing Opportunity'}).getByRole('button',{name:'Szczegóły',exact:true}).click();
  const field=page.getByLabel('Nazwa firmy',{exact:true});await expect(field).toBeVisible();
  await page.mouse.move(2,2);await expect(field).toBeVisible();
  await page.getByRole('button',{name:'Anuluj',exact:true}).click();await expect(field).toHaveCount(0);
});
