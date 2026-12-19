/**
 * Electron Security Policies & Boundary Guards (Phase 4)
 * - Strict URL & navigation allowlists for Dashboard & GameView
 * - Hardened popup / window.open handling (no unhardened child windows)
 * - Session permission lockdown
 * - IPC sender verification
 */

const TRUSTED_POPUP_HOSTS = new Set([
    'gomining.com',
    'accounts.google.com',
    'appleid.apple.com',
    'oauth.telegram.org'
]);

function isTrustedPopupHost(hostname) {
    const host = String(hostname || '').trim().toLowerCase();
    if (!host) return false;
    if (TRUSTED_POPUP_HOSTS.has(host)) return true;
    return host.endsWith('.gomining.com');
}

function isAllowedExternalUrl(rawUrl) {
    try {
        const parsed = new URL(String(rawUrl || '').trim());
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.toString();
        }
    } catch (_) { /* intentionally ignored */ }
    return null;
}

function isAllowedGameNavigationUrl(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return false;
    if (str === 'about:blank') return true;
    try {
        const parsed = new URL(str);
        return parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

function isAllowedDashboardNavigationUrl(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str.toLowerCase().startsWith('file://')) return false;
    return /[\\/]dashboard[\\/]index\.html(?:$|[?#])/i.test(str);
}

function createGameWindowOpenHandler(shell) {
    return ({ url }) => {
        try {
            const parsed = new URL(String(url || '').trim());
            if (parsed.protocol === 'https:' && isTrustedPopupHost(parsed.hostname)) {
                return {
                    action: 'allow',
                    overrideBrowserWindowOptions: {
                        width: 520,
                        height: 680,
                        autoHideMenuBar: true,
                        backgroundColor: '#0B0E11',
                        webPreferences: {
                            partition: 'persist:gomining_session',
                            nodeIntegration: false,
                            contextIsolation: true,
                            sandbox: true,
                            webSecurity: true,
                            allowRunningInsecureContent: false
                        }
                    }
                };
            }
            const safeExternal = isAllowedExternalUrl(url);
            if (safeExternal && shell && typeof shell.openExternal === 'function') {
                Promise.resolve(shell.openExternal(safeExternal)).catch(() => {});
            }
        } catch (_) { /* intentionally ignored */ }
        return { action: 'deny' };
    };
}

function hardenSessionPermissions(ses) {
    if (!ses) return;
    if (typeof ses.setPermissionRequestHandler === 'function') {
        ses.setPermissionRequestHandler((_wc, _permission, callback) => {
            if (typeof callback === 'function') callback(false);
        });
    }
    if (typeof ses.setPermissionCheckHandler === 'function') {
        ses.setPermissionCheckHandler(() => false);
    }
}

function isTrustedDashboardSender(event, mainWindow) {
    if (!event && !mainWindow) return true;
    if (!event) return false;
    if (mainWindow && mainWindow.webContents && event.sender && event.sender !== mainWindow.webContents) {
        return false;
    }
    if (event.senderFrame && typeof event.senderFrame.url === 'string' && event.senderFrame.url) {
        if (!isAllowedDashboardNavigationUrl(event.senderFrame.url)) {
            return false;
        }
    }
    return true;
}

module.exports = {
    TRUSTED_POPUP_HOSTS,
    isTrustedPopupHost,
    isAllowedExternalUrl,
    isAllowedGameNavigationUrl,
    isAllowedDashboardNavigationUrl,
    createGameWindowOpenHandler,
    hardenSessionPermissions,
    isTrustedDashboardSender
};
