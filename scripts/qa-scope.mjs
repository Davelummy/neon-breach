import puppeteer from 'puppeteer-core';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {qaBrowserPath} from './qa-browser.mjs';
const port=4339,server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:String(port)},stdio:'ignore'});let browser;
try{
 await new Promise(r=>setTimeout(r,800));browser=await puppeteer.launch({executablePath:qaBrowserPath(),timeout:60000,args:['--no-sandbox','--enable-unsafe-swiftshader','--mute-audio','--disable-background-timer-throttling']});
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.setViewport({width:1200,height:800});
 await page.goto(`http://127.0.0.1:${port}/?qa&quality=low&operation=stadium`,{waitUntil:'domcontentloaded',timeout:60000});await page.waitForSelector('#accountGuest');await page.click('#accountGuest');await page.waitForFunction(()=>document.getElementById('accountGate').classList.contains('hidden'));await page.evaluate(()=>document.getElementById('welcomeGate')?.classList.add('hidden'));
 await page.click('#screenMain [data-goto="screenOps"]');await page.click('#screenOps [data-goto="screenDeploy"]');await page.click('#deployButton');await page.waitForFunction(()=>window.__NEON_QA__?.snapshot().mode==='playing',{timeout:60000});
 await page.evaluate(async()=>{const {WEAPONS}=await import('/data.js');delete WEAPONS[3].unlock;window.__NEON_QA__.setInvulnerable();window.__NEON_QA__.equipWeapon(3);window.__NEON_QA__.combatFeedbackTest();window.__NEON_QA__.setAutoLock(false);window.__NEON_QA__.teleport(48,36);window.__NEON_QA__.setAim(true);});
 await page.waitForFunction(()=>window.__NEON_QA__.snapshot().ads>.98&&document.body.classList.contains('precision-aim'),{timeout:60000});assert.equal(await page.$eval('#scopeOverlay',e=>e.dataset.optic),'precision');
 for(const [width,height] of [[1200,800],[390,844],[844,390]]){
 await page.setViewport({width,height});await new Promise(r=>setTimeout(r,300));const r=await page.$eval('#precisionLens',e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height};});assert.ok(Math.abs(r.w-r.h)<1);assert.ok(Math.abs(r.x+r.w/2-width/2)<1);assert.ok(Math.abs(r.y+r.h/2-height/2)<1);assert.ok(r.w<width&&r.h<height);await page.screenshot({path:`/private/tmp/neon-scope-${width}.png`});}
 assert.equal(await page.$eval('#crosshair',e=>Number(e.style.opacity)),0);assert.match(await page.$eval('#zoomReadout',e=>e.textContent),/4\.2×/);
 await page.evaluate(()=>window.__NEON_QA__.setAim(false));await page.waitForFunction(()=>window.__NEON_QA__.snapshot().ads<.02&&!document.body.classList.contains('precision-aim'));
 await page.evaluate(()=>{window.__NEON_QA__.equipWeapon(0);window.__NEON_QA__.setAim(true);});await page.waitForFunction(()=>window.__NEON_QA__.snapshot().ads>.98);assert.equal(await page.$eval('#scopeOverlay',e=>e.dataset.optic),'standard');assert.deepEqual(errors,[]);console.log('SCOPE QA GREEN: DMR precision optic, centered responsive lens, correct magnification, clean exit and standard rifle optic');
}finally{if(browser){const p=browser.process();await Promise.race([browser.close(),new Promise(r=>setTimeout(r,4000))]);if(p?.exitCode===null)p.kill();}server.kill();}
