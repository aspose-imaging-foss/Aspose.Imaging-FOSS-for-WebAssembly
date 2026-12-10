using System;
using System.IO;
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;

namespace Imaging.Wasm;

[SupportedOSPlatform("browser")]
internal sealed partial class BlobStream(JSObject source, long length) : Stream
{
    private const int WindowSize = 16 * 1024;
    private byte[] window = [];
    private long windowStart;

    public override bool CanRead => true;
    public override bool CanSeek => true;
    public override bool CanWrite => false;
    public override long Length => length;
    public override long Position { get; set; }

    [JSImport("readRange", "imaging.blob")]
    private static partial Task<JSObject> ReadRange(JSObject source, double offset, int count);

    public override long Seek(long offset, SeekOrigin origin)
    {
        long start = origin switch
        {
            SeekOrigin.Begin => 0,
            SeekOrigin.Current => Position,
            SeekOrigin.End => Length,
            _ => throw new ArgumentOutOfRangeException(nameof(origin))
        };
        long target = checked(start + offset);
        if (target < 0) throw new IOException("Cannot seek before the beginning of a Blob.");
        return Position = target;
    }

    public override async Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (count == 0 || Position >= Length) return 0;
        long index = Position - windowStart;
        if (index < 0 || index >= window.Length)
        {
            // Start with just the signature. Read ahead on subsequent cache misses.
            int limit = window.Length == 0 ? Math.Min(count, WindowSize) : WindowSize;
            int size = (int)Math.Min(Length - Position, limit);
            using var range = await ReadRange(source, Position, size);
            window = range.GetPropertyAsByteArray("bytes") ?? throw new IOException("Missing Blob range.");
            if (window.Length != size) throw new IOException("Incomplete Blob range.");
            windowStart = Position;
            index = 0;
        }
        int copied = Math.Min(count, window.Length - (int)index);
        Array.Copy(window, (int)index, buffer, offset, copied);
        Position += copied;
        return copied;
    }

    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Flush() { }
}
