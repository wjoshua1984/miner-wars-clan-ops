/**
 * Telegram Destination Parsing & Formatting Helpers
 */

function normalizeTelegramThreadId(rawThread) {
    if (rawThread === null || rawThread === undefined || rawThread === '') return null;
    const n = parseInt(rawThread, 10);
    // In Telegram supergroup forums, topic #1 is the General topic; Bot API rejects message_thread_id=1
    if (isNaN(n) || n <= 1) return null;
    return n;
}

function parseTelegramDestination(dest, defaultChat = "") {
    if (!dest || !String(dest).trim()) {
        return { chatId: defaultChat, threadId: null };
    }
    const s = String(dest).trim();
    const mPrivate = s.match(/https?:\/\/t\.me\/c\/(\d+)(?:\/(\d+))?/i);
    if (mPrivate) {
        return { chatId: '-100' + mPrivate[1], threadId: normalizeTelegramThreadId(mPrivate[2]) };
    }
    const mUrl = s.match(/https?:\/\/t\.me\/([^/]+)(?:\/(\d+))?/i);
    if (mUrl) {
        const username = mUrl[1];
        return { chatId: username.startsWith('@') ? username : ('@' + username), threadId: normalizeTelegramThreadId(mUrl[2]) };
    }
    const mSlash = s.match(/^([^/]+)\/(\d+)$/);
    if (mSlash) {
        let cid = mSlash[1].trim();
        if (!cid.startsWith('@') && !cid.startsWith('-') && !/^\d+$/.test(cid)) cid = '@' + cid;
        return { chatId: cid, threadId: normalizeTelegramThreadId(mSlash[2]) };
    }
    let cid = s;
    if (!cid.startsWith('@') && !cid.startsWith('-') && !/^\d+$/.test(cid)) cid = '@' + cid;
    return { chatId: cid, threadId: null };
}

function stripLoneSurrogates(str) {
    return String(str || '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

function formatTelegramNetErr(err) {
    if (!err) return 'Unknown error';
    if (Array.isArray(err.errors) && err.errors.length > 0) {
        return err.errors.map(sub => sub?.message || sub?.code || String(sub)).filter(Boolean).join(' | ');
    }
    return err.message || err.code || (typeof err === 'string' ? err : JSON.stringify(err)) || 'Unknown error';
}

module.exports = {
    normalizeTelegramThreadId,
    parseTelegramDestination,
    stripLoneSurrogates,
    formatTelegramNetErr
};
