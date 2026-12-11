using System;
using System.IO;
using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Threading;
using System.Threading.Tasks;

namespace Imaging.Wasm;

[SupportedOSPlatform("browser")]
internal sealed partial class BrowserRangeStream(JSObject source, long length) : Stream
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

    [JSImport("readView", "imaging.blob")]
    private static partial byte[] ReadView(JSObject source, double offset, int count);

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
        if (target < 0) throw new IOException("Cannot seek before the beginning of the input.");
        return Position = target;
    }

    public override async Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (count == 0 || Position >= Length) return 0;
        if (!ContainsPosition)
        {
            int size = NextWindowSize(count);
            using var range = await ReadRange(source, Position, size);
            window = range.GetPropertyAsByteArray("bytes") ?? throw new IOException("Missing Blob range.");
            if (window.Length != size) throw new IOException("Incomplete Blob range.");
            windowStart = Position;
        }
        return CopyWindow(buffer, offset, count);
    }

    public override int Read(byte[] buffer, int offset, int count)
    {
        if (count == 0 || Position >= Length) return 0;
        if (!ContainsPosition)
        {
            window = ReadView(source, Position, NextWindowSize(count));
            windowStart = Position;
        }
        return CopyWindow(buffer, offset, count);
    }

    private bool ContainsPosition => Position >= windowStart && Position - windowStart < window.Length;

    private int NextWindowSize(int count)
    {
        // Fetch just the signature first. Read ahead on later cache misses.
        int limit = window.Length == 0 ? Math.Min(count, WindowSize) : WindowSize;
        return (int)Math.Min(Length - Position, limit);
    }

    private int CopyWindow(byte[] buffer, int offset, int count)
    {
        int index = (int)(Position - windowStart);
        int copied = Math.Min(count, window.Length - index);
        Array.Copy(window, index, buffer, offset, copied);
        Position += copied;
        return copied;
    }

    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Flush() { }
}
