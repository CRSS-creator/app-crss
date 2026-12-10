import { test as base, expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const APP='http://127.0.0.1:3210';
export const BACKEND='http://127.0.0.1:54329';
export const test=base.extend<{ login: (role?:string)=>Promise<void> }>({
  request:async({playwright},use)=>{
    const raw=await playwright.request.newContext({baseURL:APP});
    const methods=new Set(['fetch','get','post','put','patch','delete','head']);
    const safe=new Proxy(raw,{get(target,key){
      const value=Reflect.get(target,key);
      if(typeof value!=='function')return value;
      if(!methods.has(String(key)))return value.bind(target);
      return(...args:unknown[])=>{
        if(typeof args[0]!=='string')throw new Error('Test API requests require an explicit local URL');
        const url=new URL(args[0],APP);
        if(![APP,BACKEND].includes(url.origin))throw new Error('Test API request blocked: '+url.origin);
        return value.apply(target,args);
      };
    }});
    try{await use(safe);}finally{await raw.dispose();}
  },
  page:async({page,context,request},use)=>{
    const forbidden:string[]=[];
    const crashes:string[]=[];
    page.on('pageerror',error=>crashes.push(error.message));
    expect((await request.post(`${BACKEND}/__test/reset`)).ok()).toBe(true);
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==APP&&url.origin!==BACKEND){forbidden.push(url.origin);await route.abort();return;}
      if(url.origin===APP&&url.pathname.startsWith('/api/')){
        if(url.pathname==='/api/onboarding/caregivers'){await route.fulfill({json:{caregivers:[]}});return;}
        // Never allow mail, wFirma or webhook endpoints to execute on the Next server.
        forbidden.push(url.pathname);await route.fulfill({status:501,json:{error:'No external API calls in browser regression tests'}});return;
      }
      await route.continue();
    });
    await use(page);
    expect(crashes,'Unhandled browser exceptions').toEqual([]);
    expect(forbidden,'Unexpected network calls must be mocked explicitly').toEqual([]);
    const state=await(await request.get(`${BACKEND}/__test/state`)).json();
    expect(state.unexpected,'Unknown backend endpoints').toEqual([]);
  },
  login:async({page},use)=>{
    await use(async(role='owner')=>{
      await page.goto('/login');
      await page.getByPlaceholder('Adres email').fill(`${role}@example.test`);
      await page.getByPlaceholder('Hasło',{exact:true}).fill('TestPassword123!');
      await page.getByRole('button',{name:'Zaloguj się',exact:true}).click();
      await expect(page).not.toHaveURL(/\/login$/);
    });
  },
});
export { expect };
export async function assertDetailsStayOpen(page:Page,heading:string){
  await expect(page.getByText(heading,{exact:true})).toBeVisible();
  await page.mouse.move(2,2);
  await expect(page.getByText(heading,{exact:true})).toBeVisible();
}
