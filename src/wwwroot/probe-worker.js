function inputStream() {
    return new ReadableStream({
        async pull(controller) {
            const reply = new Promise(resolve => {
                self.addEventListener('message', event => resolve(event.data), { once: true });
            });
            self.postMessage({ type: 'read' });
            const { value, done } = await reply;
            if (done) controller.close();
            else controller.enqueue(value);
        },
    }, { highWaterMark: 0 });
}

// The .NET loader recognizes a standalone worker while self.onmessage is unset.
self.addEventListener('message', async ({ data: { operation, blob } }) => {
    try {
        const api = await import('./imaging.js');
        let value;
        if (blob) {
            value = operation === 'detect' ? await api.detectBlobFormat(blob) : await api.probeBlob(blob);
        } else {
            const stream = inputStream();
            value = operation === 'detect' ? await api.detectStreamFormat(stream) : await api.probeStream(stream);
        }
        self.postMessage({ type: 'result', value });
    } catch (error) {
        const report = error instanceof Error || error instanceof DOMException ? error : new Error(String(error));
        self.postMessage({ type: 'error', error: report });
    }
}, { once: true });
