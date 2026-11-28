import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Setting } from 'obsidian';
import { App } from 'obsidian-test-mocks/obsidian';
import { missingGates, PRO_VALUE_HEADLINE } from '../src/license/github-obsidian';
import VaultReadingQueuePlugin from '../src/main';
import { WHAT_PRO_FEATURES } from '../src/pro';
import { VaultReadingQueueSettingTab } from '../src/settings';
import manifest from '../manifest.json';

function fakePro(active: boolean) {
	return {
		isPro: () => active,
		hasToken: () => active,
		isChecking: () => false,
		getState: () => ({ status: active ? 'pro' : 'signed-out', lastAttemptAt: 0 }),
		onChange: () => () => undefined,
	};
}

describe('ProValueCard and What Pro adds demos', () => {
	it('renders the Pro value card when free and hides it when Pro', () => {
		const app = App.createConfigured__({ files: { 'a.md': '' } });
		const plugin = new VaultReadingQueuePlugin(app as never, manifest as never);
		plugin.pro = fakePro(false) as never;
		const tab = new VaultReadingQueueSettingTab(app as never, plugin);
		const row = tab.getSettingDefinitions().find((item) => 'name' in item && item.name === 'Pro catalog value');
		expect(row).toBeDefined();
		if (!row || !('render' in row) || !row.render || !('visible' in row) || !row.visible) {
			throw new Error('Missing Pro value card row');
		}
		expect(row.visible()).toBe(true);
		const setting = new Setting(document.createElement('div'));
		row.render(setting, {} as never);
		expect(setting.settingEl.textContent).toContain(PRO_VALUE_HEADLINE);
		const link = setting.settingEl.querySelector<HTMLAnchorElement>('a.pf-pro-value-card-cta');
		expect(link?.getAttribute('href')).toBe('https://notemods.com/pro/go?p=vault-reading-queue&s=settings');

		plugin.pro = fakePro(true) as never;
		expect(row.visible()).toBe(false);
	});

	it('every What Pro adds feature gate exists in source and every demo renders cleanly', () => {
		const productRoot = resolve(__dirname, '..');
		const missing = missingGates(WHAT_PRO_FEATURES, (rel) => {
			try {
				return readFileSync(resolve(productRoot, rel), 'utf8');
			} catch {
				return null;
			}
		});
		expect(missing).toEqual([]);

		for (const feature of WHAT_PRO_FEATURES) {
			const host = document.createElement('div');
			feature.demo(host);
			expect(host.textContent?.trim().length ?? 0).toBeGreaterThan(20);
		}
	});
});
