import { readFile } from 'node:fs/promises';
import { expect, test } from './app';

test.describe('our own renderer', () => {
  // It needs a GPU, so these run in the project that has one.
  test.skip(({ renderer }) => renderer !== 'heme', 'drawn by Mol*');

  test('can be swapped with Mol*’s, and the scene stays', async ({ app, page }) => {
    await app.open();
    await app.run('as sticks, chain A; color red, chain B; turn y, 40');
    await app.settled();
    const view = async () => {
      await app.run('get_view');
      const said = (await app.log.innerText()).split('set_view').at(-1)!;
      return said.slice(0, said.indexOf(')'));
    };
    const before = await view();
    await page.getByRole('button', { name: 'View options', exact: true }).click();
    await page.getByRole('tab', { name: 'Drawing' }).click();
    const choice = page.getByRole('region', { name: 'Renderer' });
    for (const [label, name] of [
      ['Mol*', 'molstar'],
      ['Heme', 'heme'],
    ] as const) {
      await choice.getByRole('button', { name: label, exact: true }).click();
      await app.idle();
      await expect.poll(() => app.drawnBy()).toBe(name);
      expect(await page.evaluate(() => localStorage.getItem('heme.renderer'))).toBe(name);
      await expect(app.status).toContainText('4,779 atoms');
      expect(await view()).toBe(before);
    }
  });

  test('lights a pocket from its ligand, until the lamp goes out', async ({ app, page }) => {
    await app.open();
    const picture = async () => {
      await page.mouse.move(0, 0);
      await app.settled();
      return (await app.canvas.screenshot()).toString('base64');
    };
    const before = await picture();

    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Light from the ligand' }).click();
    await expect(app.log).toContainText('4 lamps are on.');
    await expect(page.getByRole('slider', { name: 'Lamp' })).toBeVisible();
    await page.getByRole('button', { name: 'Close export' }).click();
    const lit = await picture();
    expect(lit).not.toBe(before);

    // Without a ligand to see there is no light, and it comes back with it.
    await app.run('hide everything, resn HEM');
    expect(await picture()).not.toBe(lit);
    await app.run('undo');
    await expect.poll(picture).toBe(lit);

    await app.run('lamp off');
    await expect.poll(picture).toBe(before);
  });

  test('offers a new view when the graphics card gives up', async ({ app, page }) => {
    await page.addInitScript(() => {
      const lost = new Promise<GPUDeviceLostInfo>((resolve) => {
        window.addEventListener('lose', () => {
          resolve({ reason: 'unknown', message: 'Unplugged' } as GPUDeviceLostInfo);
        });
      });
      Object.defineProperty(GPUDevice.prototype, 'lost', { get: () => lost, configurable: true });
      const { requestDevice } = GPUAdapter.prototype;
      let count = 0;
      GPUAdapter.prototype.requestDevice = async function (options) {
        const device = await requestDevice.call(this, options);
        if (count++) Object.defineProperty(device, 'lost', { value: new Promise(() => {}) });
        return device;
      };
    });
    await app.open();
    await app.run('color red');
    await page.evaluate(() => window.dispatchEvent(new Event('lose')));
    await page.getByRole('button', { name: 'Reload the view' }).click();
    await app.idle();
    await expect.poll(() => app.drawnBy()).toBe('heme');
    await expect(app.status).toContainText('4,779 atoms');
  });
});

test.describe('looks for the whole picture', () => {
  test.skip(({ renderer }) => renderer !== 'heme', 'needs a GPU');

  test('take one click, whoever draws', async ({ app, page }) => {
    await page.addInitScript(() => localStorage.setItem('heme.renderer', 'molstar'));
    await page.goto('/#/4hhb');
    await expect(app.status).toContainText('4,779 atoms');
    await expect.poll(() => app.drawnBy()).toBe('molstar');
    const choose = async (name: RegExp) => {
      await page.getByRole('button', { name: 'Look', exact: true }).click();
      await page.getByRole('menuitem', { name }).click();
      await app.settled();
    };
    const seen = new Set<string>();
    const look = async () => {
      const picture = await page.locator('.viewport canvas').first().screenshot();
      seen.add(picture.toString('base64'));
    };
    for (const name of [/^Neon/, /^Painting/, /^Glass/]) {
      await choose(name);
      await expect.poll(() => app.drawnBy()).toBe('heme');
      await expect(app.status).toContainText('4,779 atoms');
      await look();
    }
    expect(seen.size).toBe(3);
    // It was borrowed for this, and not chosen.
    expect(await page.evaluate(() => localStorage.getItem('heme.renderer'))).toBe('molstar');
    await page.getByRole('button', { name: 'Look', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: /^Glass/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await page.keyboard.press('Escape');

    await page.waitForTimeout(300);
    await page.reload();
    await expect(app.status).toContainText('4,779 atoms');
    await expect.poll(() => app.drawnBy()).toBe('heme');
  });
});

test.describe('a close-up lens', () => {
  test.skip(({ renderer }) => renderer !== 'heme', 'needs a GPU');

  test('leaves no line where the parts of a large picture meet', async ({ app, page }) => {
    await app.open();
    await app.run('zoom resn HEM and chain A; lens');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      app.run('png large.png, 3000, 2400'),
    ]);
    const image = (await readFile(await download.path())).toString('base64');
    // How much each row differs from the next, on average. The first part ends after 1664 rows.
    const steps = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]),
      );
      const { width, height } = bitmap;
      const context = new OffscreenCanvas(width, height).getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const { data: pixels } = context.getImageData(0, 1655, width, 18);
      return Array.from({ length: 17 }, (_, y) => {
        let sum = 0;
        for (let i = 0; i < width * 4; i++) {
          sum += Math.abs(pixels[(y + 1) * width * 4 + i]! - pixels[y * width * 4 + i]!);
        }
        return sum / width;
      });
    }, image);
    const usual = steps.toSorted((a, b) => a - b)[8]!;
    expect(usual).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(1.6 * usual);
  });

  test('takes one click, and leaves labels to be read', async ({ app, page }) => {
    await page.addInitScript(() => localStorage.setItem('heme.renderer', 'molstar'));
    await page.goto('/#/4hhb');
    await expect(app.status).toContainText('4,779 atoms');
    await app.run('zoom resn HEM and chain A');
    const picture = async () => {
      await app.settled();
      return (await app.canvas.screenshot()).toString('base64');
    };
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const lens = page.getByRole('checkbox', { name: 'Close-up lens' });
    await lens.check();
    await expect.poll(() => app.drawnBy()).toBe('heme');
    await expect(app.log).toContainText('lens auto');
    const blurred = await picture();
    await page.getByRole('slider', { name: 'Blur' }).fill('3');
    await expect(app.log).toContainText('set lens_blur, 3');
    expect(await picture()).not.toBe(blurred);
    await lens.uncheck();
    await expect(app.log).toContainText('lens off');
    expect(await picture()).not.toBe(blurred);
    expect(await page.evaluate(() => localStorage.getItem('heme.renderer'))).toBe('molstar');
  });
});

test.describe('field lines', () => {
  test.skip(({ renderer }) => renderer !== 'heme', 'needs a GPU');

  test('take one click, and their sparks move until they are stopped', async ({ app, page }) => {
    await page.addInitScript(() => localStorage.setItem('heme.renderer', 'molstar'));
    await page.goto('/#/1bna');
    await app.idle();
    const picture = async () => (await app.canvas.screenshot()).toString('base64');
    const legend = page.getByRole('region', { name: 'Electric field' });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const lines = page.getByRole('checkbox', { name: 'Electric field lines' });
    await lines.check();
    await expect.poll(() => app.drawnBy()).toBe('heme');
    await expect(app.log).toContainText(/Drew \d+ field lines/);
    await expect(legend).toBeVisible();
    const moving = await picture();
    await expect.poll(picture).not.toBe(moving);

    // Without sparks that move, there is nothing left to draw.
    await page.getByRole('slider', { name: 'Sparks' }).fill('0');
    await expect(app.log).toContainText('set field_speed, 0');
    await app.settled();
    const still = await picture();
    await page.waitForTimeout(300);
    expect(await picture()).toBe(still);

    await lines.uncheck();
    await expect(app.log).toContainText('field off');
    await expect(legend).toBeHidden();
    await app.settled();
    expect(await picture()).not.toBe(still);
  });

  test('make way for something that moves', async ({ app, page }) => {
    await app.open();
    await app.run('fetch 2dn1');
    await app.run('morph breathing, 4hhb, 2dn1');
    await app.run('field');
    const legend = page.getByRole('region', { name: 'Electric field' });
    await expect(legend).toBeHidden();
    await app.run('mstop');
    await expect(legend).toBeVisible();
  });
});

test.describe('hollows', () => {
  test.skip(({ renderer }) => renderer !== 'heme', 'needs a GPU');

  test('are filled with one click, and make way for movement', async ({ app, page }) => {
    await page.addInitScript(() => localStorage.setItem('heme.renderer', 'molstar'));
    await page.goto('/#/4hhb');
    await app.idle();
    const picture = async () => {
      await page.mouse.move(0, 0);
      await app.settled();
      return (await app.canvas.screenshot()).toString('base64');
    };
    const legend = page.getByRole('region', { name: 'Hollows, by width' });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const filled = page.getByRole('checkbox', { name: 'Channels and pockets' });
    await filled.check();
    await expect.poll(() => app.drawnBy()).toBe('heme');
    await expect(app.log).toContainText(/Filled \d+ hollows\. The largest is about [\d,]+ Å³\./);
    await expect(legend).toBeVisible();
    const all = await picture();

    await page.getByRole('slider', { name: 'Widest' }).fill('10');
    await expect(app.log).toContainText('set hollow_width, 10');
    await app.idle();
    expect(await picture()).not.toBe(all);
    await app.run('hollows resn HEM and chain A');
    await expect(app.log).toContainText('Filled one hollow');

    await app.run('fetch 2dn1');
    await app.run('morph breathing, 4hhb, 2dn1');
    await expect(legend).toBeHidden();
    await app.run('mstop');
    await app.run('hollows');
    await expect(legend).toBeVisible();
    await filled.uncheck();
    await expect(app.log).toContainText('hollows off');
    await expect(legend).toBeHidden();
  });
});

test.describe('links with a lamp', () => {
  test.skip(({ renderer }) => renderer !== 'heme', 'needs a GPU');
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('open in our own renderer, and nothing else does', async ({ app, page }) => {
    // Whoever gets the link chose Mol* for everything else.
    await page.addInitScript(() => localStorage.setItem('heme.renderer', 'molstar'));
    const share = async () => {
      const copied = () => page.evaluate(() => navigator.clipboard.readText());
      const before = await copied();
      await app.run('share');
      await expect.poll(copied).not.toBe(before);
      return copied();
    };
    const choice = () => page.evaluate(() => localStorage.getItem('heme.renderer'));
    const shows = async (name: string) => {
      await expect.poll(() => app.drawnBy()).toBe(name);
      await app.idle();
      await expect(app.status).toContainText('4,779 atoms');
    };

    await page.goto('/#/4hhb');
    await shows('molstar');
    const plain = await share();
    await app.run('lamp');
    const lit = await share();
    expect(lit).not.toBe(plain);

    // In a page where something is open, which undo still brings back.
    await app.run('lamp off; color red');
    await page.goto(lit);
    await expect(app.log).toContainText('Opened the link');
    await shows('heme');
    expect(await choice()).toBe('molstar');
    await app.run('undo');
    await expect(app.log).toContainText('Took back open the link');

    await page.goto(plain);
    await shows('molstar');

    // In a page of its own, and after a reload. Nothing can be stored on the empty page between.
    app.expectedErrors.push(/localStorage/);
    await page.goto('about:blank');
    await page.goto(lit);
    await shows('heme');
    await page.waitForTimeout(300);
    await page.reload();
    await shows('heme');

    // Choosing Mol* counts for more than the link.
    await page.getByRole('button', { name: 'View options', exact: true }).click();
    await page.getByRole('tab', { name: 'Drawing' }).click();
    await page.getByRole('button', { name: 'Mol*', exact: true }).click();
    await shows('molstar');
  });
});

test.describe('shapes in motion', () => {
  const make = async (app: { run(line: string): Promise<void> }) => {
    await app.run('fetch 2dn1');
    await app.run('morph breathing, 4hhb, 2dn1');
  };

  test('haemoglobin goes from one shape to the other and back', async ({ app, page, renderer }) => {
    test.skip(renderer !== 'heme', 'drawn by Mol*');
    await app.open();
    await make(app);
    await expect(app.log).toContainText('4 chains, whose backbone goes 2.4 Å (RMSD)');
    await expect(app.log).toContainText('oxygen molecule (OXY) appears where 2dn1 has it.');
    await expect(app.log).toContainText('Nobody has measured them.');
    const controls = page.getByRole('group', { name: 'Movement of breathing' });
    const slider = controls.getByRole('slider');
    const picture = async () => (await app.canvas.screenshot()).toString('base64');

    // It moves without being asked, and the slider goes along.
    const at = await slider.inputValue();
    await expect.poll(() => slider.inputValue()).not.toBe(at);

    await controls.getByRole('button', { name: 'Stop moving' }).click();
    await app.settled();
    expect(Number(await slider.inputValue()) % 1).toBe(0);
    await app.run('set state, 1, breathing');
    await app.settled();
    const first = await picture();
    await app.run('set state, 5.5, breathing');
    await app.settled();
    const middle = await picture();
    expect(middle).not.toBe(first);
    await expect(slider).toHaveValue('5.5');
    // A lamp and another drawing are where the shape is, and nothing jumps back.
    await app.run('show sticks, breathing and resn HEM; lamp on; lamp off');
    await app.settled();
    expect(await picture()).toBe(middle);
    await app.run('set state, 1, breathing');
    await app.settled();
    expect(await picture()).toBe(first);
    await app.run('undo');
    await app.settled();
    expect(await picture()).toBe(middle);
  });

  test('can be filmed, and opened from a link', async ({ app, page, context, renderer }) => {
    test.skip(renderer !== 'heme', 'drawn by Mol*');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await app.open();
    await make(app);
    const download = page.waitForEvent('download');
    await app.run('movie a.gif, movement, 1, 160, 90, 10');
    const gif = await readFile(await (await download).path());
    expect(gif.subarray(0, 6).toString()).toBe('GIF89a');
    // Ten pictures, and most of them aren't like the one before.
    expect(gif.length).toBeGreaterThan(20_000);
    await app.run('share');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    await page.addInitScript(() => localStorage.setItem('heme.renderer', 'molstar'));
    app.expectedErrors.push(/localStorage/);
    await page.goto('about:blank');
    await page.goto(link);
    await app.idle();
    const slider = page.getByRole('group', { name: 'Movement of breathing' }).getByRole('slider');
    const at = await slider.inputValue();
    await expect.poll(() => slider.inputValue()).not.toBe(at);
  });

  test('oxygen comes along, and is not there before', async ({ app, page, renderer }) => {
    await app.open();
    await make(app);
    await app.run('set state, 1, breathing; hide everything; show spheres, breathing and resn OXY');
    await app.run('zoom breathing and chain A and resn HEM');
    await app.settled();
    // Red as oxygen is, in the middle of the picture.
    const red = async () => {
      const png = (await app.canvas.screenshot()).toString('base64');
      return page.evaluate(async (data) => {
        const image = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${data}`)).blob(),
        );
        const { width, height } = image;
        const context = new OffscreenCanvas(width, height).getContext('2d')!;
        context.drawImage(image, 0, 0);
        const { data: pixels } = context.getImageData(0, 0, width, height);
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i]! > 90 && pixels[i]! > 2 * pixels[i + 1]! && pixels[i]! > 2 * pixels[i + 2]!)
            count++;
        }
        return count;
      }, png);
    };
    const none = await red();
    await app.run('set state, 11, breathing');
    await app.settled();
    expect(await red()).toBeGreaterThan(none + 300);
    if (renderer === 'heme') {
      await app.run('set state, 1.5, breathing');
      await app.settled();
      expect(await red()).toBeLessThan(none + 100);
    }
    // Eight atoms more than at the start.
    await app.run('save end.pdb, breathing');
    await expect(app.log).toContainText('Saved end.pdb, with 4,564 atoms.');
    await app.run('set state, 1, breathing; save start.pdb, breathing');
    await expect(app.log).toContainText('Saved start.pdb, with 4,556 atoms.');
    await app.run('h_add breathing');
    await expect(app.log).toContainText('A movement can’t be given hydrogens.');
  });

  test('takes one click under Compare, and has all chains', async ({ app, page, renderer }) => {
    test.skip(renderer !== 'heme', 'drawn by Mol*');
    await app.open();
    await app.run('fetch 2dn1');
    await page.getByRole('button', { name: 'Analysis', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Analysis' });
    await panel
      .getByRole('combobox', { name: 'Analysis' })
      .selectOption({ label: 'Compare structures' });
    await panel.getByRole('button', { name: 'Move between them' }).click();
    // The file of 2DN1 has only two.
    await expect(app.log).toContainText('Made movement, from 4hhb to 2dn1: 4 chains');
    await expect(page.getByRole('button', { name: 'Stop moving' })).toBeVisible();
  });

  test('is stepped through by Mol*', async ({ app, page, renderer }) => {
    test.skip(renderer !== 'molstar', 'drawn by Heme');
    await app.open();
    await make(app);
    await expect(app.log).toContainText('Mol* shows them one by one.');
    await app.run('morph 4HHB, 4hhb, 2dn1');
    await expect(app.log).toContainText('Give the movement a name that neither end has.');
    const controls = page.getByRole('group', { name: 'Movement of breathing' });
    await controls.getByRole('button', { name: 'Move there and back' }).click();
    await expect.poll(() => controls.getByRole('slider').inputValue()).not.toBe('1');
    await controls.getByRole('button', { name: 'Stop moving' }).click();
    await expect(controls.getByRole('button', { name: 'Move there and back' })).toBeVisible();
  });
});

test.describe('without WebGPU', () => {
  test.use({ renderer: 'heme' });

  test('Mol* draws instead, and the setting says why', async ({ app, page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', { value: undefined });
    });
    await page.goto('/#/4hhb');
    await app.idle();
    await expect(app.status).toContainText('4,779 atoms');
    expect(await app.drawnBy()).toBe('molstar');
    await page.getByRole('button', { name: 'View options', exact: true }).click();
    await page.getByRole('tab', { name: 'Drawing' }).click();
    await expect(page.getByRole('region', { name: 'Renderer' })).toContainText(
      'Heme’s own renderer can’t run here. This browser doesn’t have WebGPU.',
    );
  });
});

test.describe('at first', () => {
  test.skip(({ renderer }) => renderer !== 'heme', 'needs a GPU');
  test.use({ plain: false, permissions: ['clipboard-read', 'clipboard-write'] });

  test('the ligand shines and the lens is on, until they are turned off', async ({ app, page }) => {
    // Nobody has chosen a renderer yet.
    await page.addInitScript(() => localStorage.removeItem('heme.renderer'));
    const lamp = page.getByRole('checkbox', { name: 'Light from the ligand' });
    const lens = page.getByRole('checkbox', { name: 'Close-up lens' });
    const look = async () => {
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await expect(lamp).toBeVisible();
    };
    const share = async () => {
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await app.run('share');
      const copied = () => page.evaluate(() => navigator.clipboard.readText());
      await expect.poll(copied).toContain('#s=');
      return copied();
    };
    const visit = async (address: string) => {
      await page.goto('about:blank');
      await page.goto(address);
      await app.idle();
      await expect(app.status).toContainText('4,779 atoms');
      expect(await app.drawnBy()).toBe('heme');
    };
    app.expectedErrors.push(/localStorage/);

    await visit('/#/4hhb');
    await look();
    await expect(lamp).toBeChecked();
    await expect(lens).toBeChecked();
    const lit = await share();

    await lamp.uncheck();
    const dark = await share();
    await lens.uncheck();
    const plain = await share();

    for (const [link, shines, blurs] of [
      [lit, true, true],
      [dark, false, true],
      [plain, false, false],
    ] as const) {
      await visit(link);
      await look();
      await expect(lamp).toBeChecked({ checked: shines });
      await expect(lens).toBeChecked({ checked: blurs });
    }
    // It stays that way after a reload.
    await page.waitForTimeout(300);
    await page.reload();
    await app.idle();
    await look();
    await expect(lamp).not.toBeChecked();
    await expect(lens).not.toBeChecked();
  });

  test('sessions from before look as they did', async ({ app, page }) => {
    await page.goto('/');
    const old = { heme: 1, commands: ['fetch 4hhb'], camera: null };
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: 'old.heme',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(JSON.stringify(old)),
      });
    await expect(app.status).toContainText('4,779 atoms');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Light from the ligand' })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Close-up lens' })).not.toBeChecked();
  });
});
