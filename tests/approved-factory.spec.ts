import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
const state = (page: Page) => page.evaluate(() => (window as any).__factory.state());
async function ready(page: Page) {
  await page.goto('/');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  await page.evaluate(() => { (window as any).__factory.pause(); (window as any).__factory.reset(); });
}
test('factory loads with physical cargo throughout the system and continues both routes', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  const initial = await state(page);
  expect(initial.boxes.length).toBeGreaterThanOrEqual(4);
  expect(initial.boxes.every((box: any) => box.dynamic && [box.x, box.y, box.z].every(Number.isFinite))).toBe(true);
  expect(initial.boxes.some((box: any) => box.stage === 'input' || box.stage === 'main')).toBe(true);
  expect(initial.boxes.some((box: any) => ['outlet', 'drop', 'exit'].includes(box.stage))).toBe(true);
  expect(initial.robotTransfers).toBeGreaterThan(0); expect(initial.hopperCaught).toBeGreaterThan(0);
  await page.locator('.factory-host').screenshot({ path: testInfo.outputPath('factory-populated-on-load.png') });
  await page.waitForTimeout(300); expect(await state(page)).toEqual(initial);
  const continuity = await page.evaluate(() => {
    // Long enough for a full arm cycle whatever phase the line loads in.
    const f = (window as any).__factory, frames = f.trace(15), previous = new Map<string, any>();
    let maximumStep = 0;
    for (const frame of frames) for (const box of frame.boxes) {
      const before = previous.get(box.id);
      if (before) maximumStep = Math.max(maximumStep, Math.hypot(...box.position.map((value: number, i: number) => value - before.position[i])));
      previous.set(box.id, box);
    }
    return { maximumStep, state: f.state() };
  });
  expect(continuity.maximumStep).toBeLessThan(.4);
  expect(continuity.state.robotTransfers).toBeGreaterThan(initial.robotTransfers);
  expect(continuity.state.hopperCaught).toBeGreaterThan(initial.hopperCaught);
  expect(continuity.state.exited).toBeGreaterThan(initial.exited);
  expect(errors).toEqual([]);
});
test('decorative alien stays upright on its box pile with a dynamic body', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await page.goto('/');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  const report = await page.evaluate(() => {
    const f = (window as any).__factory; f.pause();
    const props = f.state().props, alien = props.find((prop: any) => prop.asset === 'oopi');
    const box = props.filter((prop: any) => prop.asset === 'box-large').sort((a: any, b: any) => Math.hypot(a.x - alien.x, a.z - alien.z) - Math.hypot(b.x - alien.x, b.z - alien.z))[0];
    const initial = f.propPose(alien.id).position;
    const samples = [];
    for (let i = 0; i <= 12; i++) {
      if (i) f.advance(10);
      const pose = f.propPose(alien.id), support = f.propPose(box.id), [qx, , qz] = pose.rotation;
      samples.push({ dynamic: pose.dynamic, clearance: pose.bottom - support.bounds.max[1], upright: 1 - 2 * (qx * qx + qz * qz), drift: Math.hypot(pose.position[0] - initial[0], pose.position[2] - initial[2]), supported: f.contacts(alien.id).some((contact: any) => contact.owner === box.id) });
    }
    return { samples, props: f.state().props };
  });
  expect(report.props).toHaveLength(17); expect(report.props.every((prop: any) => prop.dynamic)).toBe(true);
  for (const sample of report.samples) {
    expect(sample.dynamic).toBe(true); expect(sample.supported).toBe(true);
    expect(sample.clearance).toBeGreaterThan(-.015); expect(sample.clearance).toBeLessThan(.02);
    expect(sample.upright).toBeGreaterThan(.97); expect(sample.drift).toBeLessThan(.1);
  }
});
test('automatic production loop completes both branches with physical cargo and a fixed crane base', async ({ page }, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await ready(page);
  const initial = await state(page); expect(initial.placedObjects).toBe(129); expect(initial.props).toHaveLength(17); expect(initial.props.every((p: any) => p.dynamic)).toBe(true);
  expect(initial.boxes).toHaveLength(0); expect(initial.aliens).toBe(3);
  const heads: number[] = [];
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => (window as any).__factory.advance(6));
    const s = await state(page); heads.push(s.craneHead);
    expect(s.craneBase[0]).toBeCloseTo(-1.5, 8); expect(s.craneBase[1]).toBeCloseTo(.18, 8); expect(s.craneBase[2]).toBeCloseTo(-.5, 8); expect(s.craneBase[3]).toBe(0);
    expect(Math.abs(s.left - s.right)).toBeLessThanOrEqual(1);
    expect(s.boxes.every((b: any) => b.dynamic)).toBe(true);
  }
  const flow = await state(page);
  expect(flow.boxed).toBeGreaterThanOrEqual(15); expect(flow.craneTransfers).toBeGreaterThanOrEqual(12);
  expect(flow.robotTransfers).toBeGreaterThanOrEqual(6); expect(flow.processed).toBeGreaterThanOrEqual(6);
  expect(flow.hopperCaught).toBeGreaterThanOrEqual(6); expect(flow.drops).toBeGreaterThanOrEqual(6); expect(flow.exited).toBeGreaterThanOrEqual(5);
  expect(flow.boxes.length).toBeLessThan(15); expect(flow.boxes.every((b: any) => [b.x,b.y,b.z].every(Number.isFinite))).toBe(true);
  expect(Math.max(...heads) - Math.min(...heads)).toBeGreaterThan(.5);
  await page.evaluate(() => (window as any).__factory.reset());
  const paused = (await state(page)).time; await page.waitForTimeout(350); expect((await state(page)).time).toBe(paused);
  await page.keyboard.press('b'); await page.keyboard.press('+'); expect((await state(page)).boxes).toHaveLength(0);
  // A visitor picks a prop up and sets it down elsewhere: hovering shows a grab cursor, holding it a grabbing one.
  const target = await page.evaluate(() => { const f=(window as any).__factory; const prop=f.state().props.find((p:any)=>p.asset==='cone'&&p.x < -4&&p.z>4); return {...f.project(prop.x,prop.y+.07,prop.z),id:prop.id}; });
  const before = (await state(page)).props.find((p:any)=>p.id===target.id);
  await page.mouse.move(target.x,target.y);
  await expect.poll(() => page.evaluate(() => (window as any).__factory.hover())).toEqual({ cursor: 'grab', target: target.id });
  await page.mouse.down();
  const holding = await state(page); expect(holding.dragging).toBe(true); expect(holding.held).toBe(target.id);
  expect(await page.evaluate(() => (window as any).__factory.cursor())).toBe('grabbing');
  const floor = await page.evaluate(() => (window as any).__factory.project(-6, .155, 7));
  for (let i = 1; i <= 6; i++) { await page.mouse.move(target.x + (floor.x - target.x) * i / 6, target.y + (floor.y - target.y) * i / 6); await page.evaluate(() => (window as any).__factory.advance(.15)); }
  await page.evaluate(() => (window as any).__factory.advance(.8));
  const carried = await page.evaluate(id => ({ item: (window as any).__factory.item(id), landing: (window as any).__factory.landing() }), target.id);
  // It floats above the floor, with a ring below marking where it will land.
  expect(carried.landing.shown).toBe(true); expect(carried.item.position[1] - carried.landing.position[1]).toBeGreaterThan(.4);
  await page.mouse.up(); await page.evaluate(() => (window as any).__factory.advance(2));
  const dropped = await state(page); const moved = dropped.props.find((p:any)=>p.id===target.id);
  expect(dropped.dragging).toBe(false); expect(await page.evaluate(() => (window as any).__factory.landing().shown)).toBe(false);
  expect(Math.hypot(moved.x - before.x, moved.z - before.z)).toBeGreaterThan(1.5); expect(moved.y).toBeLessThan(.5); expect(moved.dynamic).toBe(true);
  await page.evaluate(() => (window as any).__factory.pause(false));
  await expect.poll(async () => (await state(page)).time).toBeGreaterThan(.1);
  await page.evaluate(() => { (window as any).__factory.pause(); (window as any).__factory.reset(); (window as any).__factory.advance(8); });
  await page.screenshot({ path:testInfo.outputPath('portfolio-final-desktop.png'),fullPage:true });
  expect(errors).toEqual([]);
});
test('the garage door opens on a click, lets a random prop roll out, then closes', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await ready(page);
  const door = await page.evaluate(() => { const f = (window as any).__factory; const c = f.door().center; return f.project(c[0], c[1], c[2]); });
  await page.mouse.move(door.x, door.y);
  await expect.poll(() => page.evaluate(() => (window as any).__factory.hover())).toEqual({ cursor: 'pointer', target: 'door' });
  await page.mouse.down(); await page.mouse.up();
  const opening = await state(page); expect(opening.door).toBe('opening'); expect(opening.spawned).toHaveLength(1);
  // Only a closed door opens: clicking again while it moves adds nothing.
  expect(await page.evaluate(() => (window as any).__factory.openDoor())).toBe(false);
  const run = await page.evaluate(() => {
    const f = (window as any).__factory; const phases: string[] = []; let highest = 0;
    for (let i = 0; i < 48; i++) { f.advance(.25); const door = f.door(); highest = Math.max(highest, door.open); if (phases.at(-1) !== door.phase) phases.push(door.phase); }
    return { phases, highest, state: f.state() };
  });
  expect(run.phases.slice(0, 3)).toEqual(['opening', 'open', 'closing']); expect(run.phases.at(-1)).toBe('closed'); expect(run.highest).toBe(1);
  // The prop is out in the factory, in front of the wall, and a body like any other.
  const [prop] = run.state.spawned; expect(prop.dynamic).toBe(true); expect(prop.gone).toBe(false);
  expect(prop.z).toBeGreaterThan(-6.9); expect(prop.y).toBeGreaterThan(.15); expect(prop.y).toBeLessThan(1.2);
  expect(await page.evaluate(() => (window as any).__factory.openDoor())).toBe(true);
  // Reset puts the door back and clears what came out of it.
  await page.evaluate(() => (window as any).__factory.reset());
  const cleared = await state(page); expect(cleared.door).toBe('closed'); expect(cleared.spawned).toHaveLength(0);
  expect(errors).toEqual([]);
});

test('the line carries any item set on it, and its scanner flags whatever is not a box', async ({ page }) => {
  await ready(page);
  const result = await page.evaluate(() => {
    const f = (window as any).__factory; f.advance(.5);
    const [a, b] = f.rig().paths.input; const cone = f.state().props.find((p: any) => p.asset === 'cone');
    f.place(cone.id, [a.x + (b.x - a.x) * .25, 1.3, a.z + (b.z - a.z) * .25]);
    const stages: string[] = []; let alarm: any = null;
    for (let i = 0; i < 100; i++) {
      f.advance(.25); const item = f.item(cone.id); const stage = item.stage + (item.held ? ' held' : '');
      if (stages.at(-1) !== stage) stages.push(stage);
      const s = f.state(); if (!alarm && s.alarms.sorter) alarm = { ...s.alarms, light: f.lights().emitters.find((e: any) => e.role === 'scan-sorter').color };
    }
    return { stages, alarm, home: f.item(cone.id), initial: [cone.x, cone.y, cone.z] };
  });
  // The crane lifts it from the input belt, the sorter sends it on, and the arm loads it onto the launcher.
  for (const stage of ['input', 'input held', 'main', 'arm_wait held', 'launcher']) expect(result.stages).toContain(stage);
  expect(result.alarm).toMatchObject({ sorter: true, flagged: 1, light: 'ff4d3d' });
  // Launched out of the factory, the cone comes back to its place.
  expect(result.home.gone).toBe(false); expect(Math.hypot(result.home.position[0] - result.initial[0], result.home.position[2] - result.initial[2])).toBeLessThan(.2);
  // The boxing machine takes whatever lands on top of it, boxes it, and the prop returns later.
  const boxing = await page.evaluate(() => {
    const f = (window as any).__factory; const alien = f.state().props.find((p: any) => p.asset === 'oopi'); const boxed = f.state().boxed;
    f.place(alien.id, [-5.5, 2.6, -3]); f.advance(1); const swallowed = f.item(alien.id);
    f.advance(4); const output = f.state().boxed - boxed; f.advance(6);
    return { swallowed, output, back: f.item(alien.id) };
  });
  expect(boxing.swallowed.gone).toBe(true); expect(boxing.swallowed.visible).toBe(false);
  expect(boxing.output).toBeGreaterThanOrEqual(1); expect(boxing.back.gone).toBe(false); expect(boxing.back.visible).toBe(true);
});

test('minimal portfolio has inline projects, work, education and the footer; mobile fits', async ({ page }, testInfo) => {
  const errors: string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await ready(page);
  for (const name of ['Projects','Experience','Education']) await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  await page.locator('summary').filter({hasText:'Txt2CAD'}).click();
  await expect(page.getByRole('link',{name:'Devpost',exact:true})).toHaveAttribute('href','https://devpost.com/software/txt2cad');
  // Experience rows show the company, title and dates, and open like the projects.
  const job = page.locator('.experience-row').filter({hasText:'Fundica'});
  await expect(job.locator('summary')).toContainText('AI/Software Engineer'); await expect(job.locator('summary')).toContainText('June 2024 – August 2026');
  await expect(job.getByText(/Led development of an AI-agent system/)).toBeHidden();
  await job.locator('summary').click();
  await expect(job).toHaveAttribute('data-expanded','true');
  await expect(job.getByText(/Led development of an AI-agent system/)).toBeVisible(); await expect(job.getByText('Web Scraping')).toBeVisible();
  const footer = page.locator('.site-footer');
  await expect(footer).toContainText('Made in Montreal.'); await expect(footer).toContainText(/Updated on \d{4}-\d{2}-\d{2}/);
  await expect(footer.getByRole('link')).toHaveCount(0); await expect(page.getByText('Layout editor')).toHaveCount(0);
  await page.setViewportSize({width:390,height:1000}); await page.goto('/');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  await page.evaluate(() => (window as any).__factory.pause());
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Without room for the name beside the buttons, the header keeps only the buttons, on one row.
  await expect(page.locator('.wordmark')).toBeHidden();
  const buttons = await page.locator('.site-header .social-icon').evaluateAll(icons => icons.map(icon => { const box = icon.getBoundingClientRect(); return { top: Math.round(box.top), right: box.right }; }));
  expect(buttons).toHaveLength(7); expect(new Set(buttons.map(button => button.top)).size).toBe(1); expect(Math.max(...buttons.map(button => button.right))).toBeLessThanOrEqual(390);
  // The two footer notes fit side by side on a phone.
  const footerTops = await page.locator('.site-footer > span').evaluateAll(spans => spans.map(span => Math.round(span.getBoundingClientRect().top)));
  expect(new Set(footerTops).size).toBe(1);
  await page.screenshot({path:testInfo.outputPath('portfolio-final-mobile.png'),fullPage:true});
  expect(errors).toEqual([]);
});

// These checks measure visible motion and actual integration, including phase boundaries.
// A completed shipment alone would miss the old crane snaps and hidden machine transfers.
test('physical cargo stays continuous through magnetic pickup, robot cycles, machines and launches', async ({ page }) => {
  await ready(page);
  const report = await page.evaluate(() => {
    const paths = (window as any).__factory.rig().paths;
    const frames = (window as any).__factory.trace(100);
    const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
    const rotationStep = (a: number[], b: number[]) => 2 * Math.acos(Math.min(1, Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0))));
    const ramps = [paths.launcher.slice(-2), paths.right.slice(-2), paths.outlet.slice(3, 5)];
    const previous = new Map<string, any>();
    let dynamic = true, visible = true, integrationError = 0, poseStep = 0, jointStep = 0, transitionStep = 0, windowFrames = 0, machineFrames = 0, launches = 0, launchVelocityJump = 0;
    let minimumBeltSpeed = Infinity, maximumBeltSpeed = 0, magnetRise = 0, pickupY: number | undefined;
    const rampFrames = [0, 0, 0], rampTilt = [0, 0, 0]; let angularIntegrationError = 0, takeoffRotationStep = 0;
    let plateauFrames = 0, plateauGap = 0, unsupportedBeltImpulse = 0;
    let fingerStep = 0, closedGrips = 0, openReleases = 0; const armTurns: number[] = []; let gripped: number[] | undefined;
    let ropeFinite = true, ropeStrain = 0, ropeSway = 0, ropeSlack = 0, ropeGap = 0, ropeAnchorError = 0, ropeReleaseOffset = 0;
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i];
      const rope = frame.crane.rope, anchor = rope.points[0], end = rope.points.at(-1);
      ropeFinite &&= rope.points.every((p: number[]) => p.every(Number.isFinite));
      ropeSway = Math.max(ropeSway, Math.hypot(end[0] - anchor[0], end[2] - anchor[2]));
      ropeSlack = Math.max(ropeSlack, rope.length - distance(anchor, end));
      ropeGap = Math.max(ropeGap, distance(end, rope.attachment));
      ropeAnchorError = Math.max(ropeAnchorError, distance(anchor, [frame.crane.goal[0], 3.25, frame.crane.goal[2]]));
      for (let link = 1; link < rope.points.length; link++) ropeStrain = Math.max(ropeStrain, Math.abs(distance(rope.points[link - 1], rope.points[link]) - rope.length / (rope.points.length - 1)));
      if (i && frames[i - 1].crane.phase === 'carry' && frame.crane.phase === 'return') ropeReleaseOffset = Math.max(ropeReleaseOffset, Math.hypot(frame.crane.magnet[0] - frame.crane.goal[0], frame.crane.magnet[2] - frame.crane.goal[2]));
      if (i) for (const rig of ['crane', 'arm']) {
        const before = frames[i - 1][rig]; poseStep = Math.max(poseStep, distance(before[rig === 'arm' ? 'tip' : 'magnet'], frame[rig][rig === 'arm' ? 'tip' : 'magnet']));
        if (rig === 'arm') {
          jointStep = Math.max(jointStep, distance(before.angles, frame.arm.angles));
          for (let finger = 0; finger < 3; finger++) fingerStep = Math.max(fingerStep, rotationStep(before.fingers[finger].rotation, frame.arm.fingers[finger].rotation));
          if (before.phase === 'approach' && frame.arm.phase === 'carry' && frame.arm.opening < .001) closedGrips++;
          if (before.phase === 'carry' && frame.arm.phase === 'return' && frame.arm.opening > .999) openReleases++;
        }
        if (before.phase !== frame[rig].phase) transitionStep = Math.max(transitionStep, distance(before.goal, frame[rig].goal));
      }
      // The jaws clamp what they carry: from grip to release, a box turns with the arm instead of keeping its heading.
      if (i && frame.arm.phase === 'carry' && frames[i - 1].arm.phase !== 'carry') gripped = frame.boxes.find((box: any) => box.id === frame.arm.item)?.rotation;
      if (i && frames[i - 1].arm.phase === 'carry' && frame.arm.phase === 'return' && gripped) {
        const released = frames[i - 1].boxes.find((box: any) => box.id === frames[i - 1].arm.item); if (released) armTurns.push(rotationStep(gripped, released.rotation)); gripped = undefined;
      }
      for (const box of frame.boxes) {
        dynamic &&= box.dynamic; visible &&= box.visible;
        const before = previous.get(box.id);
        if (!box.beltContact) unsupportedBeltImpulse = Math.max(unsupportedBeltImpulse, Math.hypot(...box.beltImpulse));
        if (box.stage === 'outlet' && box.position[0] < -1.2 && box.position[0] > -1.8) { plateauFrames++; plateauGap = Math.max(plateauGap, box.bottom - .905); }
        for (const [index, stage] of ['launcher', 'right', 'outlet'].entries()) {
          if (box.stage !== stage) continue;
          const [a, b] = ramps[index]; const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
          const progress = ((box.position[0] - a.x) * dx + (box.position[2] - a.z) * dz) / (length * length);
          // Include ramp entry, where contact naturally tilts a resting face.
          if (before && progress >= 0 && progress <= 1) rampTilt[index] += rotationStep(before.rotation, box.rotation);
          // Check well inside each incline, away from the gradual entry/exit tilt.
          if (progress < (index === 2 ? .3 : .5) || progress > (index === 2 ? .6 : .85)) continue;
          // Collisions can make cargo rock or roll on a ramp. Verify visible
          // tilt without requiring a prescribed face to remain parallel to it.
          rampFrames[index]++;
          if (index === 0) { const speed = Math.hypot(...box.velocity); minimumBeltSpeed = Math.min(minimumBeltSpeed, speed); maximumBeltSpeed = Math.max(maximumBeltSpeed, speed); }
        }
        if ((box.stage === 'flying' && before?.stage === 'launcher') || (box.stage === 'hopper_flight' && before?.stage === 'right')) {
          takeoffRotationStep = Math.max(takeoffRotationStep, rotationStep(before.rotation, box.rotation));
        }
        if (before) {
          const displacement = box.position.map((v: number, j: number) => v - before.position[j]);
          // Impacts can change velocity partway through a step, and CCD can
          // shorten it. Motion must stay within the integrated speed bound.
          const speed = Math.max(Math.hypot(...before.velocity), Math.hypot(...box.velocity));
          integrationError = Math.max(integrationError, Math.hypot(...displacement) - speed / 60);
          // Contact impulses can change spin within a solver step. In free
          // motion, orientation must follow angular velocity without pose jumps.
          if (!before.contacts && !box.contacts) {
            const angularSpeed = Math.max(Math.hypot(...before.angularVelocity), Math.hypot(...box.angularVelocity));
            angularIntegrationError = Math.max(angularIntegrationError, rotationStep(before.rotation, box.rotation) - angularSpeed / 60);
          }
        }
        else if (box.position[0] > -5.2) throw Error('A box appeared outside the boxing machine.');
        if (box.stage === 'exit' && box.position[0] < -4.1 && box.position[0] > -7.4) windowFrames++;
        if (box.stage === 'left_machine' || box.stage === 'hopper') machineFrames++;
        if (box.stage === 'flying' && before?.stage === 'launcher') { launches++; launchVelocityJump = Math.max(launchVelocityJump, distance(before.velocity, box.velocity)); }
        if (frame.crane.phase === 'magnetize' && frame.crane.item === box.id) {
          if (frames[i - 1]?.crane.phase !== 'magnetize') pickupY = box.position[1];
          if (pickupY !== undefined) magnetRise = Math.max(magnetRise, box.position[1] - pickupY);
        }
        previous.set(box.id, box);
      }
    }
    return { dynamic, visible, integrationError, angularIntegrationError, poseStep, jointStep, fingerStep, closedGrips, openReleases, armTurns, ropeFinite, ropeStrain, ropeSway, ropeSlack, ropeGap, ropeAnchorError, ropeReleaseOffset, transitionStep, windowFrames, machineFrames, launches, launchVelocityJump, minimumBeltSpeed, maximumBeltSpeed, magnetRise, rampFrames, rampTilt, takeoffRotationStep, plateauFrames, plateauGap, unsupportedBeltImpulse };
  });
  await test.info().attach('physics metrics', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
  expect(report.dynamic).toBe(true); expect(report.visible).toBe(true);
  expect(report.integrationError).toBeLessThan(.035); // Position follows velocity; no teleports.
  expect(report.poseStep).toBeLessThan(.10); expect(report.jointStep).toBeLessThan(.12);
  expect(report.fingerStep).toBeGreaterThan(.01); expect(report.fingerStep).toBeLessThan(.12);
  expect(report.closedGrips).toBeGreaterThanOrEqual(5); expect(report.openReleases).toBeGreaterThanOrEqual(5);
  // The arm swings its load half way round, and the load turns with it.
  expect(report.armTurns.length).toBeGreaterThanOrEqual(5); expect(Math.min(...report.armTurns)).toBeGreaterThan(3);
  expect(report.ropeFinite).toBe(true); expect(report.ropeStrain).toBeLessThan(.005);
  expect(report.ropeSway).toBeGreaterThan(.03); expect(report.ropeSway).toBeLessThan(.35);
  expect(report.ropeSlack).toBeGreaterThan(.002);
  expect(report.ropeGap).toBeLessThan(.000001); expect(report.ropeAnchorError).toBeLessThan(.000001);
  expect(report.ropeReleaseOffset).toBeLessThan(.10);
  // Grippers track dynamic cargo; contact settling can move a target by millimetres.
  expect(report.transitionStep).toBeLessThan(.005);
  expect(report.magnetRise).toBeGreaterThan(.10); expect(report.magnetRise).toBeLessThan(.20);
  expect(report.windowFrames).toBeGreaterThan(400); expect(report.machineFrames).toBeGreaterThan(400);
  expect(report.launches).toBeGreaterThanOrEqual(5); expect(report.launchVelocityJump).toBeLessThan(.25);
  expect(report.minimumBeltSpeed).toBeGreaterThan(8.2); expect(report.maximumBeltSpeed).toBeLessThan(10.3);
  expect(report.rampFrames.every(count => count > 15)).toBe(true);
  expect(report.rampTilt.every(angle => angle > .2)).toBe(true);
  // A box that glances off the end of a ramp can leave it spinning at up to about 8 rad/s, depending on the run.
  // A pose jump would turn it much further in one frame.
  expect(report.angularIntegrationError).toBeLessThan(.025); expect(report.takeoffRotationStep).toBeLessThan(.16);
  expect(report.plateauFrames).toBeGreaterThan(100); expect(report.plateauGap).toBeLessThan(.025);
  expect(report.unsupportedBeltImpulse).toBe(0);
});

test('conveyors leave airborne boxes to gravity and carry sideways boxes without standing them up', async ({ page }) => {
  await ready(page);
  const result = await page.evaluate(() => {
    const f = (window as any).__factory;
    const airId = f.probeCargo([-1.3, 1.6, 5.5], [-1.2, .2, 0], [0, 0, 0, 1]);
    const air = f.trace(.2).map((frame: any) => frame.boxes.find((b: any) => b.id === airId));
    f.reset();
    const sideId = f.probeCargo([-1.25, 1.105, 5.5], [-1.2, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
    const side = f.trace(.3).map((frame: any) => frame.boxes.find((b: any) => b.id === sideId));
    return { air, side };
  });
  expect(result.air.every((b: any) => b.dynamic && !b.beltContact && Math.hypot(...b.beltImpulse) === 0)).toBe(true);
  expect(result.air.at(-1).position[1]).toBeLessThan(1.45); expect(result.air.at(-1).velocity[1]).toBeLessThan(-1.9);
  const last = result.side.at(-1), [qx, , qz] = last.rotation;
  expect(last.beltContact).toBe(true); expect(last.position[0]).toBeLessThan(-1.5);
  expect(Math.abs(1 - 2 * (qx * qx + qz * qz))).toBeLessThan(.1);
  expect(last.bottom).toBeLessThan(.93); expect(last.bottom).toBeGreaterThan(.88);
});

test('theme changes the factory materials and light, persists, and camera reacts across the page', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light' }); await ready(page);
  await expect(page.getByRole('heading', { name: /^Hello, I’m Marcus/ })).toBeVisible();
  expect(await page.locator('.intro').evaluate(el => getComputedStyle(el).fontFamily)).toContain('Outfit');
  await expect(page.locator('.factory-stage button')).toHaveCount(0);
  await expect(page.getByText('A little factory. Grab a box or a prop.', { exact: true })).toHaveCount(0);
  await expect(page.locator('.factory-host canvas')).not.toHaveAttribute('tabindex', '0');
  await page.evaluate(() => (window as any).__factory.advance(20));
  const before = await state(page); const light = await page.evaluate(() => (window as any).__factory.appearance());
  expect(light.theme).toBe('light'); expect(light.floorColor).toBe('61618a'); expect(light.floorColor).toBe(light.wallFloorColor);
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__factory.appearance().theme)).toBe('dark');
  const dark = await page.evaluate(() => (window as any).__factory.appearance());
  expect(dark.materialColor).not.toBe(light.materialColor); expect(dark.sunlight).toBeLessThan(light.sunlight); expect(dark.floorColor).toBe(dark.wallFloorColor);
  expect((await state(page)).boxes).toEqual(before.boxes); expect((await state(page)).time).toBe(before.time);
  // The page background eases between themes over .2s.
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(36, 36, 36)');
  const settledCamera = async () => {
    let previous: number[] | undefined, stableSamples = 0;
    await expect.poll(async () => {
      const current: number[] = await page.evaluate(() => (window as any).__factory.appearance().camera);
      const movement = previous ? Math.hypot(...current.map((v, i) => v - previous![i])) : Infinity;
      previous = current; stableSamples = movement < .02 ? stableSamples + 1 : 0;
      return stableSamples;
    }, { timeout: 15000, intervals: [500] }).toBeGreaterThanOrEqual(3);
    return previous!;
  };
  await page.mouse.move(80, 160); const left = await settledCamera();
  await page.mouse.move(1350, 850); const right = await settledCamera();
  expect(Math.hypot(...left.map((v:number,i:number)=>v-right[i]))).toBeGreaterThan(8);
  await page.mouse.move(720,480); await page.waitForTimeout(800);
  await page.screenshot({path:testInfo.outputPath('portfolio-final-dark.png'),fullPage:true});
  await page.reload(); await expect(page.getByRole('button', { name: 'Switch to light mode', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-scheme','dark');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status','ready',{timeout:45000});
  expect(await page.evaluate(() => (window as any).__factory.appearance().theme)).toBe('dark');
  await page.getByRole('button', { name: 'Switch to light mode', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__factory.appearance().theme)).toBe('light');
});

test('system dark mode and reduced motion are honored without factory controls', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' }); await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  const before = await state(page); const camera = await page.evaluate(() => (window as any).__factory.appearance().camera);
  await page.mouse.move(1350,850); await page.waitForTimeout(600);
  expect((await state(page)).time).toBe(before.time); expect(await page.evaluate(() => (window as any).__factory.appearance().camera)).toEqual(camera);
  await expect(page.locator('.factory-stage button')).toHaveCount(0);
  // With motion reduced the factory holds still, so nothing can be picked up.
  const prop = await page.evaluate(() => { const f = (window as any).__factory; const p = f.state().props.find((p: any) => p.asset === 'cone' && p.x < -4 && p.z > 4); return f.project(p.x, p.y + .07, p.z); });
  await page.mouse.move(prop.x, prop.y); await page.waitForTimeout(200);
  expect(await page.evaluate(() => (window as any).__factory.hover())).toEqual({ cursor: '', target: null });
  await page.mouse.down(); await page.mouse.move(prop.x + 60, prop.y - 60, { steps: 4 }); await page.mouse.up();
  expect((await state(page)).dragging).toBe(false); expect((await state(page)).props).toEqual(before.props);
});

test('factory assembles from an empty floor before production resumes', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('.factory-loader [role=progressbar]')).toBeAttached();
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  // Hold the intro at its first frame: only the floor is there and production waits.
  const start = await page.evaluate(() => { const f = (window as any).__factory; return { time: f.state().time, frame: f.introFrame(0) }; });
  expect(start.frame).not.toBeNull(); expect(start.frame.shown).toBe(0); expect(start.frame.floor).toBeLessThan(1);
  expect(start.frame.end).toBeGreaterThan(1); expect(start.frame.end).toBeLessThan(2.5);
  const middle = await page.evaluate(end => (window as any).__factory.introFrame(end / 2), start.frame.end);
  expect(middle.shown).toBeGreaterThan(0); expect(middle.shown).toBeLessThan(middle.pieces);
  await page.locator('.factory-host').screenshot({ path: testInfo.outputPath('factory-assembling.png') });
  const landed = await page.evaluate(end => (window as any).__factory.introFrame(end), start.frame.end);
  expect(landed.shown).toBeGreaterThanOrEqual(landed.pieces - 3); expect(landed.floor).toBe(1);
  await page.waitForTimeout(400); expect((await state(page)).time).toBe(start.time);
  await expect(page.locator('.factory-loader')).toHaveCount(0);
  expect(await page.locator('.factory-host canvas').evaluate(el => getComputedStyle(el).opacity)).toBe('1');
  // Finishing the intro restores every authored transform and starts the line.
  await page.evaluate(() => { const f = (window as any).__factory; f.pause(); f.pause(false); });
  expect((await state(page)).placedObjects).toBe(129);
  await expect.poll(async () => (await state(page)).time, { timeout: 20000 }).toBeGreaterThan(start.time);
  expect(errors).toEqual([]);
});

test('project rows ease open and closed, and toggle instantly with reduced motion', async ({ page }) => {
  await page.goto('/');
  const row = page.locator('.project-row').filter({ hasText: 'Argus' }); const summary = row.locator('summary');
  const closed = (await row.boundingBox())!.height;
  await summary.click();
  await expect(row).toHaveAttribute('data-animating', '');
  expect(await row.evaluate(el => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(row).not.toHaveAttribute('data-animating');
  await expect(row).toHaveAttribute('data-expanded', 'true');
  const open = (await row.boundingBox())!.height; expect(open).toBeGreaterThan(closed + 60);
  await expect(row.getByRole('link', { name: 'Devpost', exact: true })).toBeVisible();
  // Clicking again mid-way reverses from the current height and ends closed.
  await summary.click(); await page.waitForTimeout(80); await summary.click(); await page.waitForTimeout(80); await summary.click();
  await expect(row).not.toHaveAttribute('data-animating');
  expect(await row.evaluate(el => (el as HTMLDetailsElement).open)).toBe(false);
  await expect(row).not.toHaveAttribute('data-expanded');
  expect(Math.abs((await row.boundingBox())!.height - closed)).toBeLessThan(1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await summary.click();
  await expect(row).not.toHaveAttribute('data-animating');
  expect(await row.evaluate(el => (el as HTMLDetailsElement).open)).toBe(true);
  await expect(row).toHaveAttribute('data-expanded', 'true');
  expect((await row.boundingBox())!.height).toBeGreaterThan(closed + 60);
});

test('quality tiers add occlusion, tilt-shift and dark-only bloom without errors', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  // Software renderers pick the low tier on their own.
  await page.emulateMedia({ colorScheme: 'light' }); await ready(page);
  expect(await page.evaluate(() => (window as any).__factory.appearance().post)).toEqual({ quality: 'low', occlusion: false, bloom: false, tiltShift: false });
  await page.goto('/?quality=high');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  await page.evaluate(() => { const f = (window as any).__factory; f.pause(); f.advance(1); });
  expect(await page.evaluate(() => (window as any).__factory.appearance().post)).toEqual({ quality: 'high', occlusion: true, bloom: false, tiltShift: true });
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__factory.appearance().post.bloom)).toBe(true);
  await page.goto('/?quality=medium');
  await expect(page.locator('.factory-host')).toHaveAttribute('data-status', 'ready', { timeout: 45000 });
  expect(await page.evaluate(() => (window as any).__factory.appearance().post)).toEqual({ quality: 'medium', occlusion: true, bloom: true, tiltShift: false });
  expect(errors).toEqual([]);
});

test('language button switches the page to French and back, and remembers the choice', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('button', { name: 'Lire en français' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  for (const name of ['Projets', 'Expérience', 'Formation']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Bonjour, je suis Marcus');
  await expect(page.locator('.factory-host canvas')).toHaveAttribute('aria-label', /^Usine animée/, { timeout: 45000 });
  const row = page.locator('.project-row').filter({ hasText: 'Txt2CAD' }); await row.locator('summary').click();
  await expect(row.getByText('CAO', { exact: true })).toBeVisible(); await expect(row.getByRole('link', { name: 'Devpost' })).toBeVisible();
  await expect(page.locator('.site-footer')).toContainText('Fait à Montréal.'); await expect(page.locator('.site-footer')).toContainText(/Mis à jour le \d{4}-\d{2}-\d{2}/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { name: 'Projets', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Read in English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible();
});

test('in dark mode a small light follows the mouse over the factory, and only there', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await ready(page);
  const light = () => page.evaluate(() => (window as any).__factory.appearance().cursorLight as { intensity: number; position: number[] });
  const stage = (await page.locator('.factory-stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width * .5, stage.y + stage.height * .55);
  await expect.poll(async () => (await light()).intensity).toBeGreaterThan(15);
  const first = (await light()).position;
  await page.mouse.move(stage.x + stage.width * .3, stage.y + stage.height * .62, { steps: 3 });
  await expect.poll(async () => Math.hypot(...(await light()).position.map((value, i) => value - first[i]))).toBeGreaterThan(2);
  // It floats well above the floor, and rises over the back wall (top at 3.18) instead of brushing past it.
  const heights: number[] = [];
  for (let fy = .3; fy <= .56; fy += .02) { await page.mouse.move(stage.x + stage.width * .7, stage.y + stage.height * fy); await page.waitForTimeout(300); heights.push((await light()).position[1]); }
  expect(Math.min(...heights)).toBeGreaterThan(3.7); expect(Math.max(...heights)).toBeGreaterThan(4.5);
  // It rises over the crane's arm (top at 3.73) too, wherever the arm has swung.
  const arm = await page.evaluate(() => { const f = (window as any).__factory; f.pause(); const head = f.state().craneHead; return f.project(-1.5 - 1.5 * Math.sin(head), .605, -.5 - 1.5 * Math.cos(head)); });
  await page.mouse.move(arm.x, arm.y); await expect.poll(async () => (await light()).position[1]).toBeGreaterThan(5);
  // Off the factory it fades out, and in light mode it stays dark.
  await page.mouse.move(stage.x - 200, stage.y + stage.height * .5);
  await expect.poll(async () => (await light()).intensity).toBe(0);
  await page.getByRole('button', { name: 'Switch to light mode' }).click();
  await page.mouse.move(stage.x + stage.width * .5, stage.y + stage.height * .55); await page.waitForTimeout(800);
  expect((await light()).intensity).toBe(0);
});
