const test = require('node:test');
const assert = require('node:assert/strict');
const { createTelegramCommandsEngine } = require('../src/modules/telegram-commands');

test('telegram-commands enforces chat authorization and handles /help and /calc', async () => {
    const sentPayloads = [];
    const mockHttps = {
        request(opts, cb) {
            let body = '';
            return {
                on() {},
                setTimeout() {},
                write(chunk) { body += chunk; },
                end() {
                    sentPayloads.push({ path: opts.path, body: JSON.parse(body) });
                    cb({
                        on(ev, fn) {
                            if (ev === 'data') fn(JSON.stringify({ ok: true, result: { message_id: 999 } }));
                            if (ev === 'end') fn();
                        }
                    });
                }
            };
        }
    };

    const engine = createTelegramCommandsEngine({
        db: { data: { config: { telegramBotToken: 'TEST_TOKEN', telegramChatId: '-10012345' } } },
        logger: { log: () => {} },
        https: mockHttps,
        resolveDestination: () => ({ chatId: '-10012345' }),
        getConfiguredClanName: () => 'Finding Freedom',
        deleteTelegramMessage: async () => {}
    });

    assert.equal(engine.isAuthorizedTelegramChat({ id: -10012345 }), true);
    assert.equal(engine.isAuthorizedTelegramChat({ id: -99999999 }), false);

    // Unauthorized chat should be ignored
    await engine.handleTelegramCommand({ text: '/help', chat: { id: -99999999, type: 'private' } });
    assert.equal(sentPayloads.length, 0);

    // Authorized /help
    await engine.handleTelegramCommand({ text: '/help', message_id: 10, chat: { id: -10012345, type: 'private' } });
    assert.equal(sentPayloads.length, 1);
    assert.ok(sentPayloads[0].body.text.includes('BOT COMMANDS'));
    assert.ok(!sentPayloads[0].body.text.includes('/fixwin'), '/fixwin should stay omitted from /help');

    // Authorized /calc
    await engine.handleTelegramCommand({ text: '/calc', message_id: 11, chat: { id: -10012345, type: 'private' } });
    assert.equal(sentPayloads.length, 2);
    assert.ok(sentPayloads[1].body.reply_markup.inline_keyboard.length > 0);
});
