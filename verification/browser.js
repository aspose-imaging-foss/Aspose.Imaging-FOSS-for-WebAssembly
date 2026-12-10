const result = {};
try {
    const { detectFormat, probe } = await import('/imaging.js');
    const formats = ['Unknown', 'Png', 'Jpeg', 'Gif', 'Bmp', 'WebP', 'Ico', 'Tiff',
        'Psd', 'Emf', 'Wmf', 'Dicom', 'DjVu', 'Avif', 'Heic'];
    const response = await fetch('/cases.tsv');
    if (!response.ok) throw new Error('Could not load the C# corpus');
    const rows = (await response.text()).trimEnd().split(/\r?\n/);
    if (rows.length !== 7133) throw new Error('Incomplete C# corpus');
    for (const [index, row] of rows.entries()) {
        const [hex, ...fields] = row.split('\t');
        const [detected, format, ...values] = fields.map(Number);
        // A nonzero offset and a non-image suffix check the typed-array view boundary.
        const backing = new Uint8Array(2 + hex.length / 2).fill(255);
        const bytes = backing.subarray(1, backing.length - 1);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2*i, 2*i+2), 16);
        const info = probe(bytes);
        const actual = [info.width, info.height, info.bitDepth, info.frameCount];
        if (detectFormat(bytes) !== formats[detected] || info.format !== formats[format]
            || !actual.every((value, i) => value === (values[i] < 0 ? null : values[i]))) {
            throw new Error(`C# mismatch at row ${index+1}: ${JSON.stringify(info)}`);
        }
    }
    result.count = rows.length;
} catch (err) {
    result.error = String(err.stack ?? err);
}
await fetch('/result', {method: 'POST', body: JSON.stringify(result)});
