import { test, expect, assertDetailsStayOpen } from './fixtures';

test('client list includes active and onboarding clients, excludes former clients',async({page,login})=>{
  await login();await page.goto('/klienci');
  await expect(page.getByRole('row').filter({hasText:'Test Active Client'})).toBeVisible();
  await expect(page.getByRole('row').filter({hasText:'Test Onboarding Client'})).toBeVisible();
  await expect(page.getByRole('row').filter({hasText:'Test Former Client'})).toHaveCount(0);
});
test('active A1 keeps client identity and caregiver, archives retain former clients',async({page,login})=>{
  await login();await page.goto('/kadry');await page.getByRole('button',{name:'A1',exact:true}).click();
  const table=page.getByRole('table');
  await expect(table.getByText('Test Active Client',{exact:true})).toBeVisible();
  await expect(table.getByText('Test accountant',{exact:true})).toBeVisible();
  await expect(table.getByText('Test Former Client',{exact:true})).toHaveCount(0);
  await expect(table.getByText('Klient bez nazwy',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:/^Archiwum \(/}).click();
  await expect(table.getByText('Test Former Client',{exact:true})).toBeVisible();
  await expect(table.getByText('Klient bez nazwy',{exact:true})).toHaveCount(0);
});
test('A1 detail window stays open outside the panel',async({page,login})=>{
  await login();await page.goto('/kadry');await page.getByRole('button',{name:'A1',exact:true}).click();
  await page.getByRole('row').filter({hasText:'Test Active Client'}).getByRole('button',{name:'Szczegóły',exact:true}).click();
  await assertDetailsStayOpen(page,'Szczegóły A1');
  await page.getByRole('button',{name:'Zamknij',exact:true}).click();await expect(page.getByText('Szczegóły A1',{exact:true})).toHaveCount(0);
});
