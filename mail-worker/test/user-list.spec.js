import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import userService from '../src/service/user-service';
import accountService from '../src/service/account-service';

describe('admin user and mailbox pages', () => {
	const prefix = 'a'.repeat(48);

	beforeAll(async () => {
		const response = await SELF.fetch('http://example.com/api/init', {
			method: 'POST',
			headers: { 'X-Cloud-Mail-Init-Secret': 'your-jwt-secret' }
		});
		expect(response.status).toBe(200);
		await env.db.batch([
			env.db.prepare('DELETE FROM oauth'),
			env.db.prepare('DELETE FROM account'),
			env.db.prepare('DELETE FROM user'),
			env.db.prepare(`
				INSERT INTO user (user_id, email, password, salt, is_del, status) VALUES
				(1, ?, 'private', 'private', 0, 0),
				(2, ?, 'private', 'private', 0, 1),
				(3, 'deleted@example.com', 'private', 'private', 1, 0)
			`).bind(prefix + '_%x@example.com', prefix + 'bcdx@example.com'),
			env.db.prepare(`
				INSERT INTO oauth (user_id, oauth_user_id, username)
				VALUES (1, 'a', 'older'), (1, 'b', 'newer')
			`),
			env.db.prepare(`
				INSERT INTO account (user_id, email, name) VALUES
				(1, ?, 'main'), (1, 'first@example.com', 'first'), (1, 'second@example.com', 'second'),
				(2, 'other@example.com', 'other')
			`).bind(prefix + '_%x@EXAMPLE.COM')
		]);
	});

	it('searches full literal addresses and returns one safe row per user', async () => {
		for (const email of [prefix + '_%X', ' _%X ']) {
			const page = await userService.list({ env }, { email });
			expect(page.total).toBe(1);
			expect(page.list).toHaveLength(1);
			expect(page.list[0]).toMatchObject({ userId: 1, username: 'newer', accountCount: 3 });
			expect(page.list[0]).not.toHaveProperty('password');
			expect(page.list[0]).not.toHaveProperty('salt');
		}
	});

	it('uses stable user pages and separates disabled and deleted users', async () => {
		const page = await userService.list({ env }, { num: '2', size: '1', timeSort: '1' });
		expect(page).toMatchObject({ total: 3, list: [{ userId: 2 }] });
		expect(await userService.list({ env }, { status: '1' })).toMatchObject({ total: 1, list: [{ userId: 2 }] });
		expect(await userService.list({ env }, { isDel: '1' })).toMatchObject({ total: 1, list: [{ userId: 3 }] });
		expect(await userService.list({ env }, { num: 6, size: 1 })).toEqual({ total: 3, list: [] });
	});

	it('excludes the primary mailbox from both results and counts', async () => {
		const page = await accountService.allAccount({ env }, { userId: '1', num: '2', size: '1' });
		expect(page).toMatchObject({ total: 2, list: [{ email: 'second@example.com' }] });
	});

	it('moves the combined mailbox only within its owner and returns the new state', async () => {
		const { results } = await env.db.prepare('SELECT account_id AS accountId FROM account ORDER BY account_id').all();
		const setCombined = (index, owner) => accountService.setAllReceive({env}, results[index], owner);
		expect(await setCombined(3, 2)).toBe(1);
		expect(await setCombined(0, 1)).toBe(1);
		expect(await setCombined(1, 1)).toBe(1);
		const active = await env.db.prepare('SELECT name FROM account WHERE all_receive = 1 ORDER BY name').all();
		expect(active.results).toEqual([{name: 'first'}, {name: 'other'}]);
		expect(await setCombined(1, 1)).toBe(0);
		await expect(setCombined(3, 1)).rejects.toThrow();
	});

	it('rejects invalid mixed deletion batches before touching valid users', async () => {
		await expect(userService.physicsDelete({ env }, { userIds: '1,2e0' })).rejects.toThrow('Invalid user IDs');
	});
});
