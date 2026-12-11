/**
 * Secret protection helper using Electron's OS-backed safeStorage when available.
 * Falls back gracefully to plaintext in headless/Node test environments.
 */

const ENC_PREFIX = 'enc:v1:';
const SENSITIVE_CONFIG_KEYS = ['telegramBotToken', 'licenseKey'];

function canUseSafeStorage(safeStorage) {
    try {
        return !!(
            safeStorage &&
            typeof safeStorage.isEncryptionAvailable === 'function' &&
            safeStorage.isEncryptionAvailable() &&
            typeof safeStorage.encryptString === 'function' &&
            typeof safeStorage.decryptString === 'function'
        );
    } catch (_) {
        return false;
    }
}

function encryptSecret(plain, safeStorage) {
    if (plain === undefined || plain === null) return '';
    const str = String(plain);
    if (!str) return '';
    if (str.startsWith(ENC_PREFIX)) return str;
    if (!canUseSafeStorage(safeStorage)) return str;
    try {
        const buf = safeStorage.encryptString(str);
        return ENC_PREFIX + Buffer.from(buf).toString('base64');
    } catch (_) {
        return str;
    }
}

function decryptSecret(stored, safeStorage) {
    if (stored === undefined || stored === null) return '';
    const str = String(stored);
    if (!str) return '';
    if (!str.startsWith(ENC_PREFIX)) return str;
    if (!canUseSafeStorage(safeStorage)) return str;
    try {
        const b64 = str.slice(ENC_PREFIX.length);
        return safeStorage.decryptString(Buffer.from(b64, 'base64'));
    } catch (_) {
        return '';
    }
}

function protectConfigSecretsForDisk(config, safeStorage) {
    if (!config || typeof config !== 'object') return config;
    if (!canUseSafeStorage(safeStorage)) return config;
    const cloned = { ...config };
    for (const key of SENSITIVE_CONFIG_KEYS) {
        if (cloned[key]) {
            cloned[key] = encryptSecret(cloned[key], safeStorage);
        }
    }
    return cloned;
}

function unprotectConfigSecretsFromDisk(config, safeStorage) {
    if (!config || typeof config !== 'object') return config;
    if (!canUseSafeStorage(safeStorage)) return config;
    for (const key of SENSITIVE_CONFIG_KEYS) {
        if (config[key] && String(config[key]).startsWith(ENC_PREFIX)) {
            config[key] = decryptSecret(config[key], safeStorage);
        }
    }
    return config;
}

module.exports = {
    ENC_PREFIX,
    SENSITIVE_CONFIG_KEYS,
    canUseSafeStorage,
    encryptSecret,
    decryptSecret,
    protectConfigSecretsForDisk,
    unprotectConfigSecretsFromDisk
};
