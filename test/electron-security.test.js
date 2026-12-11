const test = require('node:test');
const assert = require('node:assert/strict');
const {
    isTrustedPopupHost,
    isAllowedExternalUrl,
    isAllowedGameNavigationUrl,
    isAllowedDashboardNavigationUrl,
    createGameWindowOpenHandler,
    hardenSessionPermissions,
    isTrustedDashboardSender
} = require('../src/modules/electron-security');

test('electron-security validates popup hosts, external URLs, and navigation URLs', () => {
    assert.equal(isTrustedPopupHost('app.gomining.com'), true);
    assert.equal(isTrustedPopupHost('accounts.google.com'), true);
    assert.equal(isTrustedPopupHost('evil-gomining.com'), false);

    assert.equal(isAllowedExternalUrl('https://gomining.com/test'), 'https://gomining.com/test');
    assert.equal(isAllowedExternalUrl('javascript:alert(1)'), null);
    assert.equal(isAllowedExternalUrl('file:///C:/Windows/System32/cmd.exe'), null);

    assert.equal(isAllowedGameNavigationUrl('https://app.gomining.com/miner-wars/mining'), true);
    assert.equal(isAllowedGameNavigationUrl('about:blank'), true);
    assert.equal(isAllowedGameNavigationUrl('file:///etc/passwd'), false);
    assert.equal(isAllowedGameNavigationUrl('javascript:void(0)'), false);

    assert.equal(isAllowedDashboardNavigationUrl('file:///C:/app/src/dashboard/index.html'), true);
    assert.equal(isAllowedDashboardNavigationUrl('file:///C:/app/src/dashboard/index.html#tab'), true);
    assert.equal(isAllowedDashboardNavigationUrl('https://evil.example/'), false);
    assert.equal(isAllowedDashboardNavigationUrl('file:///C:/Windows/win.ini'), false);
});

test('createGameWindowOpenHandler allows hardened OAuth popups and opens other https links externally', () => {
    const opened = [];
    const handler = createGameWindowOpenHandler({
        openExternal: (u) => opened.push(u)
    });

    const googlePopup = handler({ url: 'https://accounts.google.com/o/oauth2/v2/auth' });
    assert.equal(googlePopup.action, 'allow');
    assert.equal(googlePopup.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
    assert.equal(googlePopup.overrideBrowserWindowOptions.webPreferences.contextIsolation, true);
    assert.equal(googlePopup.overrideBrowserWindowOptions.webPreferences.sandbox, true);
    assert.equal(googlePopup.overrideBrowserWindowOptions.webPreferences.webSecurity, true);

    const extLink = handler({ url: 'https://x.com/gomining' });
    assert.equal(extLink.action, 'deny');
    assert.deepEqual(opened, ['https://x.com/gomining']);

    const badLink = handler({ url: 'javascript:alert(1)' });
    assert.equal(badLink.action, 'deny');
    assert.equal(opened.length, 1);
});

test('hardenSessionPermissions and isTrustedDashboardSender enforce strict defaults', () => {
    let reqRes = null;
    let checkRes = null;
    hardenSessionPermissions({
        setPermissionRequestHandler: (fn) => fn({}, 'notifications', (v) => { reqRes = v; }),
        setPermissionCheckHandler: (fn) => { checkRes = fn(); }
    });
    assert.equal(reqRes, false);
    assert.equal(checkRes, false);

    const mockMainWindow = { webContents: { id: 1 } };
    assert.equal(isTrustedDashboardSender({
        sender: mockMainWindow.webContents,
        senderFrame: { url: 'file:///C:/mw/src/dashboard/index.html' }
    }, mockMainWindow), true);

    assert.equal(isTrustedDashboardSender({
        sender: { id: 99 },
        senderFrame: { url: 'file:///C:/mw/src/dashboard/index.html' }
    }, mockMainWindow), false);

    assert.equal(isTrustedDashboardSender({
        sender: mockMainWindow.webContents,
        senderFrame: { url: 'https://evil.example/' }
    }, mockMainWindow), false);
});
