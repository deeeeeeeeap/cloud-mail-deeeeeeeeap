import app from '../hono/hono';
import accountService from '../service/account-service';
import result from '../model/result';
import userContext from '../security/user-context';
import { readBoundedJson } from '../utils/request-body-utils';

const ACCOUNT_JSON_MAX_BYTES = 64 * 1024;

function readAccountJson(c) {
	return readBoundedJson(c, ACCOUNT_JSON_MAX_BYTES, 'account JSON body exceeds 64 KiB');
}

app.get('/account/list', async (c) => {
	const list = await accountService.list(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok(list));
});

app.delete('/account/delete', async (c) => {
	await accountService.delete(c, c.req.query(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.post('/account/add', async (c) => {
	const account = await accountService.add(c, await readAccountJson(c), userContext.getUserId(c));
	return c.json(result.ok(account));
});

app.put('/account/setName', async (c) => {
	await accountService.setName(c, await readAccountJson(c), userContext.getUserId(c));
	return c.json(result.ok());
});

app.put('/account/setAllReceive', async (c) => {
	const enabled = await accountService.setAllReceive(c, await readAccountJson(c), userContext.getUserId(c));
	return c.json(result.ok({ allReceive: enabled }));
});

app.put('/account/setAsTop', async (c) => {
	await accountService.setAsTop(c, await readAccountJson(c), userContext.getUserId(c));
	return c.json(result.ok());
});
