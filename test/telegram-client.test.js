const test = require('node:test');
const assert = require('node:assert/strict');
const { createLicensingEngine } = require('../src/modules/licensing');
const { createTelegramClient } = require('../src/modules/telegram-client');
const { parseTelegramDestination, stripLoneSurrogates } = require('../src/modules/telegram-utils');

test('licensing module rotates affiliate ads and hides them for pro/hybrid tiers', () => {
    let tier = 'free';
    const lic = createLicensingEngine({
        db: { getEffectiveLicenseTier: () => tier },
        logger: { log: () => {} },
        getConfiguredClanName: () => 'Finding Freedom'
    });

    const ad1 = lic.pickNextAffiliateAd();
    assert.ok(ad1 && ad1.id && ad1.url);
    assert.ok(lic.getLiveDashboardAffiliateAd());

    tier = 'pro';
    assert.equal(lic.getLiveDashboardAffiliateAd(), null);
    tier = 'hybrid';
    assert.equal(lic.getLiveDashboardAffiliateAd(), null);
});

test('telegram-client resolves destinations, matches clan, and sends messages', async () => {
    const sent = [];
    const mockHttps = {
        request(opts, cb) {
            let body = '';
            return {
                on() {},
                setTimeout() {},
                write(c) { body += c; },
                end() {
                    sent.push({ path: opts.path, body: JSON.parse(body) });
                    cb({
                        statusCode: 200,
                        on(ev, fn) {
                            if (ev === 'data') fn(JSON.stringify({ ok: true, result: { message_id: 42 } }));
                            if (ev === 'end') fn();
                        }
                    });
                }
            };
        }
    };

    const db = {
        data: {
            config: {
                clanName: 'Finding Freedom',
                clanId: '47806',
                telegramBotToken: 'BOT_TOK',
                telegramChatId: '-100111',
                channelWarzone: 'https://t.me/c/222/5',
                adminChatId: '-100999'
            },
            diagnostics: { totalAlertsSent: 0 }
        },
        getEffectiveLicenseTier: () => 'pro',
        save: () => {}
    };

    const client = createTelegramClient({
        db,
        logger: { log: () => {} },
        https: mockHttps,
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr: (e) => e.message,
        pickNextAffiliateAd: () => null
    });

    assert.equal(client.isConfiguredClan('47806', ''), true);
    assert.equal(client.isConfiguredClan('12345', 'Other Clan'), false);

    const wz = client.resolveDestination('warzone');
    assert.equal(wz.chatId, '-100222');
    assert.equal(wz.threadId, 5);

    const res = await client.sendTelegramMessage('Hello & World', 'adminDiagnostics');
    assert.equal(res.ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.chat_id, '-100999');
    assert.equal(sent[0].body.text, 'Hello &amp; World');
});

test('telegram-client editTelegramMessage strips lone surrogates and sets UTF-8 Content-Type', async () => {
    const sent = [];
    const mockHttps = {
        request(opts, cb) {
            let body = '';
            return {
                on() {},
                setTimeout() {},
                write(c) { body += c; },
                end() {
                    sent.push({ path: opts.path, headers: opts.headers, body: JSON.parse(body) });
                    cb({
                        statusCode: 200,
                        on(ev, fn) {
                            if (ev === 'data') fn(JSON.stringify({ ok: true, result: { message_id: 99 } }));
                            if (ev === 'end') fn();
                        }
                    });
                }
            };
        }
    };

    const db = {
        data: { config: { telegramBotToken: 'BOT_TOK' }, diagnostics: {} },
        getEffectiveLicenseTier: () => 'pro',
        save: () => {}
    };

    const client = createTelegramClient({
        db,
        logger: { log: () => {} },
        https: mockHttps,
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr: (e) => e.message,
        pickNextAffiliateAd: () => null
    });

    const res = await client.editTelegramMessage('-100111', 99, 'Round #979918\uD83D (Caspr) & Co');
    assert.equal(res.ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].headers['Content-Type'], 'application/json; charset=utf-8');
    assert.equal(sent[0].body.text, 'Round #979918 (Caspr) &amp; Co');
});

test('telegram-client pro footer includes UTM-tagged Powered by and Calculator links', async () => {
    const sent = [];
    const mockHttps = {
        request(_opts, cb) {
            let body = '';
            return {
                on() {},
                setTimeout() {},
                write(c) { body += c; },
                end() {
                    sent.push(JSON.parse(body));
                    cb({
                        statusCode: 200,
                        on(ev, fn) {
                            if (ev === 'data') fn(JSON.stringify({ ok: true, result: { message_id: 101 } }));
                            if (ev === 'end') fn();
                        }
                    });
                }
            };
        }
    };
    const db = {
        data: { config: { telegramBotToken: 'BOT_TOK', telegramChatId: '-100111' }, diagnostics: { totalAlertsSent: 0 } },
        getEffectiveLicenseTier: () => 'pro',
        save: () => {}
    };
    const client = createTelegramClient({
        db,
        logger: { log: () => {} },
        https: mockHttps,
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr: (e) => e.message,
        pickNextAffiliateAd: () => null
    });

    const res1 = await client.sendTelegramMessage('Alert body 1', 'adminDiagnostics', 0, { includeAffiliateFooter: true });
    const res2 = await client.sendTelegramMessage('Alert body 2', 'adminDiagnostics', 0, { includeAffiliateFooter: true });
    assert.equal(res1.ok, true);
    assert.equal(res2.ok, true);
    const msg1 = sent[0].text;
    const msg2 = sent[1].text;
    assert.ok(msg1.includes('https://wjoshua1984.github.io/miner-wars-clan-ops/?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=powered_by'));
    assert.ok(msg1.includes('https://wjoshua1984.github.io/miner-wars-clan-ops/calculator.html?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=calc_roi&amp;tab=roi#tab-roi'));
    assert.ok(msg2.includes('https://wjoshua1984.github.io/miner-wars-clan-ops/calculator.html?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=calc_reinvest&amp;tab=reinvest#tab-reinvest'));
    assert.ok(msg1.includes('</a></i>\n\n📈'));
    assert.ok(msg1.indexOf('Powered by') < msg1.indexOf('calculator.html'));
});

test('telegram-client resolveDestination supports direct per-template URLs, chat/topic pairs, and shared paired fallback', () => {
    const { parseTelegramDestination, stripLoneSurrogates } = require('../src/modules/telegram-utils');
    const db = {
        data: {
            config: {
                telegramMode: 'shared',
                sharedBotPairedChatId: '-100555999',
                telegramChatId: ''
            },
            diagnostics: {}
        },
        getEffectiveLicenseTier: () => 'free',
        save: () => {}
    };
    const client = createTelegramClient({
        db,
        logger: { log: () => {} },
        https: {},
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr: (e) => e.message,
        pickNextAffiliateAd: () => null
    });

    assert.deepEqual(client.resolveDestination('https://t.me/c/223344/216'), { chatId: '-100223344', threadId: 216 });
    assert.deepEqual(client.resolveDestination('-100777888/42'), { chatId: '-100777888', threadId: 42 });
    assert.deepEqual(client.resolveDestination('@ClanAlerts'), { chatId: '@ClanAlerts', threadId: null });
    assert.deepEqual(client.resolveDestination('minerWarsUpdates'), { chatId: '-100555999', threadId: null });
});

test('telegram-client relays sendMessage and editMessageText through Worker in shared mode without local token', async () => {
    const { parseTelegramDestination, stripLoneSurrogates } = require('../src/modules/telegram-utils');
    const requests = [];
    const mockHttps = {
        request(opts, cb) {
            let body = '';
            return {
                setTimeout() {},
                on() {},
                write(chunk) { body += chunk; },
                end() {
                    requests.push({ opts, body: JSON.parse(body) });
                    cb({
                        statusCode: 200,
                        on(ev, fn) {
                            if (ev === 'data') fn(JSON.stringify({ ok: true, result: { message_id: 777 } }));
                            if (ev === 'end') fn();
                        }
                    });
                }
            };
        }
    };
    const db = {
        data: {
            config: {
                clanId: '47806',
                telegramMode: 'shared',
                sharedBotPairingCode: 'MW-47806-ABCD',
                sharedBotPairedChatId: '-100999888',
                telegramRelayUrl: 'https://clanops.wjoshua1984.workers.dev',
                telegramBotToken: ''
            },
            diagnostics: { totalAlertsSent: 0 }
        },
        getEffectiveLicenseTier: () => 'pro',
        save: () => {}
    };
    const client = createTelegramClient({
        db,
        logger: { log: () => {} },
        https: mockHttps,
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr: (e) => e.message,
        pickNextAffiliateAd: () => null
    });

    const sendRes = await client.sendTelegramMessage('Hello Shared', 'https://t.me/c/999888/15');
    assert.equal(sendRes.ok, true);
    assert.equal(requests[0].opts.hostname, 'clanops.wjoshua1984.workers.dev');
    assert.equal(requests[0].opts.path, '/telegram/relay');
    assert.equal(requests[0].body.action, 'sendMessage');
    assert.equal(requests[0].body.clanId, '47806');
    assert.equal(requests[0].body.payload.chat_id, '-100999888');
    assert.equal(requests[0].body.payload.message_thread_id, 15);

    const editRes = await client.editTelegramMessage('-100999888', 777, 'Updated');
    assert.equal(editRes.ok, true);
    assert.equal(requests[1].body.action, 'editMessageText');
    assert.equal(requests[1].body.payload.message_id, 777);
});

test('telegram-client resolveDestination resolves customChannels by id and case-insensitive name', () => {
    const { parseTelegramDestination, stripLoneSurrogates } = require('../src/modules/telegram-utils');
    const db = {
        data: {
            config: {
                telegramChatId: '-100111222',
                customChannels: [
                    { id: 'ch_btc', name: 'BTC Heartbeat', url: 'https://t.me/Finding_Freedom_GM/2039' },
                    { id: 'ch_wz', name: 'WARZONE', url: 'https://t.me/Finding_Freedom_GM/218' }
                ]
            },
            diagnostics: {}
        },
        getEffectiveLicenseTier: () => 'free',
        save: () => {}
    };
    const client = createTelegramClient({
        db,
        logger: { log: () => {} },
        https: {},
        parseTelegramDestination,
        stripLoneSurrogates,
        formatTelegramNetErr: (e) => e.message,
        pickNextAffiliateAd: () => null
    });

    const byName = client.resolveDestination('btc heartbeat');
    assert.equal(byName.chatId, '@Finding_Freedom_GM');
    assert.equal(byName.threadId, 2039);

    const byId = client.resolveDestination('ch_wz');
    assert.equal(byId.chatId, '@Finding_Freedom_GM');
    assert.equal(byId.threadId, 218);
});
