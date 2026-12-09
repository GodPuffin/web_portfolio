import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const state = (page: import('@playwright/test').Page) => page.evaluate(() => (window as any).__layoutEditor.state());
const layout = { version:1,assetPack:'kenney-factory-kit-3.0',name:'Group move verification',notes:'',floor:{width:20,depth:16,color:'#d4c8e5'},objects:[
  {id:'alpha',asset:'box-small',name:'Alpha',position:[-3.25,.18,-2.25],rotation:[0,20,0],scale:[1,1,1],visible:true,locked:false,role:'Decoration',notes:'Keep this spacing.'},
  {id:'beta',asset:'box-small',name:'Beta',position:[-.25,.78,.75],rotation:[0,0,0],scale:[1,1,1],visible:true,locked:false,role:'Decoration',notes:''},
  {id:'gamma',asset:'box-small',name:'Gamma',position:[3.25,.68,-1.35],rotation:[0,45,0],scale:[1.2,1.2,1.2],visible:true,locked:false,role:'Decoration',notes:''},
  {id:'delta',asset:'box-small',name:'Delta',position:[-3.25,.18,3.75],rotation:[0,0,0],scale:[1,1,1],visible:true,locked:false,role:'Decoration',notes:''},
] };
test('multiple scene selection moves as one, preserves spacing, respects locks and supports undo/export', async ({ page }, testInfo) => {
  const errors: string[]=[]; page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/editor');
  await expect(page.getByRole('button',{name:'Place Box small',exact:true})).toBeEnabled({timeout:30000});
  await page.locator('input[type=file]').setInputFiles({name:'group.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(layout))});
  await expect.poll(async ()=>(await state(page)).loaded).toBe(4);
  await page.getByRole('button',{name:'Scene',exact:false}).click();
  await page.locator('.scene-select').nth(0).click();
  await page.locator('.scene-select').nth(2).click({modifiers:['Shift']});
  expect((await state(page)).selection).toEqual(['alpha','beta','gamma']);
  await page.locator('.scene-select').nth(1).click({modifiers:['Control']});
  expect((await state(page)).selection).toEqual(['alpha','gamma']);
  await expect(page.getByRole('heading',{name:'2 objects selected',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Rotate',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Snap',exact:true}).click();
  const before=(await state(page)).objects;
  const point=await page.evaluate(()=>{const f=(window as any).__layoutEditor;const b=f.state().objects.find((o:any)=>o.id==='gamma');return f.project(b.position[0]+.15,b.position[1]+.35,b.position[2]+.1);});
  await page.mouse.move(point.x,point.y); await page.mouse.down(); await page.mouse.move(point.x+70,point.y+40,{steps:4}); await page.mouse.up();
  const after=(await state(page)).objects;
  const a=after[0];const c=after[2];
  expect(Math.abs(a.position[0]-before[0].position[0])+Math.abs(a.position[2]-before[0].position[2])).toBeGreaterThan(.1);
  for(let axis=0;axis<3;axis++) expect(c.position[axis]-a.position[axis]).toBeCloseTo(before[2].position[axis]-before[0].position[axis],8);
  expect(a.position[0]/.5).toBeCloseTo(Math.round(a.position[0]/.5));
  expect(a.position[2]/.5).toBeCloseTo(Math.round(a.position[2]/.5));
  expect(after[1]).toEqual(before[1]);expect(after[3]).toEqual(before[3]);
  expect(a.rotation).toEqual(before[0].rotation);expect(c.scale).toEqual(before[2].scale);
  expect((await state(page)).selection).toEqual(['alpha','gamma']);
  await page.getByRole('button',{name:'Undo',exact:true}).click();expect((await state(page)).objects).toEqual(before);
  await page.getByRole('button',{name:'Redo',exact:true}).click();expect((await state(page)).objects).toEqual(after);
  const height=page.getByRole('spinbutton',{name:'Group position Y',exact:true});await height.fill('1.18');await height.press('Enter');
  const elevated=(await state(page)).objects;expect(elevated[0].position[1]).toBeCloseTo(1.18);
  expect(elevated[2].position[1]-elevated[0].position[1]).toBeCloseTo(.5,8);
  const handle=await page.evaluate(()=>(window as any).__layoutEditor.moveHandle('Y'));
  await page.mouse.move(handle.x,handle.y);await page.mouse.down();await page.mouse.move(handle.x,handle.y-45,{steps:4});await page.mouse.up();
  const lifted=(await state(page)).objects;
  expect(Math.abs(lifted[0].position[1]-elevated[0].position[1])).toBeGreaterThan(.1);
  expect(lifted[2].position[1]-lifted[0].position[1]).toBeCloseTo(.5,8);
  expect(lifted[0].position[0]).toBeCloseTo(elevated[0].position[0]);expect(lifted[2].position[2]).toBeCloseTo(elevated[2].position[2]);
  await page.getByRole('button',{name:'Lock Gamma',exact:true}).click();
  await expect(page.getByRole('spinbutton',{name:'Group position X',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Unlock Gamma',exact:true}).click();
  await page.getByRole('checkbox',{name:'Select Alpha',exact:true}).uncheck();
  expect((await state(page)).selection).toEqual(['gamma']);
  await expect(page.getByRole('spinbutton',{name:'Position X',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Rotate',exact:true})).toBeEnabled();
  await page.getByRole('checkbox',{name:'Select Alpha',exact:true}).check();
  const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Export JSON',exact:true}).click();
  const downloaded=await downloadPromise;const exported=JSON.parse(await readFile((await downloaded.path())!,'utf8'));
  expect(exported.objects).toEqual((await state(page)).objects);
  expect(errors).toEqual([]);
  await page.screenshot({path:testInfo.outputPath('editor-multiselect.png')});
});
