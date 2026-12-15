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

    const res = await client.sendTelegramMessage('Alert body', 'adminDiagnostics', 0, { includeAffiliateFooter: true });
    assert.equal(res.ok, true);
    const msg = sent[0].text;
    assert.ok(msg.includes('https://wjoshua1984.github.io/miner-wars-clan-ops/?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=powered_by'));
    assert.ok(msg.includes('https://wjoshua1984.github.io/miner-wars-clan-ops/calculator.html?utm_source=telegram&amp;utm_medium=bot_footer&amp;utm_campaign=calculator_suite'));
    assert.ok(msg.indexOf('Powered by') < msg.indexOf('calculator.html'));
});
