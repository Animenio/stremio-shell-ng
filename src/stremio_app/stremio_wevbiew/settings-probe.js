// Smoke profiles only. Compare the WebView2 document's fetch with Core's
// independent worker request. Never send values, paths or arbitrary errors.
(async () => {
    if (window !== window.top || location.origin !== 'http://127.0.0.1:11479') return;
    const base = new URLSearchParams(location.hash.split('?')[1]).get('streamingServerUrl');
    if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(base)) return;
    const result = { status: 0, json: false, schema: false };
    try {
        const response = await fetch(new URL('/settings', base), { redirect: 'error', credentials: 'omit' });
        result.status = response.status;
        result.json = response.headers.get('content-type')?.startsWith('application/json') === true;
        const data = await response.json();
        result.schema = typeof data.baseUrl === 'string' && Array.isArray(data.options)
            && typeof data.values?.serverVersion === 'string';
    } catch (error) {
        result.fetchFailed = error instanceof TypeError;
    }
    window.chrome.webview.postMessage(JSON.stringify({ id: 1, args: ['helloview-settings-probe', result] }));
})();
