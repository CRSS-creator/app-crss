import { test, expect } from './fixtures';

test('cancelled deletion retains a topic; confirmed deletion survives reload',async({page,login})=>{
  await login();await page.goto('/cso');
  const search=page.getByPlaceholder(/Szukaj/).first();await search.fill('Test Suggested Topic');
  const row=page.getByRole('row').filter({hasText:'Test Suggested Topic'});await expect(row).toBeVisible();
  page.once('dialog',dialog=>dialog.dismiss());await row.getByRole('button',{name:'Usuń temat: Test Suggested Topic',exact:true}).click();await expect(row).toBeVisible();
  page.once('dialog',dialog=>dialog.accept());await row.getByRole('button',{name:'Usuń temat: Test Suggested Topic',exact:true}).click();await expect(row).toHaveCount(0);
  await page.reload();await search.fill('Test Suggested Topic');await expect(row).toHaveCount(0);
});
