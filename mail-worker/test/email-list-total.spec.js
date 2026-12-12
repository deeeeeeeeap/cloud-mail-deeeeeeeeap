import { env, SELF } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import emailService from '../src/service/email-service';

const USER_ID = 7;

function emails(accountId, userId, type, isDel, count) {
	return Array.from({ length: count }, () => env.db.prepare(`
		INSERT INTO email (account_id, user_id, type, status, is_del, subject)
		VALUES (?, ?, ?, 0, ?, 'seed')
	`).bind(accountId, userId, type, isDel));
}

function list(params) {
	return emailService.list({ env }, {
		emailId: 0,
		size: 50,
		timeSort: 0,
		lite: 1,
		...params
	}, USER_ID);
}

describe('mailbox totals on D1', () => {
	beforeAll(async () => {
		const response = await SELF.fetch('http://example.com/api/init', {
			method: 'POST',
			headers: { 'X-Cloud-Mail-Init-Secret': 'your-jwt-secret' }
		});
		expect(response.status).toBe(200);

		await env.db.batch([
			env.db.prepare('DELETE FROM email'),
			env.db.prepare('DELETE FROM account'),
			env.db.prepare(`
				INSERT INTO account (account_id, email, name, status, user_id, all_receive, sort, is_del) VALUES
				(301, 'a@example.com', 'a', 0, ${USER_ID}, 1, 0, 0),
				(302, 'b@example.com', 'b', 0, ${USER_ID}, 0, 0, 0),
				(303, 'gone@example.com', 'gone', 0, ${USER_ID}, 0, 0, 1),
				(304, 'other@example.com', 'other', 0, 8, 0, 0, 0)
			`),
			...emails(301, USER_ID, 0, 0, 3),
			...emails(301, USER_ID, 0, 1, 1),
			...emails(301, USER_ID, 1, 0, 2),
			...emails(302, USER_ID, 0, 0, 2),
			...emails(303, USER_ID, 0, 0, 4),
			...emails(304, 8, 0, 0, 5)
		]);
	});

	it.each([
		['all accounts, receive', { allReceive: 1, accountId: 301, type: 0 }, 5],
		['all accounts, receive, query-string params', { allReceive: '1', accountId: '301', type: '0' }, 5],
		['all accounts, send', { allReceive: 1, accountId: 301, type: 1 }, 2],
		['single account', { allReceive: 0, accountId: 301, type: 0 }, 3],
		['deleted account', { allReceive: 0, accountId: 303, type: 0 }, 0]
	])('counts exactly the listed mail: %s', async (_name, params, expected) => {
		const result = await list(params);

		expect(result.total).toBe(expected);
		expect(result.list).toHaveLength(expected);
	});

	it('matches literal terms, read state and ready non-inline attachments across visible accounts', async () => {
		const params = { type: 0, allReceive: 1, accountId: 301, q: '计划_%', unreadOnly: 1, hasAttachment: 1 };
		await env.db.batch([
			env.db.prepare(`UPDATE email SET subject = '本周计划_%', send_email = 'News@Example.com'`),
			env.db.prepare(`UPDATE email SET unread = 1 WHERE email_id = (SELECT MIN(email_id) FROM email)`),
			env.db.prepare(`INSERT INTO attachments (email_id, account_id, user_id, key, type, status)
				SELECT email_id, account_id, user_id, 'test-' || email_id,
					CASE WHEN email_id = (SELECT MIN(email_id)+1 FROM email) THEN 1 ELSE 0 END,
					CASE WHEN email_id = (SELECT MIN(email_id)+2 FROM email) THEN 2 ELSE 0 END
				FROM email`)
		]);
		const data = await list({...params, size: 1});
		expect(data.total).toBe(2);
		expect(data.hasMore).toBe(true);
		expect(data.list[0]).toMatchObject({accountId: 302, attCount: 1});
		const page = await list({...params, emailId: data.list[0].emailId, size: 1, withLatest: 0});
		expect(page.total).toBe(2);
		expect(page.hasMore).toBe(false);
		expect((await list({...params, q: '计划_!'})).total).toBe(0);
		expect((await list({...params, q: 'news@EXAMPLE.com'})).total).toBe(2);
		const polled = await emailService.latest({env}, {...params, emailId: 0, nextBatch: 1, lite: 1}, USER_ID);
		expect(polled.map(row => row.emailId)).toEqual([page.list[0].emailId, data.list[0].emailId]);
	});

	it('finds sent recipients, not JSON property names, and tolerates malformed historical data', async () => {
		await env.db.prepare(`UPDATE email SET recipient = '[{"address":"team@example.com"}]', cc = 'invalid' WHERE type = 1`).run();
		const params = { type: '1', allReceive: 0, accountId: 301 };
		expect((await list({...params, q: 'TEAM@'})).total).toBe(2);
		expect((await list({...params, q: 'address'})).total).toBe(0);
	});

	it('pages a burst of incoming messages without skipping rows or changing legacy order', async () => {
		const params = { allReceive: 1, accountId: 301, lite: 1 };
		const {latestEmail} = await list({...params, type: 0});
		await env.db.batch(emails(301, USER_ID, 0, 0, 23));
		const poll = (emailId, nextBatch) => emailService.latest({env}, {...params, emailId, nextBatch}, USER_ID);
		const first = await poll(latestEmail.emailId, 1);
		const second = await poll(first.at(-1).emailId, 1);
		expect(first).toHaveLength(20);
		expect(second).toHaveLength(3);
		expect((await poll(latestEmail.emailId))[0].emailId).toBe(second.at(-1).emailId);
	});
});
