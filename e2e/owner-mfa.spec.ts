import { test, expect, BACKEND } from './fixtures';

test('owner sees status, can cancel, must verify, and sees reset history after reload', async ({page,login,request})=>{
  await login();
  await page.goto('/uzytkownicy');
  const users=page.getByRole('button',{name:'Użytkownicy',exact:true});
  await users.click();
  const employee=page.getByRole('row').filter({hasText:'accountant@example.test'});
  const owner=page.getByRole('row').filter({hasText:'owner@example.test'});
  await expect(owner).toContainText('Aktywne');
  await expect(owner.getByText('Zresetuj MFA')).toHaveCount(0);
  await expect(employee).toContainText('Dodano');
  await employee.getByText('Zresetuj MFA').click();
  const modal=page.getByRole('dialog',{name:'Reset Google Authenticator'});
  await expect(modal).toContainText('accountant@example.test');
  await modal.getByText('Anuluj').click();
  await expect(modal).not.toBeVisible();
  await page.reload();
  await users.click();
  await expect(employee).toContainText('Aktywne');
  await page.route(BACKEND+'/auth/v1/user',async route=>{
    const real=await route.fetch();
    await route.fulfill({json:{...await real.json(),factors:[{id:'owner-factor',factor_type:'totp',status:'verified'}]}});
  });
  await page.route(BACKEND+'/auth/v1/factors/owner-factor/challenge',route=>route.fulfill({json:{id:'fixture',type:'totp'}}));
  await page.route(BACKEND+'/auth/v1/factors/owner-factor/verify',async route=>{
    if(route.request().postDataJSON().code!=='012345'){
      await route.fulfill({status:422,json:{message:'invalid code'}});return;
    }
    const session=await request.post(BACKEND+'/auth/v1/token',{data:{email:'owner@example.test',password:'TestPassword123!'}});
    await route.fulfill({json:await session.json()});
  });
  await employee.getByText('Zresetuj MFA').click();
  const field=modal.getByLabel('Twój kod Google Authenticator');
  await field.fill('000000');
  await modal.getByText('Potwierdź reset MFA').click();
  await expect(modal.getByRole('alert')).toContainText('Nie potwierdzono');
  await field.fill('012345');
  await modal.getByText('Potwierdź reset MFA').click();
  await expect(employee).toContainText('Nieskonfigurowane');
  await page.reload();
  await users.click();
  await expect(employee).toContainText('Nieskonfigurowane');
  await page.getByText('Historia resetów MFA').click();
  await expect(page.getByText('Test owner → Test accountant',{exact:false})).toBeVisible();
});

test('administrator can view users but not owner MFA controls',async({page,login})=>{
  await login('admin');
  await page.goto('/uzytkownicy');
  await page.getByRole('button',{name:'Użytkownicy',exact:true}).click();
  await expect(page.getByRole('row').filter({hasText:'accountant@example.test'})).toBeVisible();
  await expect(page.getByText('Zresetuj MFA')).toHaveCount(0);
  await expect(page.getByText('Historia resetów MFA')).toHaveCount(0);
});
