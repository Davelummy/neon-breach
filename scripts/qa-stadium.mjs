import puppeteer from 'puppeteer-core';
import {spawn} from 'node:child_process';
import {qaBrowserPath} from './qa-browser.mjs';
import assert from 'node:assert/strict';
const port=4338,server=spawn(process.execPath,['scripts/serve.mjs'],{env:{...process.env,PORT:String(port)},stdio:'ignore'});let browser;
try{
 await new Promise(r=>setTimeout(r,800));browser=await puppeteer.launch({executablePath:qaBrowserPath(),timeout:60000,args:['--no-sandbox','--enable-unsafe-swiftshader','--mute-audio','--disable-background-timer-throttling','--disable-renderer-backgrounding']});
 const page=await browser.newPage();await page.setViewport({width:1200,height:800});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`http://127.0.0.1:${port}/?qa&quality=low&operation=stadium`,{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForSelector('#accountGuest');await page.click('#accountGuest');await page.waitForFunction(()=>document.getElementById('accountGate').classList.contains('hidden'));
 await page.evaluate(()=>document.getElementById('welcomeGate')?.classList.add('hidden'));
 await page.click('#screenMain [data-goto="screenOps"]');await page.select('#arenaSelect','stadium');
 await page.waitForFunction(()=>document.querySelector('#arenaPreview canvas')?.dataset.arena==='stadium'&&document.querySelector('#arenaPreview canvas')?.dataset.ready==='true',{timeout:60000});
 assert.equal(await page.$eval('#operationChoices',e=>e.hidden),true);assert.match(await page.$eval('#arenaDescription',e=>e.textContent),/football field/);
 await(await page.$('#arenaPreview')).screenshot({path:'/private/tmp/neon-stadium-preview.png'});console.log('PASS stadium preview and separate arena selector');
 await page.click('#screenOps [data-goto="screenDeploy"]');await page.click('#deployButton');await page.waitForFunction(()=>window.__NEON_QA__?.snapshot().mode==='playing'&&window.__NEON_CITY__?.environment==='stadium',{timeout:60000});
 await page.evaluate(()=>window.__NEON_QA__.setInvulnerable());const world=await page.evaluate(()=>window.__NEON_QA__.worldSnapshot());assert.equal(world.cells.length,72);assert.equal(world.cells[0].length,96);assert.equal(world.cars.length,4);console.log('PASS actual stadium rendered and deployed with shared vehicles');
 // Real driving input on the open south loop; the QA helper only positions the player beside a car.
 await page.evaluate(()=>window.__NEON_QA__.besideVehicle());await page.keyboard.press('e');await page.waitForFunction(()=>window.__NEON_QA__.snapshot().carIndex>=0);
 const before=await page.evaluate(()=>window.__NEON_QA__.vehicleProbe());await page.keyboard.down('w');await new Promise(r=>setTimeout(r,1600));await page.keyboard.up('w');const after=await page.evaluate(()=>window.__NEON_QA__.vehicleProbe());assert.ok(Math.hypot(after.x-before.x,after.y-before.y)>1);assert.ok(after.fits);await page.keyboard.press('e');console.log('PASS vehicle boarding, driving and exiting');
 await page.evaluate(()=>window.__NEON_QA__.teleport(48,43));await page.screenshot({path:'/private/tmp/neon-stadium-play.png'});
 for(let stage=0;stage<4;stage++){await page.evaluate(()=>{const q=window.__NEON_QA__;const s=q.snapshot();if(s.missionStage===1)q.teleport(48,36);q.completePhase();});await page.waitForFunction(expected=>window.__NEON_QA__.snapshot().missionStage===expected,{},stage+1);}
 await page.evaluate(()=>window.__NEON_QA__.completeExtraction());await page.waitForFunction(()=>window.__NEON_QA__.snapshot().mode==='victory');console.log('PASS all five stadium mission phases and extraction');assert.deepEqual(errors,[]);console.log('STADIUM QA GREEN');
}finally{if(browser){const proc=browser.process();await Promise.race([browser.close(),new Promise(r=>setTimeout(r,4000))]);if(proc?.exitCode===null)proc.kill();}server.kill();}
